import { STORAGE_PREFIX } from "../storagePrefix";

export interface StorageProvider {
	getItem(key: string): string | null;
	setItem(key: string, value: string): boolean;
	removeItem(key: string): void;
	getJson<T>(key: string): T | null;
	setJson(key: string, value: unknown): boolean;
	clear(): void;
}

export type LegacyReadResult =
	{ ok: true; value: string | null } | { ok: false; error: unknown };

export type LegacyCopyResult =
	| { status: "copied"; count: number }
	| { status: "already-migrated" | "unavailable"; count: 0 }
	| { status: "failed"; count: number; error: unknown };

/** Read an explicitly named unprefixed key; migration callers must never delete it. */
export function readLegacyLocalStorageItem(key: string): LegacyReadResult {
	if (typeof window === "undefined") return { ok: true, value: null };
	try {
		return { ok: true, value: window.localStorage.getItem(key) };
	} catch (error) {
		return { ok: false, error };
	}
}

/** Copy only explicitly named legacy keys; retain every source on the shared origin. */
export function copyLegacyLocalStorageKeys(
	markerKey: string,
	mappings: Readonly<Record<string, string>>,
): LegacyCopyResult {
	if (typeof window === "undefined") return { status: "unavailable", count: 0 };
	let count = 0;
	try {
		const store = window.localStorage;
		const marker = STORAGE_PREFIX + markerKey;
		if (store.getItem(marker) !== null) {
			return { status: "already-migrated", count: 0 };
		}

		for (const [legacyKey, key] of Object.entries(mappings)) {
			const value = store.getItem(legacyKey);
			const prefixedKey = STORAGE_PREFIX + key;
			if (value !== null && store.getItem(prefixedKey) === null) {
				store.setItem(prefixedKey, value);
				count++;
			}
		}

		store.setItem(marker, "true");
		return { status: "copied", count };
	} catch (error) {
		return { status: "failed", count, error };
	}
}

class BrowserStorageProvider implements StorageProvider {
	constructor(
		private readonly area: "localStorage" | "sessionStorage",
		private readonly prefix: string = STORAGE_PREFIX,
	) {}

	getItem(key: string): string | null {
		if (typeof window === "undefined") return null;
		try {
			return window[this.area].getItem(this.prefix + key);
		} catch {
			return null;
		}
	}

	setItem(key: string, value: string): boolean {
		if (typeof window === "undefined") return false;
		try {
			window[this.area].setItem(this.prefix + key, value);
			return true;
		} catch {
			return false;
		}
	}

	removeItem(key: string): void {
		if (typeof window === "undefined") return;
		try {
			window[this.area].removeItem(this.prefix + key);
		} catch {
			// Storage may be blocked.
		}
	}

	getJson<T>(key: string): T | null {
		const raw = this.getItem(key);
		if (raw === null) return null;
		try {
			return JSON.parse(raw) as T;
		} catch {
			return null;
		}
	}

	setJson(key: string, value: unknown): boolean {
		try {
			const raw = JSON.stringify(value);
			return typeof raw === "string" && this.setItem(key, raw);
		} catch {
			return false;
		}
	}

	clear(): void {
		if (typeof window === "undefined") return;
		try {
			const store = window[this.area];
			const keys: string[] = [];
			for (let i = 0; i < store.length; i++) {
				const key = store.key(i);
				if (key?.startsWith(this.prefix)) keys.push(key);
			}
			for (const key of keys) store.removeItem(key);
		} catch {
			// Storage may be blocked.
		}
	}
}

export class LocalStorageProvider extends BrowserStorageProvider {
	constructor(prefix = STORAGE_PREFIX) {
		super("localStorage", prefix);
	}
}

export class SessionStorageProvider extends BrowserStorageProvider {
	constructor(prefix = STORAGE_PREFIX) {
		super("sessionStorage", prefix);
	}
}

/**
 * Запис, який змінила інша вкладка. `null` — подія не про цей ключ або значення
 * не розібралося: тоді лишаємо те, що вже в пам'яті.
 */
export function readStorageEvent(
	event: Pick<StorageEvent, "key" | "newValue">,
	key: string,
): object | null {
	if (event.key !== STORAGE_PREFIX + key || !event.newValue) return null;
	try {
		const value: unknown = JSON.parse(event.newValue);
		return value && typeof value === "object" ? value : null;
	} catch {
		return null;
	}
}

export const localStorageProvider = new LocalStorageProvider();
export const sessionStorageProvider = new SessionStorageProvider();
