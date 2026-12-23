import type { Unsubscribe } from "firebase/firestore";
import {
	doc,
	onSnapshot,
	getDoc,
	getDocs,
	collection,
	serverTimestamp,
	query,
	limit,
	writeBatch,
	updateDoc,
	deleteField,
} from "./sdk";
import { getDb, currentUser } from "./config";
import {
	WORDS_SCHEMA_VERSION,
	allShardIds,
	changedShardIds,
	mergeShards,
	splitIntoShards,
	type WordMap,
} from "./wordShards";
import {
	classifySyncFailure,
	computeRetryDelay,
	type SyncFailureKind,
} from "./retryPolicy";
import { errorToMessageKey } from "../../errors";
/*
 * Ліниві акцесори до Firebase.
 *
 * SDK піднімається при ПЕРШОМУ зверненні, а не на імпорті цього модуля: інакше
 * будь-який тест, що транзитивно тягне файл, вимагав би бойових ключів, щоб
 * узагалі зібратися (CLOUD-DATABASE-v8 § 10.1).
 */
const db = () => getDb();

import { settingsStore } from "../../controllers/SettingsStore.svelte";
import { progressStore } from "../../controllers/ProgressStore.svelte";
import { playlistStore } from "../../controllers/PlaylistStore.svelte";
import { friendsStore } from "../../controllers/FriendsStore.svelte";
import { logService } from "../logService.svelte";
import { localStorageProvider } from "../storage/storageProvider";
import { statisticsState } from "../../controllers/StatisticsState.svelte";
import { dev } from "$app/env";
import { mergeDailyActivity, mergeProgress, mergeSettings } from "./syncMerge";
import { mergePlaylists } from "./playlistMerge";
import { localDayKey } from "../../utils/dayKey";
import { hiddenStats, profileFromProgress } from "./profileUpdate";

import {
	ProgressStateSchema,
	type AppSettings,
	type DailyActivity,
	type ProgressState,
	type PlaylistState,
	type Playlist,
} from "../../data/schemas";

/** Стани синхронізації */
export type SyncStatus =
	"idle" | "syncing" | "error" | "up-to-date" | "offline";

const COLLECTIONS = {
	USERS: "users",
	PROFILES: "profiles",
	HISTORY: "history",
};
const RETRY_CONFIG = { maxAttempts: 3, baseDelay: 1000, maxDelay: 10000 };

interface UserCloudData {
	settings?: AppSettings;
	progress?: ProgressState;
	playlists?: {
		dbVersion?: number;
		systemPlaylists?: Record<string, Playlist>;
		mistakeMetadata?: Record<string, number>;
		updatedAt?: number;
		customPlaylists?: Playlist[]; // For v1 support
	};
	lastSync?: number;
	migrationV2At?: number;
}

/**
 * Сервіс для синхронізації локальних даних з Firestore.
 * Оброблений згідно з принципами SSoT та чистої архітектури.
 */
class SyncServiceClass {
	private unsubscribe: Unsubscribe | null = null;
	private unsubscribePlaylists: Unsubscribe | null = null;
	private uploadTimeout: ReturnType<typeof setTimeout> | null = null;
	private retryTimeout: ReturnType<typeof setTimeout> | null = null;
	private retryCount = 0;

	private latestCloudMainDoc: UserCloudData | null = null;
	private latestCloudCustomPlaylists: Playlist[] | null = null;
	/**
	 * Прогрес по словах, як він лежить у хмарі зараз.
	 *
	 * Потрібен, щоб знати, ЯКІ шарди змінилися: без цього довелося б писати всі
	 * шістнадцять на кожну синхронізацію — тобто повернутися до перезапису всього
	 * прогресу заради одного лічильника.
	 */
	private latestCloudWords: WordMap | null = null;

	// Реактивні стани (Runes)
	status = $state<SyncStatus>("idle");
	lastFailureKind = $state<SyncFailureKind | null>(null);
	lastErrorKey = $state<string | null>(null);
	isOnline = $state(typeof navigator !== "undefined" ? navigator.onLine : true);
	lastSyncAttempt = $state(0);
	hasInitialData = $state(false);
	migrationInProgress = $state(false);
	migrationTotal = $state(0);
	migrationCurrent = $state(0);

