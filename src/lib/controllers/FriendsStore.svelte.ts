import { currentUser } from "../services/firebase/config";
import { watchFollows } from "../services/firebase/userDataService";
/*
 * Ліниві акцесори до Firebase.
 *
 * SDK піднімається при ПЕРШОМУ зверненні, а не на імпорті цього модуля: інакше
 * будь-який тест, що транзитивно тягне файл, вимагав би бойових ключів, щоб
 * узагалі зібратися (CLOUD-DATABASE-v8 § 10.1).
 */

import {
	FriendsService,
	type FollowRecord,
	type UserProfile,
} from "../services/firebase/FriendsService";
import { logService } from "../services/logService.svelte";
import { settingsStore } from "./SettingsStore.svelte";

class FriendsStoreClass {
	following = $state<FollowRecord[]>([]);
	followers = $state<FollowRecord[]>([]);
	profilesCache = $state<Record<string, UserProfile>>({});

	isLoading = $state(false);
	lastUpdated = $state(0);

	private unsubs: (() => void)[] = [];
	private isFirstFollowerLoad = $state(true);
	private followersLoaded = $state(false);
	private followingLoaded = $state(false);
	private isCheckingNotifications = false;

	constructor() {
		// Використовуємо $effect.root для створення глобального ефекту без прив'язки до компонента
		$effect.root(() => {
			$effect(() => {
				const uids = this.mutualFriends.map((f) => f.uid);
				// Використовуємо динамічний імпорт або відкладений доступ, щоб уникнути ReferenceError при ініціалізації
				import("../services/firebase/PresenceService.svelte").then(
					({ PresenceService }) => {
						PresenceService.limitBackgroundTracking(uids, 20);
					},
				);
			});
		});
	}

	/**
	 * Перевірити сповіщення про підписників.
	 * Цей метод має запускатися ТІЛЬКИ коли:
	 * 1. Список підписників завантажено (followersLoaded = true)
	 * 2. Налаштування з хмари завантажено (SyncService.hasInitialData = true)
	 */
	async checkFollowerNotifications() {
		if (!this.followersLoaded || this.isCheckingNotifications) return;

		this.isCheckingNotifications = true;

		try {
			// Гарантовано чекаємо, поки SyncService завантажить початкові налаштування з хмари
			const { SyncService } =
				await import("../services/firebase/SyncService.svelte");
			if (!SyncService.hasInitialData) {
				logService.log(
					"sync",
					"Postponing follower check: SyncService not ready",
				);
				return;
			}

			// Якщо це вже не перше завантаження і ми вже все перевірили — виходимо
			if (!this.isFirstFollowerLoad) return;

			const lastSeen = settingsStore.value.lastSeenFollowerAt || 0;
			logService.log(
				"sync",
				`Checking follower notifications. Last seen: ${lastSeen}, Followers: ${this.followers.length}`,
			);

			// Сортуємо від найновіших до найстаріших
			// Якщо lastSeen === 0 (новий пристрій), показуємо тільки підписки за останні 12 годин
			const safetyCutoff =
				lastSeen === 0 ? Date.now() - 12 * 60 * 60 * 1000 : lastSeen;

			const unseenFollowers = this.followers
				.filter((f) => f.followedAt && f.followedAt.toMillis() > safetyCutoff)
				.sort(
					(a, b) =>
						(b.followedAt?.toMillis() || 0) - (a.followedAt?.toMillis() || 0),
				);

			if (unseenFollowers.length > 0) {
				logService.log(
					"sync",
					`Found ${unseenFollowers.length} unseen followers since ${new Date(safetyCutoff).toISOString()}`,
				);

				// Показуємо тільки 3 найновіших, щоб не спамити
				unseenFollowers
					.slice(0, 3)
					.forEach((f) => this.triggerFollowerNotification(f));

				// Оновлюємо таймстамп найновішого, щоб наступного разу не показувати
				const latestMs = unseenFollowers[0].followedAt?.toMillis();
				if (latestMs && latestMs > lastSeen) {
					settingsStore.update({ lastSeenFollowerAt: latestMs });
				}
			} else {
				// Навіть якщо нових немає, ми помічаємо, що перша перевірка пройшла успішно
				// Це запобігає повторним перевіркам при кожному оновленні списку
				if (this.followers.length > 0) {
					const latestMs = Math.max(
						...this.followers.map((f) => f.followedAt?.toMillis() || 0),
					);
					if (latestMs > lastSeen) {
						settingsStore.update({ lastSeenFollowerAt: latestMs });
					}
				}
			}

			this.isFirstFollowerLoad = false;
		} finally {
			this.isCheckingNotifications = false;
		}
	}

