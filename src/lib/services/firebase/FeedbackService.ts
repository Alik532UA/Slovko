import type { FirestoreError } from "firebase/firestore";
import { loadFirebase, serverTimestamp, collection, doc, setDoc } from "./sdk";
import { getDb, currentUser } from "./config";
/*
 * Ліниві акцесори до Firebase.
 *
 * SDK піднімається при ПЕРШОМУ зверненні, а не на імпорті цього модуля: інакше
 * будь-який тест, що транзитивно тягне файл, вимагав би бойових ключів, щоб
 * узагалі зібратися (CLOUD-DATABASE-v8 § 10.1).
 */
const db = () => getDb();

import { AuthService } from "./AuthService";
import { versionStore } from "../../controllers/VersionStore.svelte";
import { settingsStore } from "../../controllers/SettingsStore.svelte";
import { logService } from "../../services/logService.svelte";
import {
	NetworkError,
	PermissionError,
	SubmitError,
} from "#lib/errors/index.ts";

export type FeedbackCategory = "bug" | "improvement" | "contact";

export interface FeedbackData {
	category: FeedbackCategory;
	title: string;
	message: string;
}

export interface WordReportData {
	wordKey: string;
	errorType: string;
	comment?: string;
	sourceTranslation: string;
	targetTranslation: string;
}

/** Відгук пише й гість без сеансу, тож SDK тут міг ще не приїхати. */
async function requireFirebase() {
	try {
		await loadFirebase();
	} catch (error) {
		throw new NetworkError(undefined, error);
	}
}

/**
 * Забезпечує наявність авторизації та повертає дані користувача
 */
async function ensureAuth() {
	let user = currentUser();
	if (!user) {
		try {
			await AuthService.loginAnonymously();
			await new Promise((resolve) => setTimeout(resolve, 600));
			user = currentUser();
		} catch {
			logService.warn(
				"debug",
				"[FeedbackService] Could not establish anonymous session",
			);
		}
	}
	return user;
}

export const FeedbackService = {
	async submitFeedback(data: FeedbackData) {
		await requireFirebase();
		try {
			const user = await ensureAuth();
			const isAnonymous = !user || user.isAnonymous;
			const prefix = import.meta.env.DEV ? "dev_" : "";
			const rootCollection = `${prefix}${isAnonymous ? "feedback_anonymous" : "feedback"}`;

			// Використовуємо надійний референс колекції
			const messagesRef = collection(
				db(),
				rootCollection,
				data.category,
				"messages",
			);

			const payload = {
				title: data.title || null,
				message: data.message,
				status: "new",
				isGuestReport: isAnonymous,
				context: {
					url: window.location.href,
					appVersion: versionStore.currentVersion || "unknown",
					userAgent: navigator.userAgent,
					language: {
						interface: settingsStore.value.interfaceLanguage,
						source: settingsStore.value.sourceLanguage,
						target: settingsStore.value.targetLanguage,
					},
					currentLevel: settingsStore.value.currentLevel,
					currentTopic: settingsStore.value.currentTopic,
				},
				user: {
					uid: user?.uid || "guest",
					isAnonymous: isAnonymous,
					email: user?.email || null,
				},
				timestamp: serverTimestamp(),
			};

			const timestampId = new Date()
				.toISOString()
				.replace("T", "-")
				.slice(0, 19)
				.replace(/:/g, "-");

			// Додаємо рандомний суфікс для запобігання колізіям при швидкій відправці
			const uniqueId = `${timestampId}-${Math.random().toString(36).substring(2, 7)}`;
			const docRef = doc(messagesRef, uniqueId);
			await setDoc(docRef, payload);

			logService.log(
				"sync",
				`Feedback saved to ${rootCollection} with ID:`,
				uniqueId,
			);
			return true;
		} catch (error: unknown) {
			const err = error as FirestoreError;
			logService.error("sync", "Error submitting feedback:", err);
			/*
			 * `permission-denied` тут означає прогалину у ФАЙЛІ ПРАВИЛ так само
			 * часто, як і відсутній сеанс: 2026-08-18 правил для `feedback` не
			 * існувало взагалі, і відмова показувалася користувачеві як
			 * проблема з його входом. Клас розрізняє ці два випадки для
			 * журналу, лишаючи на екрані те саме прохання увійти.
			 */
			if (err.code === "permission-denied")
				throw new PermissionError(undefined, err);
			if (err.code === "unavailable") throw new NetworkError(undefined, err);
			throw new SubmitError(undefined, err);
		}
	},

	async reportWordError(data: WordReportData) {
		await requireFirebase();
		try {
			const user = await ensureAuth();
			const isAnonymous = !user || user.isAnonymous;
			const prefix = import.meta.env.DEV ? "dev_" : "";
			const rootCollection = `${prefix}${isAnonymous ? "feedback_anonymous" : "feedback"}`;

			const messagesRef = collection(
				db(),
				rootCollection,
				"word_error",
				"messages",
			);

			const payload = {
				...data,
				status: "new",
				isGuestReport: isAnonymous,
				context: {
					url: window.location.href,
					appVersion: versionStore.currentVersion || "unknown",
					language: {
						interface: settingsStore.value.interfaceLanguage,
						source: settingsStore.value.sourceLanguage,
						target: settingsStore.value.targetLanguage,
					},
					mode: settingsStore.value.mode,
					currentLevel: settingsStore.value.currentLevel,
					currentTopic: settingsStore.value.currentTopic,
				},
				user: {
					uid: user?.uid || "guest",
					isAnonymous: isAnonymous,
					email: user?.email || null,
				},
				timestamp: serverTimestamp(),
			};

			const timestampId = new Date()
				.toISOString()
				.replace("T", "-")
				.slice(0, 19)
				.replace(/:/g, "-");

			const uniqueId = `${timestampId}-${Math.random().toString(36).substring(2, 7)}`;
			const docRef = doc(messagesRef, uniqueId);
			await setDoc(docRef, payload);

			logService.log(
				"sync",
				`Word error saved to ${rootCollection} with ID:`,
				uniqueId,
			);
			return true;
		} catch (error: unknown) {
			const err = error as FirestoreError;
			logService.error("sync", "Error reporting word error:", err);
			if (err.code === "permission-denied")
				throw new PermissionError(undefined, err);
			if (err.code === "unavailable") throw new NetworkError(undefined, err);
			throw new SubmitError(undefined, err);
		}
	},
};
