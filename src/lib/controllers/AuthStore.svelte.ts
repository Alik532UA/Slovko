import { logService } from "../services/logService.svelte";
import { AuthService } from "../services/firebase/AuthService";
import { SyncService } from "../services/firebase/SyncService.svelte";
import { friendsStore } from "./FriendsStore.svelte";
import { statisticsState } from "./StatisticsState.svelte";
import { notificationStore } from "./NotificationStore.svelte";
import { settingsStore } from "./SettingsStore.svelte";
import { localStorageProvider } from "../services/storage/storageProvider";
import type { User } from "firebase/auth";
import { browser } from "$app/env";

/**
 * Інтерфейс для серіалізованого стану користувача
 * SSoT: Зберігаємо тільки необхідні дані, не весь Firebase User об'єкт
 */
interface AuthState {
	uid: string | null;
	email: string | null;
	displayName: string | null;
	photoURL: string | null;
	originalPhotoURL: string | null;
	isAnonymous: boolean;
	isGuest: boolean;
	providerId: string | null;
}

/**
 * Створює серіалізований стан з Firebase User
 */
function serializeUser(user: User | null): AuthState {
	if (!user) {
		return {
			uid: null,
			email: null,
			displayName: null,
			photoURL: null,
			originalPhotoURL: null,
			isAnonymous: false,
			isGuest: true,
			providerId: null,
		};
	}

	const googleProvider = user.providerData.find(
		(p) => p.providerId === "google.com",
	);

	return {
		uid: user.uid,
		email: user.email,
		displayName: user.displayName,
		photoURL: user.photoURL,
		originalPhotoURL: googleProvider?.photoURL || null,
		isAnonymous: user.isAnonymous,
		isGuest: user.isAnonymous,
		providerId: user.providerData[0]?.providerId || null,
	};
}

/**
 * ІМ'Я ГОСТЯ ЖИВЕ ЛОКАЛЬНО, окремим ключем.
 *
 * Гість без акаунта міняв собі ім'я «успішно»: поле вводу відкривалося, ім'я
 * друкувалося, «зберегти» закривало поле — і в заголовку лишалося старе
 * значення. Причина рівно в `updateProfile()` нижче: `if (!this.firebaseUser)
 * return`. А анонімного сеансу застосунок сам не створює — `signInAnonymously`
 * кличе рівно один `FeedbackService`, тобто анонім є лише в того, хто хоч раз
 * надіслав відгук. У решти `firebaseUser` — `null`, і введене зникало.
 *
 * Чому ОКРЕМИЙ ключ, а не поле в налаштуваннях: `AppSettings` синхронізуються в
 * хмару (`SyncService.mergeSettings`), тож гостьове ім'я поїхало б в акаунт саме
 * собою — і сперечалося б там із іменем акаунта. Тут воно нікуди не їде, поки
 * його не віддасть `claimGuestName()` при реєстрації.
 */
const GUEST_NAME_KEY = "guestName";

/**
 * Ким скінчився попередній сеанс на цьому пристрої: `guest` або `account`.
 *
 * Гостю нема чого чекати з хмари, а відповідь «хто увійшов» приходить лише
 * після ~200 КБ Firebase SDK. Без цієї позначки кожен гість дивився б на
 * заставку, доки вони їдуть, — а без мережі не дочекався б ніколи.
 *
 * Це підказка, а не джерело правди: якщо вона помиляється і сеанс таки є,
 * `isDataReady` стає хибним, щойно Firebase про нього скаже, і застосунок
 * дочікується хмарних даних як завжди.
 */
const LAST_SESSION_KEY = "lastSession";

/**
 * AuthStore - керування станом автентифікації.
 */
class AuthStore {
	private _state = $state<AuthState>(serializeUser(null));
	private _isInitialized = $state(false);
	private firebaseUser: User | null = null;
	/** Ім'я, яке гість дав собі до будь-якого акаунта. */
	private _guestName = $state<string | null>(null);
	/** Сеансу, найімовірніше, немає — можна не чекати на Firebase. */
	private expectsGuest = $state(false);

