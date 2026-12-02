/**
 * Що варто повторювати, а що ні (ERROR-HANDLING-v8 § 3.1).
 *
 * Окремий чистий модуль, а не рядок усередині `SyncService.svelte.ts`: там
 * поруч лежить SDK, і перевірка цього рішення вимагала б бойових ключів, щоб
 * узагалі зібратися. Тут — жодного імпорту, тож правило перевіряється
 * звичайним юніт-тестом.
 */

/**
 * Коди Firestore, на яких повтор безглуздий.
 *
 * Повторювати варто мережеві збої й тимчасову недоступність. Відмова правил
 * доступу, відсутній сеанс і неприйнятні дані — це відповідь «ні», яка не
 * стане «так» від очікування: три спроби з наростаючою паузою лише
 * відкладають той самий `status = "error"` на сім секунд, тримаючи весь цей
 * час індикатор синхронізації в стані, який ні на що не перетвориться.
 *
 * Найважливіший тут `permission-denied`. `SyncService` уже вмів його
 * відрізняти — рівнем логування, — але однаково ставив у чергу на повтор. А
 * приходить він саме тоді, коли в правилах бракує шляху, тобто рівно тоді,
 * коли повтор шкодить найбільше: ховає прогалину за трьома тихими спробами.
 */
export type SyncFailureKind =
	| "offline"
	| "transient"
	| "rules"
	| "auth"
	| "data";

const OFFLINE_CODES = new Set([
	"unavailable",
	"aborted",
	"auth/network-request-failed",
]);

export const NON_RETRYABLE_CODES = new Set([
	"permission-denied",
	"PERMISSION_DENIED",
	"unauthenticated",
	"invalid-argument",
	"failed-precondition",
	"not-found",
]);

function readErrorCode(error: unknown): string | null {
	const code = (error as { code?: unknown } | null | undefined)?.code;
	return typeof code === "string" ? code : null;
}

/**
 * Класифікує збій синхронізації: розрізняє мережевий офлайн, тимчасовий збій,
 * помилку правил безпеки, розірваний сеанс і некоректні дані.
 */
export function classifySyncFailure(
	error: unknown,
	isOnline = true,
): { kind: SyncFailureKind; retryable: boolean } {
	const code = readErrorCode(error);
	if (code === "permission-denied" || code === "PERMISSION_DENIED") {
		return { kind: "rules", retryable: false };
	}
	if (code === "unauthenticated") {
		return { kind: "auth", retryable: false };
	}
	if (code && NON_RETRYABLE_CODES.has(code)) {
		return { kind: "data", retryable: false };
	}
	if (!isOnline || (code !== null && OFFLINE_CODES.has(code))) {
		return { kind: "offline", retryable: true };
	}
	return { kind: "transient", retryable: true };
}

/**
 * Невідоме вважається таким, що можна повторити.
 *
 * Помилка без `code` — це майже завжди збій транспорту, і саме заради нього
 * повтор існує. Протилежне типове значення означало б, що перша ж незнайома
 * форма помилки тихо вимикає синхронізацію.
 */
export function isRetryable(error: unknown): boolean {
	return classifySyncFailure(error, true).retryable;
}

/** Експоненційна затримка повтору з обмеженням зверху (безпечна до некоректних значень). */
export function computeRetryDelay(
	attempt: number,
	baseDelay = 1000,
	maxDelay = 10000,
): number {
	const safeAttempt =
		Number.isFinite(attempt) && attempt > 0 ? Math.floor(attempt) : 0;
	return Math.min(baseDelay * Math.pow(2, safeAttempt), maxDelay);
}
