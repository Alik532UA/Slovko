/**
 * Zakon має всі літери лише для цих мов. Для решти в словах траплялися б
 * літери з іншого шрифту посеред слова, тож там лишається попередній.
 */
export const ZAKON_LANGUAGES: readonly string[] = ["uk", "en", "pl"];

export function isZakonCovered(languages: readonly string[]): boolean {
	return languages.every((language) => ZAKON_LANGUAGES.includes(language));
}