	private isDownloading = false;
	private isUploading = false;
	private pendingUpload = false;
	/** Відправка, що триває: вихід з акаунта мусить дочекатися саме її. */
	private uploadRun: Promise<boolean> = Promise.resolve(true);
	private hasPendingCloudUpdate = false;
	private historyCheckedFor: string | null = null;
	private consecutiveFailures = 0;
	private currentUid: string | null = null;
	private boundHandleVisibilityChange: (() => void) | null = null;

	constructor() {
		if (typeof window !== "undefined") {
			window.addEventListener("online", () => this.handleNetworkChange(true));
			window.addEventListener("offline", () => this.handleNetworkChange(false));
			this.attachVisibilityListener();
		}
	}

	private attachVisibilityListener() {
		if (typeof document === "undefined" || this.boundHandleVisibilityChange)
			return;
		this.boundHandleVisibilityChange = () => {
			if (
				document.visibilityState === "hidden" &&
				(this.uploadTimeout || this.status === "syncing" || this.pendingUpload)
			) {
				logService.log("sync", "App hidden, forcing immediate sync...");
				this.performUpload();
			} else if (
				document.visibilityState === "visible" &&
				this.currentUid &&
				this.isOnline &&
				(this.status === "error" || this.pendingUpload)
			) {
				this.retrySync();
			}
		};
		document.addEventListener(
			"visibilitychange",
			this.boundHandleVisibilityChange,
		);
	}

	private triggerCombinedCloudUpdate() {
		if (!this.latestCloudMainDoc) return;

		const dbVersion = this.latestCloudMainDoc.playlists?.dbVersion || 1;
		const isV2 = dbVersion >= 2;

		// КРИТИЧНО: Якщо це v2, але підколекція ще в процесі завантаження - чекаємо,
		// щоб уникнути Race Condition та "блимання" UI
		if (isV2 && this.latestCloudCustomPlaylists === null) {
			return;
		}

		const combinedData = {
			...this.latestCloudMainDoc,
			playlists: { ...(this.latestCloudMainDoc.playlists || {}) },
		};

		// Якщо користувач вже на v2, беремо завантажену підколекцію
		if (isV2) {
			combinedData.playlists.customPlaylists =
				this.latestCloudCustomPlaylists || [];
		}

		this.handleCloudUpdate(combinedData);

		if (
			!this.hasInitialData &&
			this.latestCloudMainDoc &&
			(this.latestCloudCustomPlaylists !== null || !isV2)
		) {
			this.hasInitialData = true;
			if (this.status === "syncing") this.status = "up-to-date";
		}
	}

	/**
	 * migrateToV2 виконує перенесення плейлистів з масиву в головному документі
	 * в окремі документи підколекції playlists_v2.
	 */
	private async migrateToV2(uid: string, customPlaylists: Playlist[]) {
		logService.log(
			"sync",
			"Starting database migration to v2 (playlists subcollection)...",
		);
		const playlistsRef = collection(
			db(),
			COLLECTIONS.USERS,
			uid,
			"playlists_v2",
		);

		this.migrationInProgress = true;
		this.migrationTotal = customPlaylists.length;
		this.migrationCurrent = 0;

		try {
			if (customPlaylists.length === 0) {
				const userDocRef = doc(db(), COLLECTIONS.USERS, uid);
				const batch = writeBatch(db());
				batch.set(
					userDocRef,
					{
						playlists: { dbVersion: 2 },
						migrationV2At: Date.now(),
					},
					{ merge: true },
				);
				await batch.commit();
				logService.log(
					"sync",
					"Migration to v2 completed successfully (0 playlists).",
				);
				return;
			}

			// Firebase Batch обмежений 500 операціями
			const CHUNK_SIZE = 400;
			for (let i = 0; i < customPlaylists.length; i += CHUNK_SIZE) {
				const chunk = customPlaylists.slice(i, i + CHUNK_SIZE);
				const batch = writeBatch(db());

				for (const playlist of chunk) {
					if (playlist && playlist.id) {
						const pRef = doc(playlistsRef, playlist.id);
						batch.set(pRef, playlist);
					}
				}

				// Оновлюємо версію БД лише в останньому чанку
				if (i + CHUNK_SIZE >= customPlaylists.length) {
					const userDocRef = doc(db(), COLLECTIONS.USERS, uid);
					batch.set(
						userDocRef,
						{
							playlists: { dbVersion: 2 },
							migrationV2At: Date.now(),
						},
						{ merge: true },
					);
				}

				await batch.commit();
				this.migrationCurrent = Math.min(
					i + CHUNK_SIZE,
					customPlaylists.length,
				);
				logService.log(
					"sync",
					`Migration progress: ${this.migrationCurrent} / ${this.migrationTotal}`,
				);
			}

			logService.log("sync", "Migration to v2 completed successfully.");

			// Через фасад, а не голим ключем: `"slovko_playlists"` дублював префікс
			// рядком, тож перейменування STORAGE_PREFIX лишило б цей рядок позаду —
			// і міграція тихо перестала б прибирати за собою.
			localStorageProvider.removeItem("playlists");
		} catch (err) {
			/*
			 * `hasInitialData` ставиться й після збою: на ньому стоїть заставка, і без
			 * нього людина з відмовою бази не потрапила б у гру взагалі. Неповним
			 * набір від цього не стає — відправка сама читає хмару, зливає старий масив
			 * і пише його в підколекцію, тобто завершує перенесення. Тому потрібен
			 * саме повтор, а доти його не призначав ніхто.
			 */
			this.hasInitialData = true;
			this.handleSyncError("Migration to v2 failed:", err);
		} finally {
			this.migrationInProgress = false;
		}
	}

