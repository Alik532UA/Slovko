import type { Playlist } from "./schemas";

/** Межі текстів плейліста: одні й ті самі для схеми, сховища й полів вводу. */
export const PLAYLIST_LIMITS = { name: 50, description: 200, word: 200 };

/** Обрізати до межі, не лишаючи в кінці половини емодзі. */
export function clipText(text: string, max: number): string {
	if (text.length <= max) return text;
	return text.slice(0, max).replace(/[\uD800-\uDBFF]$/, "");
}

const clipIfText = (value: unknown, max: number) =>
	typeof value === "string" ? clipText(value, max) : value;

/** Укоротити задовгі тексти плейліста; решту полів лишити як є. */
export function clipPlaylist<T extends Partial<Playlist>>(playlist: T): T {
	const result: Record<string, unknown> = { ...playlist };
	if ("name" in result)
		result.name = clipIfText(result.name, PLAYLIST_LIMITS.name);
	if ("description" in result)
		result.description = clipIfText(
			result.description,
			PLAYLIST_LIMITS.description,
		);
	if (Array.isArray(result.words)) {
		result.words = result.words.map((word: unknown) => {
			if (!word || typeof word !== "object") return word;
			const clipped: Record<string, unknown> = { ...word };
			for (const key of ["left", "right", "transcription"]) {
				if (key in clipped)
					clipped[key] = clipIfText(clipped[key], PLAYLIST_LIMITS.word);
			}
			return clipped;
		});
	}
	return result as T;
}
