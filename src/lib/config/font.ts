/**
 * Zakon має всі літери лише для цих мов. Для решти в словах траплялися б
 * літери з іншого шрифту посеред слова, тож там вибору немає.
 */
export const ZAKON_LANGUAGES: readonly string[] = ["uk", "en", "pl"];

export function isZakonCovered(languages: readonly string[]): boolean {
	return languages.every((language) => ZAKON_LANGUAGES.includes(language));
}

/** Назва системного шрифту пристрою: перелік у CSS бере саме його. */
export function systemFontName(): string {
	const agent = typeof navigator === "undefined" ? "" : navigator.userAgent;
	if (/Android/.test(agent)) return "Roboto";
	if (/Mac|iPhone|iPad/.test(agent)) return "San Francisco";
	if (/Windows/.test(agent)) return "Segoe UI";
	return "Sans Serif";
}

/** Чи є шрифт на пристрої: з ним ширина рядка інша, ніж із запасним. */
function isInstalled(family: string): boolean {
	const context =
		typeof document === "undefined"
			? null
			: document.createElement("canvas").getContext("2d");
	if (!context) return false;
	const width = (font: string): number => {
		context.font = font;
		return context.measureText("mmmmmmmmlliWЖщ0123").width;
	};
	return ["monospace", "serif"].some(
		(base) => width(`72px "${family}", ${base}`) !== width(`72px ${base}`),
	);
}

/** Назва типового шрифту. Inter не вкладений: без нього видно системний. */
export function defaultFontName(): string {
	return isInstalled("Inter") ? "Inter" : systemFontName();
}