	constructor() {
		/*
		 * Тільки в браузері. Підписка на стан автентифікації — це мережа, і на
		 * сервері вона не має сенсу: сеанс живе в браузері відвідувача
		 * (CLOUD-DATABASE-v8 § 10.1 — SDK не піднімається сам собою).
		 *
		 * Ціна відсутності цієї умови була не теоретична. Доки в проєкті була
		 * одна сторінка з `ssr = false`, конструктор на сервері не виконувався
		 * ніколи. Щойно з'явилася сторінка з увімкненим SSR, підписка
		 * спрацювала в Node, `updateState` покликав `FriendsService.clearCache()`
		 * — а той у серверному графі модулів на той момент ще `undefined`, бо
		 * імпорти замкнені в коло. Процес падав із `TypeError`, і виглядало це
		 * як обрив з'єднання: сторінка не віддавалася зовсім.
		 */
		if (!browser) return;

		// Гідрація — у конструкторі, запис — у мутаторі (SVELTE-CORE-v8 § 1.9).
		this._guestName = localStorageProvider.getItem(GUEST_NAME_KEY);

		const lastSession = localStorageProvider.getItem(LAST_SESSION_KEY);
		// Позначки ще немає: чекаємо лише там, де застосунком уже користувалися.
		this.expectsGuest =
			lastSession === null
				? localStorageProvider.getItem("settings") === null
				: lastSession === "guest";

		AuthService.init((user) => {
			logService.log("debug", "[AuthStore] onAuthStateChanged:", {
				uid: user?.uid,
				isAnonymous: user?.isAnonymous,
			});
			this.updateState(user);
			this._isInitialized = true;
		});
	}

	get user() {
		return this._state;
	}
	get isInitialized() {
		return this._isInitialized;
	}
	get isDataReady() {
		if (!this._isInitialized) return this.expectsGuest;
		return this._state.isGuest || SyncService.hasInitialData;
	}
	get isAnonymous() {
		return this._state.isAnonymous;
	}
	get isGuest() {
		return this._state.isGuest;
	}
	get uid() {
		return this._state.uid;
	}
	get email() {
		return this._state.email;
	}
	/**
	 * Ім'я акаунта, а для гостя — те, яке він дав собі сам.
	 *
	 * Локальне ім'я підставляється ЛИШЕ гостю (`isGuest` покриває і анонімний
	 * вхід, і повну відсутність сеансу). Для акаунта без імені запасним
	 * лишається початок пошти, як і було: чуже локальне ім'я на акаунті
	 * виглядало б так, ніби акаунт назвали за спиною власника.
	 */
	get displayName() {
		return (
			this._state.displayName || (this._state.isGuest ? this._guestName : null)
		);
	}
	get photoURL() {
		return this._state.photoURL;
	}
	get originalPhotoURL() {
		return this._state.originalPhotoURL;
	}
	/**
	 * Вхід керується Google, тобто пароля в Slovko немає.
	 *
	 * Від цього залежать обидві форми безпеки: змінювати нема чого, а для
	 * видалення потрібна повторна автентифікація вікном Google, а не полем
	 * пароля (`AuthService.deleteAccount` розгалужується так само).
	 */
	get isGoogleAccount() {
		return this._state.providerId === "google.com";
	}

