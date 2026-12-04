const PROJECT_PREFIX = "slovko_";
export type StorageEnvironment = "dev" | "prod";

export const STORAGE_ENV: StorageEnvironment =
	import.meta.env.VITE_ENV === "dev" ||
	(import.meta.env.VITE_ENV !== "prod" && import.meta.env.DEV)
		? "dev"
		: "prod";

export function getStoragePrefix(env: StorageEnvironment): string {
	return env === "prod"
		? PROJECT_PREFIX
		: `${PROJECT_PREFIX.slice(0, -1)}-${env}_`;
}

export const STORAGE_PREFIX = getStoragePrefix(STORAGE_ENV);