	/**
	 * Ініціалізація синхронізації для користувача
	 */
	init(uid: string) {
		if (this.currentUid === uid && this.unsubscribe) {
			logService.log(
				"sync",
				"Sync already initialized for this user, skipping.",
			);
			return;
		}

		this.stop();
		this.attachVisibilityListener();
		this.currentUid = uid;
		this.hasInitialData = false;
		this.status = this.isOnline ? "syncing" : "offline";
		this.latestCloudMainDoc = null;
		this.latestCloudCustomPlaylists = null;

		const userDocRef = doc(db(), COLLECTIONS.USERS, uid);
		const playlistsV2Ref = collection(
			db(),
			COLLECTIONS.USERS,
			uid,
			"playlists_v2",
		);

		/*
		 * Знімок із кешу тут не факт: без мережі SDK віддає порожнє або застаріле, і
		 * злиття прочитало б це як «у хмарі видалено», а міграція — як «плейлистів
		 * немає». `includeMetadataChanges` потрібен, щоб після такого знімка прийшов
		 * серверний, навіть якщо вміст не змінився.
		 */
		this.unsubscribe = onSnapshot(
			userDocRef,
			{ includeMetadataChanges: true },
			async (snapshot) => {
				if (snapshot.metadata.fromCache) return;
				const cloudData = snapshot.exists()
					? (snapshot.data() as UserCloudData)
					: {};
				const dbVersion = cloudData.playlists?.dbVersion || 1;

				if (dbVersion < 2) {
					logService.log(
						"sync",
						"Old dbVersion detected. Starting migration to v2.",
					);
					this.migrateToV2(uid, cloudData.playlists?.customPlaylists || []);
					return;
				}

				// --- Логіка очищення старого масиву через 3 дні ---
				if (
					dbVersion >= 2 &&
					cloudData.playlists?.customPlaylists !== undefined
				) {
					const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

					if (!cloudData.migrationV2At) {
						logService.log(
							"sync",
							"V2 user missing migration date. Setting it now.",
						);
						try {
							await updateDoc(userDocRef, { migrationV2At: Date.now() });
						} catch (e) {
							logService.error(
								"sync",
								"Failed to set fallback migration date",
								e,
							);
						}
					} else if (Date.now() - cloudData.migrationV2At > THREE_DAYS_MS) {
						logService.log(
							"sync",
							"3 days passed since V2 migration. Cleaning up...",
						);
						try {
							await updateDoc(userDocRef, {
								"playlists.customPlaylists": deleteField(),
								migrationV2At: deleteField(),
							});
							logService.log("sync", "Cleanup successful!");
						} catch (e) {
							logService.error("sync", "Failed to cleanup old playlists", e);
						}
					}
				}

				this.latestCloudMainDoc = cloudData;
				this.triggerCombinedCloudUpdate();

				// Один раз за сеанс: відновлення саме пише в документ, тож інакше воно
				// запускало б себе знову кожним знімком.
				if (this.historyCheckedFor === uid) return;
				if (
					!snapshot.exists() ||
					(cloudData.progress?.totalCorrect || 0) === 0
				) {
					this.historyCheckedFor = uid;
					this.checkForOrphanedHistory(uid);
				} else if (
					cloudData.progress &&
					!cloudData.progress.isActiveDaysRecovered &&
					(cloudData.progress.activeDaysCount || 0) === 0 &&
					(cloudData.progress.totalCorrect || 0) > 0
				) {
					this.historyCheckedFor = uid;
					this.checkForMissingActiveDays();
				}
			},
			(error) => this.handleSyncError("Main doc listener error:", error),
		);

		this.unsubscribePlaylists = onSnapshot(
			playlistsV2Ref,
			{ includeMetadataChanges: true },
			(snapshot) => {
				if (snapshot.metadata.fromCache) return;
				const customPlaylists = snapshot.docs.map(
					(doc) => doc.data() as Playlist,
				);
				this.latestCloudCustomPlaylists = customPlaylists;
				this.triggerCombinedCloudUpdate();
			},
			(error) => this.handleSyncError("Playlists v2 listener error:", error),
		);

		logService.log("sync", `Sync initialized for user: ${uid}`);

		if (dev && typeof window !== "undefined") {
			(window as unknown as { wordApp: unknown }).wordApp = {
				sync: this,
				stats: statisticsState,
				restorePoints: (amount: number, reason: string) =>
					this.restorePoints(amount, reason),
				recover: () => statisticsState.recoverProgressFromHistory(),
				getHistory: (start: string, end: string) =>
					statisticsState.getHistoryByRange(start, end),
			};
		}
	}