	private updateState(user: User | null) {
		const oldUid = this._state.uid;
		const isSameUser = user !== null && user.uid === oldUid;

		this.firebaseUser = user;
		localStorageProvider.setItem(
			LAST_SESSION_KEY,
			user && !user.isAnonymous ? "account" : "guest",
		);
		void import("../services/firebase/FriendsService").then(
			({ FriendsService }) => FriendsService.clearCache(),
		);
		/*
		 * Та сама людина з новим ім'ям, фото чи прив'язаним входом: скидати нема
		 * чого. Повторний скид обнуляв `lastSeenFollowerAt`, а хмарні налаштування
		 * вдруге не приїжджали — тож сповіщення про підписників показувалися знову.
		 */
		if (isSameUser) {
			this._state = serializeUser(user);
			return;
		}
		statisticsState.clearCache();
		notificationStore.clear();
		settingsStore.resetUserSpecificData();

		if (user) {
			this._state = serializeUser(user);
			SyncService.init(user.uid);
			void import("../services/firebase/PresenceService.svelte").then(
				({ PresenceService }) => PresenceService.init(user.uid),
			);
			friendsStore.init(user.uid);
		} else {
			if (oldUid) {
				void import("../services/firebase/PresenceService.svelte").then(
					({ PresenceService }) => PresenceService.goOffline(oldUid),
				);
			}
			SyncService.stop();
			friendsStore.stop();
			friendsStore.reset();
			this._state = serializeUser(null);
		}

		logService.log("debug", "[AuthStore] State updated:", {
			uid: this._state.uid,
			email: this._state.email,
			isAnonymous: this._state.isAnonymous,
		});
	}

	/**
	 * ВХІД І РЕЄСТРАЦІЯ ЙДУТЬ ЛИШЕ ЧЕРЕЗ ЦІ ТРИ МЕТОДИ — і причина не в
	 * охайності шарів, а в тому, що `onAuthStateChanged` МОВЧИТЬ НА ПРИВ'ЯЗЦІ.
	 *
	 * Слухач у Firebase будиться лише тоді, коли змінився `uid`
	 * (`notifyAuthListeners`: `if (this.lastNotifiedUid !== currentUid)` —
	 * `idTokenSubscription` смикається щоразу, `authStateSubscription` ні).
	 * А прив'язка — це той самий акаунт із новим провайдером, тобто `uid` той
	 * самий ЗА ВИЗНАЧЕННЯМ. Отже `linkWithCredential` і `linkWithPopup`
	 * проходять повз слухача, і стан оновити нікому.
	 *
	 * Ціна була видима. Анонім — а він заводиться рівно в того, хто надіслав
	 * відгук (`FeedbackService` єдиний кличе `signInAnonymously`) —
	 * реєструвався поштою і ЛИШАВСЯ ДЛЯ ЗАСТОСУНКУ ГОСТЕМ: попередження гостя
	 * на місці, вкладки замкнені, і так до перезавантаження сторінки.
	 *
	 * Через це `updateState` тут викликається БЕЗУМОВНО, а не «якщо слухач не
	 * спрацював»: відрізнити ці два випадки по `uid` неможливо — на прив'язці
	 * він не змінився саме тому, що вже дорівнює тому, який лежить у стані.
	 * Повторний виклик на шляху, де слухач таки спрацював, безпечний:
	 * `updateState` на тому самому `uid` лише оновлює знімок користувача й не
	 * скидає дані та не переініціалізує сервіси.
	 */
	async loginWithGoogle() {
		return await this.adoptNewAccount(await AuthService.linkWithGoogle());
	}

	async registerWithEmail(email: string, password: string) {
		return await this.adoptNewAccount(
			await AuthService.linkWithEmail(email, password),
		);
	}

	/**
	 * Вхід у СВІЙ акаунт — і тому єдиний із трьох без `claimGuestName`.
	 *
	 * Гостьове ім'я віддається лише щойно створеному акаунту. Той, що існував
	 * до цього входу, — сутність поза цим браузером: підставити йому ім'я,
	 * набране тут гостем, означало б перейменувати чужий акаунт за спиною
	 * власника.
	 */
	async signInWithEmail(email: string, password: string) {
		const user = await AuthService.signInWithEmail(email, password);
		if (user) this.updateState(user);
		return user;
	}

	/** Спільний хвіст реєстрації: підхопити стан і віддати гостьове ім'я. */
	private async adoptNewAccount(user: User | null) {
		if (!user) return user;
		this.updateState(user);
		await this.claimGuestName(user);
		return user;
	}

