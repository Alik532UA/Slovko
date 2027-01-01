import type { AppTheme } from "../types";
import { ZAKON_LANGUAGES } from "./font";

export const THEME_SCHEME = {
	"dark-gray": "dark",
	"light-gray": "only light",
	orange: "dark",
	green: "only light",
} as const satisfies Record<AppTheme, "dark" | "only light">;

const SYSTEM_THEMES = {
	dark: "dark-gray",
	other: "light-gray",
} as const satisfies Record<"dark" | "other", AppTheme>;

const LEGACY_THEMES = { purple: "orange" } as const satisfies Record<
	string,
	AppTheme
>;

export function themeForSystem(isDark: boolean): AppTheme {
	return isDark ? SYSTEM_THEMES.dark : SYSTEM_THEMES.other;
}

export function themeColorScheme(theme: AppTheme): "dark" | "only light" {
	return THEME_SCHEME[theme];
}

export function themeFirstFrame(storagePrefix: string): string {
	return JSON.stringify({
		key: `${storagePrefix}settings`,
		scheme: THEME_SCHEME,
		system: SYSTEM_THEMES,
		aliases: LEGACY_THEMES,
		zakonLangs: ZAKON_LANGUAGES,
	});
}
