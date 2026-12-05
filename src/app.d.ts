// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
	interface Window {
		__storageDiagnostics?: {
			cacheVersion: string;
			settings: {
				mode: string;
				theme: string;
				hasCompletedOnboarding: boolean;
			} | null;
		};
	}
	const __APP_VERSION__: string;
	const __BUILD_TIME__: string;
}

export {};
