import { z } from "zod";
import { settingsStore } from "../controllers/SettingsStore.svelte";
import { playlistStore } from "../controllers/PlaylistStore.svelte";
import { gameDataService, type GameData } from "./gameDataService";
import { logService } from "./logService.svelte";
import { UrlParamsSchema, type AppSettings } from "../data/schemas";

export interface GameSessionResult {
	gameData: GameData | null;
	gameSettings: AppSettings;
	error: string | null;
}

/**
 * GameOrchestrator - Domain Service для підготовки ігрової сесії.
 * Відповідає за валідацію вхідних параметрів та збір необхідних даних.
 */
class GameOrchestratorClass {
	/**
	 * Готує всі дані для ігрової сесії на основі URL та поточного стану сторів.
	 */
	async prepareGameSession(url: URL): Promise<GameSessionResult> {
		const currentSettings = settingsStore.value;
		const requestSettings: AppSettings = { ...currentSettings };

		// 1. Отримуємо та валідуємо параметри з URL
		const params = {
			mode: url.searchParams.get("mode") || undefined,
			level: url.searchParams.get("level") || undefined,
			topic: url.searchParams.get("topic") || undefined,
			tense: url.searchParams.get("tense") || undefined,
			forms: url.searchParams.get("forms") || undefined,
			qty: url.searchParams.get("qty") || undefined,
			playlist: url.searchParams.get("playlist") || undefined,
			source: url.searchParams.get("source") || undefined,
			target: url.searchParams.get("target") || undefined,
			interaction: url.searchParams.get("interaction") || undefined,
		};

		const result = UrlParamsSchema.safeParse(params);

		if (result.success) {
			const validated = result.data;
			this.applyUrlParamsToSettings(validated, requestSettings);
		} else {
			logService.warn(
				"settings",
				"Invalid URL parameters, ignoring:",
				result.error.format(),
			);
		}

		// КРИТИЧНИЙ ЗАХИСТ: Якщо онбординг не завершено, ми ігноруємо URL і форсуємо A1
		if (!currentSettings.hasCompletedOnboarding) {
			requestSettings.mode = "levels";
			requestSettings.currentLevel = ["A1"];
			requestSettings.currentPlaylists = [];
		}

		// 2. Збираємо snapshot плейлістів зі стору
		const playlistData = playlistStore.getSnapshot();

		// 3. Завантажуємо дані гри
		try {
			const gameData = await gameDataService.loadGameData(
				requestSettings,
				playlistData,
			);
			return {
				gameData,
				gameSettings: requestSettings,
				error: null,
			};
		} catch (e) {
			return {
				gameData: null,
				gameSettings: requestSettings,
				error: e instanceof Error ? e.message : "Unknown error",
			};
		}
	}

	/**
	 * Прикладає параметри URL до об'єкта налаштувань.
	 */
	private applyUrlParamsToSettings(
		validated: z.infer<typeof UrlParamsSchema>,
		settings: AppSettings,
	) {
		if (validated.mode && validated.mode !== settings.mode) {
			settings.mode = validated.mode;
		}
		if (
			validated.level &&
			JSON.stringify(validated.level) !== JSON.stringify(settings.currentLevel)
		) {
			settings.currentLevel = validated.level as AppSettings["currentLevel"];
		}
		if (
			validated.topic &&
			JSON.stringify(validated.topic) !== JSON.stringify(settings.currentTopic)
		) {
			settings.currentTopic = validated.topic;
		}
		if (
			validated.tense &&
			JSON.stringify(validated.tense) !== JSON.stringify(settings.currentTenses)
		) {
			settings.currentTenses = validated.tense;
		}
		if (
			validated.forms &&
			JSON.stringify(validated.forms) !== JSON.stringify(settings.currentForms)
		) {
			settings.currentForms = validated.forms as AppSettings["currentForms"];
		}
		if (validated.qty && validated.qty !== settings.tenseQuantity) {
			settings.tenseQuantity = validated.qty;
		}
		if (
			validated.playlist &&
			JSON.stringify(validated.playlist) !==
				JSON.stringify(settings.currentPlaylists)
		) {
			settings.currentPlaylists = validated.playlist;
		}
		if (validated.source && validated.source !== settings.sourceLanguage) {
			settings.sourceLanguage = validated.source;
		}
		if (validated.target && validated.target !== settings.targetLanguage) {
			settings.targetLanguage = validated.target;
		}
		if (
			validated.interaction &&
			validated.interaction !== settings.interactionMode
		) {
			settings.interactionMode =
				validated.interaction as AppSettings["interactionMode"];
		}
	}
}

export const gameOrchestrator = new GameOrchestratorClass();