	/**
	 * Зупинка синхронізації
	 */
	stop() {
		this.unsubscribe?.();
		this.unsubscribe = null;
		this.unsubscribePlaylists?.();
		this.unsubscribePlaylists = null;
		if (this.uploadTimeout) {
			clearTimeout(this.uploadTimeout);
			this.uploadTimeout = null;
		}
		if (this.retryTimeout) {
			clearTimeout(this.retryTimeout);
			this.retryTimeout = null;
		}
		if (typeof document !== "undefined" && this.boundHandleVisibilityChange) {
			document.removeEventListener(
				"visibilitychange",
				this.boundHandleVisibilityChange,
			);
			this.boundHandleVisibilityChange = null;
		}
		this.isUploading = false;
		this.isDownloading = false;
		this.currentUid = null;
		this.retryCount = 0;
		this.consecutiveFailures = 0;
		this.lastFailureKind = null;
		this.lastErrorKey = null;
		this.status = "idle";
	}

	private handleNetworkChange(online: boolean) {
		this.isOnline = online;
		logService.log("sync", `Network: ${online ? "online" : "offline"}`);
		if (online) {
			this.retrySync();
			return;
		}
		if (this.retryTimeout) {
			clearTimeout(this.retryTimeout);
			this.retryTimeout = null;
		}
		this.lastFailureKind = "offline";
		this.lastErrorKey = "sync.status.offline";
		this.status = "offline";
	}

	retrySync() {
		if (this.retryTimeout) {
			clearTimeout(this.retryTimeout);
			this.retryTimeout = null;
		}
		this.retryCount = 0;
		this.consecutiveFailures = 0;
		this.lastFailureKind = null;
		this.lastErrorKey = null;
		if (!this.isOnline) {
			this.status = "offline";
			return;
		}
		if (this.currentUid && !this.unsubscribe) {
			this.init(this.currentUid);
			return;
		}
		if (
			this.pendingUpload ||
			this.status === "offline" ||
			this.status === "error"
		) {
			this.uploadAll();
		} else if (this.hasInitialData && this.status !== "syncing") {
			this.status = "up-to-date";
		}
	}

	private handleSyncError(label: string, error: unknown, countFailure = false) {
		const code = (error as { code?: string } | null)?.code;
		if (code !== "permission-denied" || currentUser()) {
			logService.error("sync", label, error);
		}
		if (countFailure) this.consecutiveFailures++;
		const { kind, retryable } = classifySyncFailure(error, this.isOnline);
		this.lastFailureKind = kind;
		this.lastErrorKey = errorToMessageKey(error);
		this.status = !this.isOnline && kind === "offline" ? "offline" : "error";
		if (retryable && this.isOnline) this.scheduleRetry();
	}

