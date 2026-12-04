import { STORAGE_PREFIX } from "../storagePrefix";

export interface StorageProvider {
	getItem(key: string): string | null;
	setItem(key: string, value: string): boolean;
	removeItem(key: string): void;
	getJson<T>(key: string): T | null;
	setJson(key: string, value: unknown): boolean;
	clear(): void;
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

export const localStorageProvider = new LocalStorageProvider();
export const sessionStorageProvider = new SessionStorageProvider();
