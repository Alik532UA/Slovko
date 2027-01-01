import { isZakonCovered } from "../config/font";
import { themeColorScheme, themeForSystem } from "../config/themeFirstFrame";
import type { AppSettings } from "../data/schemas";
import type { AppTheme } from "../types";
import { localStorageProvider } from "./storage/storageProvider";

export function updateStorageDiagnostics(settings: AppSettings): void {
	window.__storageDiagnostics = {
		cacheVersion: localStorageProvider.getItem("app_cache_version") ?? "none",
		settings: {
			mode: settings.mode,
			theme: settings.theme,
			hasCompletedOnboarding: settings.hasCompletedOnboarding,
		},
	};
}

export function applyLayoutSettings(settings: AppSettings): void {
	const root = document.documentElement;
	root.setAttribute("data-theme", settings.theme);
	root.setAttribute("data-bg-type", settings.bgType);
	root.setAttribute("data-bg-blur", settings.bgBlur);
	root.lang = settings.interfaceLanguage;
	const zakon =
		settings.font !== "previous" &&
		isZakonCovered([settings.sourceLanguage, settings.targetLanguage]);
	if (zakon) root.removeAttribute("data-font");
	else root.setAttribute("data-font", "previous");

	const meta = document.querySelector('meta[name="color-scheme"]');
	if (meta) meta.setAttribute("content", themeColorScheme(settings.theme));
}

export function listenToSystemTheme(
	mediaQuery: MediaQueryList,
	getTheme: () => AppTheme,
	setTheme: (theme: AppTheme) => void,
): () => void {
	const handleChange = (event: MediaQueryListEvent) => {
		const current = getTheme();
		if (current === "dark-gray" || current === "light-gray") {
			setTheme(themeForSystem(event.matches));
		}
	};
	mediaQuery.addEventListener("change", handleChange);
	return () => mediaQuery.removeEventListener("change", handleChange);
}