	private async checkForMissingActiveDays() {
		try {
			logService.warn("sync", "Triggering active days recovery...");
			const count = await statisticsState.recoverActiveDaysCount();
			if (count > 0) {
				this.uploadAll();
			} else {
				const currentProgress = progressStore.value;
				progressStore._internalSet({
					...currentProgress,
					activeDaysCount: Math.max(1, currentProgress.activeDaysCount || 0),
					isActiveDaysRecovered: true,
				});
				this.uploadAll();
			}
		} catch (e) {
			logService.error("sync", "Error checking missing active days:", e);
		}
	}

	private async checkForOrphanedHistory(uid: string) {
		try {
			const historyRef = collection(
				db(),
				COLLECTIONS.USERS,
				uid,
				COLLECTIONS.HISTORY,
			);
			const q = query(historyRef, limit(1));
			const snapshot = await getDocs(q);

			if (!snapshot.empty) {
				logService.warn("sync", "Found orphaned history. Recovering...");
				await statisticsState.recoverProgressFromHistory();
				this.uploadAll();
			}
		} catch (e) {
			logService.error("sync", "Error checking orphaned history:", e);
		}
	}

	resetLocalData() {
		progressStore.reset();
		playlistStore.reset();
	}

	uploadAll() {
		if (!currentUser() || !this.isOnline) return;

		this.pendingUpload = true;
		if (this.uploadTimeout) clearTimeout(this.uploadTimeout);
		this.uploadTimeout = setTimeout(() => {
			this.performUpload();
		}, 3000);
	}

	/**
	 * Відправити все зараз і сказати, чи воно справді доїхало.
	 *
	 * `false` — ні (немає мережі, відмова, вийшов час). Після виходу місцеві дані
	 * стираються, тож викликач мусить знати про це ДО стирання.
	 */
	async flush(timeoutMs = 10000): Promise<boolean> {
		if (!currentUser()) return true;
		if (!this.isOnline) return false;
		if (this.uploadTimeout) clearTimeout(this.uploadTimeout);
		const run = async () => {
			// Відправка, що вже триває, могла прочитати стан до останньої відповіді.
			while (this.isUploading) await this.uploadRun;
			return this.performUpload();
		};
		// Без зв'язку, про який браузер іще не знає, SDK чекає мовчки й без кінця.
		let timer: ReturnType<typeof setTimeout> | undefined;
		const expired = new Promise<boolean>((resolve) => {
			timer = setTimeout(() => resolve(false), timeoutMs);
		});
		try {
			return await Promise.race([run(), expired]);
		} finally {
			clearTimeout(timer);
		}
	}

	private performUpload(): Promise<boolean> {
		// Захоплюємо один раз: між перевіркою й записом лежить `await`, і за цей
		// час `currentUser` може стати іншим — тоді дані поїхали б у чужий документ.
		const user = currentUser();
		if (
			!user ||
			this.isDownloading ||
			!this.hasInitialData ||
			!this.isOnline ||
			this.isUploading
		) {
			return Promise.resolve(false);
		}

		this.uploadRun = this.upload(user);
		return this.uploadRun;
	}

