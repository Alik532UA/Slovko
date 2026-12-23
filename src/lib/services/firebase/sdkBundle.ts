/**
 * Усе, що застосунок бере з Firebase SDK, — ЄДИНИЙ модуль, який тягне його важкий код.
 *
 * Імпортується лише динамічно, з `sdk.ts`: статичний імпорт звідси повернув би
 * ~200 КБ gzip у критичний шлях. Перелік поіменний, а не `export *`: так
 * збирач викидає решту SDK.
 *
 * Realtime Database має однойменні з Firestore `query` і `serverTimestamp`, тож
 * її пара названа з префіксом.
 */
export { getApps, initializeApp } from "firebase/app";
export {
	getAuth,
	GoogleAuthProvider,
	onAuthStateChanged,
	signInAnonymously,
	signOut,
} from "firebase/auth";
export {
	collection,
	deleteField,
	doc,
	documentId,
	getCountFromServer,
	getDoc,
	getDocs,
	getFirestore,
	limit,
	onSnapshot,
	orderBy,
	query,
	serverTimestamp,
	setDoc,
	startAfter,
	updateDoc,
	where,
	writeBatch,
} from "firebase/firestore";
export {
	getDatabase,
	limitToLast,
	onChildAdded,
	onDisconnect,
	onValue,
	orderByChild,
	query as rtdbQuery,
	ref,
	remove,
	serverTimestamp as rtdbServerTimestamp,
	set,
	startAt,
} from "firebase/database";