	/**
	 * Ініціалізувати real-time підписки для поточного користувача
	 */
	init(uid: string) {
		this.stop(); // Очищуємо попередні підписки
		this.isFirstFollowerLoad = true;
		this.followersLoaded = false;
		this.followingLoaded = false;

		logService.log("sync", "Initializing real-time FriendsStore for:", uid);

		/*
		 * Мережа — в `userDataService`, тут лише стан.
		 *
		 * SDK бази в модулі з рунами означав би, що мережевий шар не підмінити в
		 * тесті й не винести; одна відписка на обидві підписки повертається звідти.
		 */
		const unsubscribe = watchFollows(uid, (kind, docs) => {
			if (kind === "following") {
				this.following = docs as FollowRecord[];
				this.followingLoaded = true;
				this.lastUpdated = Date.now();
				this.refreshProfiles(this.following);
				return;
			}

			const oldFollowers = this.followers;
			const newFollowers = docs as FollowRecord[];

			this.followers = newFollowers;
			this.lastUpdated = Date.now();
			this.followersLoaded = true;

			// Спроба 1: Перевірити сповіщення при завантаженні списку
			import("../services/firebase/SyncService.svelte").then(
				({ SyncService }) => {
					if (SyncService.hasInitialData && this.isFirstFollowerLoad) {
						this.checkFollowerNotifications();
					}
				},
			);

			// Real-time обробка (якщо це вже НЕ перше завантаження)
			if (!this.isFirstFollowerLoad) {
				const oldUids = new Set(oldFollowers.map((f) => f.uid));
				const added = newFollowers.filter((f) => !oldUids.has(f.uid));

				if (added.length > 0) {
					let latestMs = settingsStore.value.lastSeenFollowerAt || 0;
					added.forEach((f) => {
						this.triggerFollowerNotification(f);
						if (f.followedAt) {
							const ms = f.followedAt.toMillis();
							if (ms > latestMs) latestMs = ms;
						}
					});
					settingsStore.update({ lastSeenFollowerAt: latestMs });
				}
			}

			this.refreshProfiles(this.followers);
		});

		this.unsubs.push(unsubscribe);
	}

	/**
	 * Викликає сповіщення про нового підписника
	 */
	private triggerFollowerNotification(follower: FollowRecord) {
		import("../services/firebase/PresenceService.svelte").then(
			({ PresenceService }) => {
				// Не показуємо, якщо ми вже підписані у відповідь (можливо)
				// Але зазвичай краще показати в будь-якому випадку як приємну подію
				PresenceService.addFollowerNotification(follower.uid, {
					name: follower.displayName,
					photoURL: follower.photoURL,
				});
			},
		);
	}

	/**
	 * Зупинити всі підписки
	 */
	stop() {
		this.unsubs.forEach((unsub) => unsub());
		this.unsubs = [];
	}

	/**
	 * Завантажити всі дані про друзів (Legacy / Force refresh)
	 */
	async refreshAll() {
		// Захоплюємо один раз: `currentUser` може змінитися між зверненнями.
		const user = currentUser();
		if (!user) return;
		// Метод init тепер робить це автоматично через snapshot
		if (this.unsubs.length === 0) {
			this.init(user.uid);
		}
	}

	/**
	 * Фонове завантаження актуальних профілів для списку UIDs
	 */
	private async refreshProfiles(records: FollowRecord[]) {
		// Беремо унікальні UIDs, яких ще немає в кеші або які потребують оновлення (ім'я "User")
		const uidsToFetch = records
			.filter((r) => !this.profilesCache[r.uid] || r.displayName === "User")
			.map((r) => r.uid);

		const uniqueUids = [...new Set(uidsToFetch)];
		if (uniqueUids.length === 0) return;

		logService.log(
			"presence",
			`Batch fetching ${uniqueUids.length} profiles...`,
		);

		const profiles = await FriendsService.getUserProfiles(uniqueUids);

		profiles.forEach((profile) => {
			this.profilesCache[profile.uid] = profile;

			// Перевіряємо, чи потрібно синхронізувати ім'я в БД
			const record = records.find((r) => r.uid === profile.uid);
			if (record && record.displayName !== profile.displayName) {
				FriendsService.refreshContactData(profile.uid);
			}
		});
	}

	/**
	 * Отримати ім'я користувача (пріоритет на кеш профілю)
	 */
	resolveName(uid: string, fallback: string): string {
		return this.profilesCache[uid]?.displayName || fallback || "User";
	}

	/**
	 * Отримати фото користувача (пріоритет на кеш профілю)
	 */
	resolvePhoto(uid: string, fallback: string | null): string | null {
		return this.profilesCache[uid]?.photoURL || fallback;
	}

	/**
	 * Отримати профіль користувача з кешу або завантажити
	 */
	async getProfile(uid: string): Promise<UserProfile | null> {
		if (this.profilesCache[uid]) return this.profilesCache[uid];

		const profile = await FriendsService.getUserProfile(uid);
		if (profile) {
			this.profilesCache[uid] = profile;
		}
		return profile;
	}

	/**
	 * Лічильники (реактивно). `null` — список іще не прочитано, і це не нуль.
	 */
	followingCount = $derived(
		this.followingLoaded ? this.following.length : null,
	);
	followersCount = $derived(
		this.followersLoaded ? this.followers.length : null,
	);

	/**
	 * Взаємні друзі (реактивно)
	 */
	mutualFriends = $derived.by(() => {
		const followerUids = new Set(this.followers.map((f) => f.uid));
		return this.following.filter((f) => followerUids.has(f.uid));
	});

	/**
	 * Перевірити чи користувач у підписках (реактивно)
	 */
	isFollowing(uid: string): boolean {
		return this.following.some((f) => f.uid === uid);
	}

	/**
	 * Перевірити чи користувач підписаний на мене (реактивно)
	 */
	isFollower(uid: string): boolean {
		return this.followers.some((f) => f.uid === uid);
	}

	/**
	 * Перевірити чи ми взаємні друзі (реактивно)
	 */
	isMutual(uid: string): boolean {
		return this.isFollowing(uid) && this.isFollower(uid);
	}

	/**
	 * Скинути стан (при логауті)
	 */
	reset() {
		this.stop();
		this.following = [];
		this.followers = [];
		this.profilesCache = {};
		this.lastUpdated = 0;
	}
}

export const friendsStore = new FriendsStoreClass();