	private async upload(
		user: NonNullable<ReturnType<typeof currentUser>>,
	): Promise<boolean> {
		this.isUploading = true;
		this.pendingUpload = false;
		this.status = "syncing";

		const uid = user.uid;
		const userDocRef = doc(db(), COLLECTIONS.USERS, uid);
		const profileRef = doc(db(), COLLECTIONS.PROFILES, uid);
		const playlistsV2Ref = collection(
			db(),
			COLLECTIONS.USERS,
			uid,
			"playlists_v2",
		);

		try {
			// Той самий день, що й у `todayActivity`: місцевий, а не за UTC. Інакше
			// після півночі новий день писав би поверх учорашнього.
			const today = localDayKey();
			const historyRef = doc(
				db(),
				COLLECTIONS.USERS,
				uid,
				COLLECTIONS.HISTORY,
				today,
			);

			/*
			 * Прогрес по словах приходить із підколекції `words`, а не з поля
			 * головного документа. Шістнадцять читань замість одного — ціна за те,
			 * що жоден із них не впирається в межу 1 МіБ і що запис торкається
			 * одного шарда замість усього прогресу.
			 */
			const wordsCollection = collection(db(), COLLECTIONS.USERS, uid, "words");
			const [snapshot, historySnap, profileSnap, shardSnaps] =
				await Promise.all([
					getDoc(userDocRef),
					getDoc(historyRef),
					getDoc(profileRef),
					Promise.all(
						allShardIds().map((id) => getDoc(doc(wordsCollection, id))),
					),
				]);

			const cloudData = snapshot.exists()
				? (snapshot.data() as UserCloudData)
				: {};
			const cloudHistory = historySnap.exists()
				? (historySnap.data() as DailyActivity)
				: null;

			/*
			 * Поки користувач не мігрував, слова лежать у старому полі — беремо
			 * звідти. Після міграції поле зникає, і джерелом стають шарди. Обидва
			 * шляхи існують одночасно рівно один прогін, і саме тому запис нижче
			 * робить перенесення й видалення ОДНИМ атомарним батчем.
			 */
			const shardedWords = mergeShards(
				shardSnaps.map((snap) =>
					snap.exists() ? (snap.data() as WordMap) : null,
				),
			);
			const legacyWords =
				(cloudData.progress as { words?: WordMap } | undefined)?.words ?? {};
			this.latestCloudWords =
				Object.keys(shardedWords).length > 0 ? shardedWords : legacyWords;
			if (cloudData.progress) {
				(cloudData.progress as { words?: WordMap }).words =
					this.latestCloudWords;
			}

			const dbVersion = cloudData.playlists?.dbVersion || 1;
			const isV2 = dbVersion >= 2;

			if (isV2 && this.latestCloudCustomPlaylists === null) {
				logService.warn("sync", "Aborting upload: playlists_v2 not loaded.");
				this.isUploading = false;
				this.status = "error";
				return false;
			}

			const cloudCustom = this.latestCloudCustomPlaylists;
			const localProgress = progressStore.value;
			const localSettings = settingsStore.value;
			// Застосунок міг простояти відкритим через північ: тоді в пам'яті ще
			// вчорашній день, і йому не місце в сьогоднішньому документі.
			const stored = progressStore.todayActivity;
			const activity = mergeDailyActivity(
				stored.date === today ? stored : null,
				cloudHistory,
			);
			const localPlaylists = playlistStore.getSnapshotState();
			const playlistBase = playlistStore.syncBaseFor(uid);

			const mergedProgress = mergeProgress(
				localProgress,
				(cloudData.progress || {}) as ProgressState,
			);
			const mergedSettings = mergeSettings(
				localSettings,
				cloudData.settings || null,
				(m, e) => logService.error("sync", m, e),
			);
			/*
			 * У v2 власні плейлисти лежать у підколекції, а головний документ їх не
			 * містить. Без цього рядка злиття бачило б «у хмарі плейлистів немає».
			 */
			const cloudPlaylists = {
				...cloudData.playlists,
				...(isV2 && { customPlaylists: cloudCustom }),
			} as PlaylistState;
			const mergedPlaylists = mergePlaylists(
				localPlaylists,
				cloudPlaylists,
				playlistBase,
				(m, e) => logService.error("sync", m, e),
			);

			/*
			 * Порівнюємо сам прогрес, а не лічильник: слухач документа щойно зрівняв
			 * `totalCorrect`, а слова приїжджають лише тут, із шардів. За умовою на
			 * лічильник новий пристрій лишався з «вивчено 0» назавжди.
			 */
			if (JSON.stringify(mergedProgress) !== JSON.stringify(localProgress)) {
				progressStore._internalSet(mergedProgress);
			}
			if (activity && activity !== stored) {
				progressStore._internalSetActivity(activity);
			}

			// `null` — хмарні плейлисти не розібралися: не пишемо їх, решту пишемо.
			const mainDocPlaylists = mergedPlaylists && {
				dbVersion: 2,
				systemPlaylists: mergedPlaylists.systemPlaylists,
				mistakeMetadata: mergedPlaylists.mistakeMetadata,
				updatedAt: mergedPlaylists.updatedAt,
			};

			/*
			 * МАПА СЛІВ НЕ ЙДЕ В ГОЛОВНИЙ ДОКУМЕНТ.
			 *
			 * Вона росте з кожним вивченим словом і впиралася б у межу 1 МіБ на
			 * документ, а кожна синхронізація перезаписувала б її цілком заради
			 * одного лічильника. Тепер слова живуть у підколекції `words` шардами,
			 * а сюди йде решта прогресу (підсумки, серії, дати) — вона обмежена за
			 * побудовою (CLOUD-DATABASE-v8 § 6.2).
			 */
			const { words: mergedWords, ...progressWithoutWords } = mergedProgress;
			const mergedData = {
				settings: mergedSettings,
				progress: { ...progressWithoutWords, dbVersion: WORDS_SCHEMA_VERSION },
				...(mainDocPlaylists && { playlists: mainDocPlaylists }),
				lastSync: Date.now(),
			};

			const profileUpdate = profileFromProgress(user, mergedProgress);
			// Згоду дивимося в самому профілі: її могли відкликати на іншому пристрої.
			const hidden = hiddenStats(profileSnap.data(), profileUpdate);
			for (const key of hidden) delete profileUpdate[key];
			const batch = writeBatch(db());
			batch.set(userDocRef, mergedData, { merge: true });

			/*
			 * Пишемо лише ті шарди, які справді змінилися. Одне вивчене слово —
			 * один документ замість усього прогресу.
			 *
			 * Стару мапу з головного документа прибираємо ТИМ САМИМ батчем: батч
			 * атомарний, тож або шарди й видалення застосуються разом, або не
			 * застосується нічого. Проміжного стану, у якому прогрес уже стерто, а
			 * шардів ще немає, не існує.
			 */
			const wordsRef = collection(db(), COLLECTIONS.USERS, uid, "words");
			const shards = splitIntoShards(mergedWords ?? {});
			const dirty = changedShardIds(
				mergedWords ?? {},
				this.latestCloudWords ?? {},
			);
			for (const id of dirty) {
				batch.set(doc(wordsRef, id), shards[id]);
			}
			if (
				(cloudData.progress as { dbVersion?: number } | undefined)
					?.dbVersion !== WORDS_SCHEMA_VERSION
			) {
				batch.set(
					userDocRef,
					{ progress: { words: deleteField() } },
					{ merge: true },
				);
				logService.log(
					"sync",
					`Міграція прогресу до v${WORDS_SCHEMA_VERSION}: ${dirty.length} шардів`,
				);
			}
			this.latestCloudWords = mergedWords ?? {};
			batch.set(
				profileRef,
				{
					...profileUpdate,
					...Object.fromEntries(hidden.map((key) => [key, deleteField()])),
					updatedAt: serverTimestamp(),
				},
				{ merge: true },
			);
			if (activity) {
				batch.set(historyRef, activity, { merge: true });
			}

			const mergedCustom = mergedPlaylists?.customPlaylists ?? [];
			const mergedIds = new Set(mergedCustom.map((p: Playlist) => p.id));
			for (const playlist of mergedCustom) {
				const cloudPlaylist = cloudCustom?.find((p) => p.id === playlist.id);
				if (
					!cloudPlaylist ||
					JSON.stringify(cloudPlaylist) !== JSON.stringify(playlist)
				) {
					const pRef = doc(playlistsV2Ref, playlist.id);
					batch.set(pRef, playlist, { merge: true });
				}
			}

			// Сюди потрапляє лише те, що видалив сам користувач: злиття не викидає
			// плейлист, якого цей пристрій просто ще не бачив.
			if (mergedPlaylists && isV2 && cloudCustom) {
				for (const cloudPlaylist of cloudCustom) {
					if (!mergedIds.has(cloudPlaylist.id)) {
						batch.delete(doc(playlistsV2Ref, cloudPlaylist.id));
					}
				}
			}

			// Поки читали хмару, акаунт міг змінитися.
			if (currentUser()?.uid !== uid) return false;
			await batch.commit();

			if (mergedPlaylists && this.currentUid === uid) {
				// Слухач підколекції приходить окремо від слухача документа. Якщо він
				// ще мовчить, «свіжий документ і старий список» видалили б новий плейлист.
				if (this.latestCloudCustomPlaylists === cloudCustom) {
					this.latestCloudCustomPlaylists = mergedPlaylists.customPlaylists;
				}
				this.adoptPlaylists(uid, mergedPlaylists, localPlaylists);
			}

			this.retryCount = 0;
			this.consecutiveFailures = 0;
			this.lastFailureKind = null;
			this.lastErrorKey = null;
			this.lastSyncAttempt = Date.now();
			this.status = "up-to-date";
			logService.log("sync", "Upload successful");

			if (this.hasPendingCloudUpdate) {
				this.hasPendingCloudUpdate = false;
				// Інакше `handleCloudUpdate` побачить «ще відправляю» і відкладе знову.
				this.isUploading = false;
				this.triggerCombinedCloudUpdate();
			}
			return true;
		} catch (e: unknown) {
			this.isUploading = false;
			this.handleSyncError("Sync Upload Error:", e, true);
			return false;
		} finally {
			this.isUploading = false;
			if (this.pendingUpload) this.performUpload();
		}
	}

