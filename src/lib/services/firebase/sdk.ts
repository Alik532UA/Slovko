import { logService } from "../logService.svelte";

/**
 * Відкладене завантаження Firebase SDK.
 *
 * SDK — половина коду, який застосунок віддавав до першої картки, а потрібен
 * він лише після неї. Тому важкий код лежить у `sdkBundle.ts` і приїжджає
 * динамічним імпортом, а сервіси кличуть ТІ САМІ функції звідси: кожна з них
 * лише передає виклик завантаженому SDK.
 *
 * **Умова для того, хто кличе.** До завантаження виклик кидає. Його гарантує
 * один із двох шляхів: або є користувач (він з'являється лише з підписки
 * `AuthService.init`, тобто вже після завантаження), або функція сама чекає
 * `loadFirebase()`. `currentUser()` у `config.ts` до завантаження чесно каже
 * «нікого» — рівно те, що SDK казав до відновлення сеансу.
 */
type Sdk = typeof import("./sdkBundle");
type SdkFunction = {
	[K in keyof Sdk]: Sdk[K] extends (...args: never[]) => unknown ? K : never;
}[keyof Sdk];

let loaded: Sdk | null = null;
let loading: Promise<Sdk> | null = null;

/** Завантажити SDK. Повторні виклики ділять одне завантаження; невдача не запам'ятовується. */
export function loadFirebase(): Promise<Sdk> {
	loading ??= import("./sdkBundle").then(
		(sdk) => (loaded = sdk),
		(error: unknown) => {
			loading = null;
			throw error;
		},
	);
	return loading;
}

export function isFirebaseLoaded(): boolean {
	return loaded !== null;
}

/** Завантажений SDK. Кидає, якщо його ще немає: тихе `undefined` сховало б пропущене очікування. */
export function firebaseSdk(): Sdk {
	if (!loaded) throw new Error("Firebase SDK ще не завантажено");
	return loaded;
}

/**
 * Підписатися, щойно SDK є. Відписка діє й тоді, коли підписка ще не почалася.
 *
 * Немає мережі — чекаємо на неї й пробуємо знову: інакше людина, яка відкрила
 * застосунок офлайн, лишалася б без свого сеансу до перезавантаження.
 */
export function whenFirebaseLoaded(subscribe: () => () => void): () => void {
	if (loaded) return subscribe();

	let cancelled = false;
	let unsubscribe: (() => void) | null = null;
	const attempt = () => {
		if (cancelled) return;
		loadFirebase().then(
			() => {
				if (!cancelled) unsubscribe = subscribe();
			},
			(error: unknown) => {
				logService.error("debug", "Firebase SDK failed to load:", error);
				if (!cancelled)
					window.addEventListener("online", attempt, { once: true });
			},
		);
	};
	attempt();

	return () => {
		cancelled = true;
		window.removeEventListener("online", attempt);
		unsubscribe?.();
	};
}

/** Функція SDK під тим самим іменем і типом (з перевантаженнями включно). */
function forward<K extends SdkFunction>(name: K): Sdk[K] {
	const call = (...args: unknown[]) =>
		(firebaseSdk()[name] as (...args: unknown[]) => unknown)(...args);
	return call as unknown as Sdk[K];
}

export const onAuthStateChanged = forward("onAuthStateChanged");
export const signInAnonymously = forward("signInAnonymously");
export const signOut = forward("signOut");

export const collection = forward("collection");
export const deleteField = forward("deleteField");
export const doc = forward("doc");
export const documentId = forward("documentId");
export const getCountFromServer = forward("getCountFromServer");
export const getDoc = forward("getDoc");
export const getDocs = forward("getDocs");
export const limit = forward("limit");
export const onSnapshot = forward("onSnapshot");
export const orderBy = forward("orderBy");
export const query = forward("query");
export const serverTimestamp = forward("serverTimestamp");
export const setDoc = forward("setDoc");
export const updateDoc = forward("updateDoc");
export const startAfter = forward("startAfter");
export const where = forward("where");
export const writeBatch = forward("writeBatch");

export const limitToLast = forward("limitToLast");
export const onChildAdded = forward("onChildAdded");
export const onDisconnect = forward("onDisconnect");
export const onValue = forward("onValue");
export const orderByChild = forward("orderByChild");
export const ref = forward("ref");
export const remove = forward("remove");
export const rtdbQuery = forward("rtdbQuery");
export const rtdbServerTimestamp = forward("rtdbServerTimestamp");
export const set = forward("set");
export const startAt = forward("startAt");