	async changePassword(currentPassword: string, newPassword: string) {
		return await AuthService.changePassword(currentPassword, newPassword);
	}

	async sendPasswordReset() {
		if (this._state.email)
			return await AuthService.sendPasswordReset(this._state.email);
	}

	async deleteAccount(password: string) {
		return await AuthService.deleteAccount(password);
	}

	async updateProfile(displayName?: string, photoURL?: string) {
		if (!this.firebaseUser) return;
		try {
			const updatedUser = await AuthService.updateProfile(
				displayName,
				photoURL,
			);
			this.updateState(updatedUser as User);
			const { FriendsService } =
				await import("../services/firebase/FriendsService");
			await FriendsService.updatePublicProfile();
		} catch (error) {
			logService.error("debug", "[AuthStore] Failed to update profile", error);
			throw error;
		}
	}

	/**
	 * Задати ім'я — акаунту або, якщо акаунта немає, собі як гостю.
	 *
	 * Одна точка входу для обох станів: інтерфейсу не треба знати, чи є сеанс,
	 * і саме через це знання його раніше й не було — форма кликала
	 * `updateProfile()`, який для гостя тихо виходив.
	 */
	async setDisplayName(name: string) {
		const trimmed = name.trim();
		if (!trimmed) return;

		if (this.firebaseUser) {
			await this.updateProfile(trimmed);
			return;
		}

		this._guestName = trimmed;
		localStorageProvider.setItem(GUEST_NAME_KEY, trimmed);
	}

	/**
	 * Віддати гостьове ім'я щойно створеному акаунту — і лише йому.
	 *
	 * Умова `!user.displayName` тримає межу: акаунт, який уже має ім'я (вхід
	 * через Google, повторний вхід поштою), не перезаписується. Після передачі
	 * локальний ключ прибирається — інакше те саме ім'я лежало б у двох місцях і
	 * розійшлося б із першою ж правкою.
	 *
	 * Кличе це `adoptNewAccount()` — і ніхто ззовні: з форми цей крок легко
	 * забути в одному з двох шляхів реєстрації, а мовчазна втрата імені нічим
	 * себе не виявляє.
	 *
	 * `user` приходить параметром, а не береться з `this.firebaseUser`, щоб не
	 * залежати від порядку оновлення стану: на прив'язці `onAuthStateChanged`
	 * не спрацьовує зовсім, і перевірка всередині `updateProfile()` відкинула б
	 * передачу саме на реєстрації — єдиному моменті, для якого вона й існує.
	 */
	private async claimGuestName(user: User | null) {
		if (!user || user.displayName || !this._guestName) return;
		const claimed = this._guestName;
		this._guestName = null;
		localStorageProvider.removeItem(GUEST_NAME_KEY);
		try {
			const updated = await AuthService.updateProfile(claimed);
			if (updated) this.updateState(updated);
			const { FriendsService } =
				await import("../services/firebase/FriendsService");
			await FriendsService.updatePublicProfile();
		} catch (error) {
			logService.error(
				"debug",
				"[AuthStore] Failed to claim guest name",
				error,
			);
		}
	}

	/**
	 * Вийти з акаунта. Місцеві дані стираються, тож спершу остання відправка.
	 *
	 * `false` — вона не вдалася, і нічого не зроблено: людина або лишається, або
	 * виходить свідомо, з `discardUnsaved`. Збій самого виходу кидає, і місцеві
	 * дані при цьому цілі.
	 */
	async logout(discardUnsaved = false): Promise<boolean> {
		logService.log("debug", "[AuthStore] Logging out...");
		if (!discardUnsaved && !(await SyncService.flush())) {
			logService.warn("debug", "[AuthStore] Final sync failed, logout held");
			return false;
		}
		// Спершу вихід: якщо він не вдався, людина лишається зі своїми даними.
		await AuthService.logout();
		SyncService.resetLocalData();
		return true;
	}
}

export const authStore = new AuthStore();