	/**
	 * Прийняти стан, який щойно став спільним із хмарою.
	 *
	 * `before` — місцевий стан, із якого його злито. Те, що людина встигла змінити
	 * за час запиту, порівнюється саме з ним і лишається незмінним.
	 */
	private adoptPlaylists(
		uid: string,
		shared: PlaylistState,
		before: PlaylistState,
	) {
		const next = mergePlaylists(
			playlistStore.getSnapshotState(),
			shared,
			before,
		);
		if (next) playlistStore._internalSet(next, { uid, state: shared });
	}

	private handleCloudUpdate(cloudData: UserCloudData) {
		// Захоплюємо один раз: `currentUser` може змінитися між зверненнями.
		const user = currentUser();
		if (!user) return;
		if (this.isUploading) {
			this.hasPendingCloudUpdate = true;
			return;
		}

		this.isDownloading = true;
		try {
			if (cloudData.settings) {
				const localSettings = settingsStore.value;
				const merged = mergeSettings(
					localSettings,
					cloudData.settings,
					(m, e) => logService.error("sync", m, e),
				);
				if (JSON.stringify(merged) !== JSON.stringify(localSettings)) {
					settingsStore._internalUpdate(merged);
				}
			}

			if (cloudData.progress) {
				const result = ProgressStateSchema.safeParse(cloudData.progress);
				if (result.success) {
					const merged = mergeProgress(progressStore.value, result.data);
					progressStore._internalSet(merged);
				}
			}

			if (cloudData.playlists) {
				const localPlaylists = playlistStore.getSnapshotState();
				const cloudPlaylists = cloudData.playlists as PlaylistState;
				const merged = mergePlaylists(
					localPlaylists,
					cloudPlaylists,
					playlistStore.syncBaseFor(user.uid),
					(m, e) => logService.error("sync", m, e),
				);
				if (merged) {
					// Спільне з хмарою — рівно те, що в ній лежить. Місцеві правки, яких
					// там іще немає, лишаються різницею з базою і поїдуть наступною відправкою.
					playlistStore._internalSet(merged, {
						uid: user.uid,
						state: cloudPlaylists,
					});
				}
			}
			friendsStore.checkFollowerNotifications();
		} catch (e) {
			logService.error("sync", "Sync Download Error:", e);
		} finally {
			this.isDownloading = false;
		}
	}

	async restorePoints(amount: number, reason: string) {
		if (!currentUser() || amount <= 0) return;
		const current = progressStore.value;
		const record = { amount, reason, timestamp: Date.now(), adminId: "system" };
		progressStore._internalSet({
			...current,
			totalCorrect: current.totalCorrect + amount,
			restoredPoints: (current.restoredPoints || 0) + amount,
			restorationHistory: [...(current.restorationHistory || []), record].slice(
				-10,
			),
		});
		this.uploadAll();
	}

	private scheduleRetry() {
		if (
			this.retryCount >= RETRY_CONFIG.maxAttempts ||
			this.consecutiveFailures >= 5
		) {
			this.status = "error";
			return;
		}
		if (this.retryTimeout) clearTimeout(this.retryTimeout);
		const delay = computeRetryDelay(
			this.retryCount,
			RETRY_CONFIG.baseDelay,
			RETRY_CONFIG.maxDelay,
		);
		this.retryCount++;
		this.retryTimeout = setTimeout(() => {
			this.retryTimeout = null;
			if (this.isOnline && currentUser()) this.performUpload();
		}, delay);
	}

	getStatus() {
		return {
			status: this.status,
			isOnline: this.isOnline,
			lastSync: this.lastSyncAttempt,
			failureKind: this.lastFailureKind,
			errorKey: this.lastErrorKey,
		};
	}
}

export const SyncService = new SyncServiceClass();
