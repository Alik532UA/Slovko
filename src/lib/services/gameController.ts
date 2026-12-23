import type { gameState as GameStateType } from "../controllers/GameState.svelte";
import { settingsStore } from "../controllers/SettingsStore.svelte";
import { playlistStore } from "../controllers/PlaylistStore.svelte";
import { logService } from "./logService.svelte";
import {
	gameDataService,
	type GameDataService,
	type GameData,
} from "./gameDataService";
import { gameAudioHandler, type GameAudioHandler } from "./gameAudioHandler";
import {
	gameFeedbackHandler,
	type GameFeedbackHandler,
} from "./gameFeedbackHandler";
import { createCardsFromWordKeys } from "./gameCardFactory";
import type { ActiveCard, CardStatus, WordPair, Language } from "../types";

/**
 * GameController — сервіс для координації ігрової логіки.
 * Відокремлює "як грати" від "що зберігати".
 * Використовує Dependency Injection для полегшення тестування.
 */
export class GameController {
	private lastInteractionTime = 0;
	private isRefilling = false;
	private tutorialActive = false;
	/** Єдиний таймер циклу навчання: новий запуск знімає попередній. */
	private learningTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(
		private gameState: typeof GameStateType,
		private dataService: GameDataService,
		private audioHandler: GameAudioHandler,
		private feedbackHandler: GameFeedbackHandler,
	) {}

	/**
	 * Ініціалізація нової гри
	 * @param preloadedData - Опціонально: попередньо завантажені дані (наприклад, з SSR/load function)
	 */
	async initGame(preloadedData?: GameData): Promise<void> {
		// Використовуємо налаштування з даних, якщо вони є, інакше зі стору
		const activeSettings = preloadedData?.settings || settingsStore.value;
		const currentMode = activeSettings.mode;
		const currentPlaylists = activeSettings.currentPlaylists;

		logService.log("game", "initGame starting", {
			mode: currentMode,
			playlists: currentPlaylists,
		});

		this.gameState.setLoading(true);
		this.gameState.setError(null);
		this.gameState.setProcessing(false);
		this.gameState.resetStats();
		this.lastInteractionTime = Date.now();

		try {
			let data = preloadedData;

			if (!data) {
				const playlistsData = playlistStore.getSnapshot();
				data = await this.dataService.loadGameData(
					settingsStore.value,
					playlistsData,
				);
			}

			this.gameState.setData(data);

			const sourceLanguage = activeSettings.sourceLanguage as Language;
			const targetLanguage = activeSettings.targetLanguage as Language;
			const interfaceLanguage = settingsStore.value.interfaceLanguage;

			const initialWords = this.gameState.getAvailableWords(
				this.gameState.getPairsLimit(),
			);

			logService.log("game", "Initial words selected:", initialWords);

			const { source, target } = createCardsFromWordKeys(
				initialWords,
				sourceLanguage,
				targetLanguage,
				interfaceLanguage,
				data.sourceTranslations,
				data.targetTranslations,
				data.sourceTranscriptions,
				data.targetTranscriptions,
				data.wordLevels,
			);

			this.gameState.setCards(source, target);
			initialWords.forEach((w) => this.gameState.markWordAsUsed(w));
		} catch (error) {
			const err = error as { message?: string };
			logService.error("debug", "Failed to initialize game:", error);
			this.gameState.setError(err?.message || "Failed to load game data");
		} finally {
			this.gameState.setLoading(false);
		}
	}

	/**
	 * Обробка вибору картки
	 */
	selectCard(card: ActiveCard): void {
		this.updateTimers();
		this.tutorialActive = false; // Будь-яка взаємодія вимикає навчання

		// Захист тільки від невидимих карток
		if (!card.isVisible) return;

		const selectedCard = this.gameState.selectedCard;

		// Якщо натиснули на вже вибрану картку — знімаємо виділення
		if (selectedCard?.id === card.id) {
			this.gameState.updateCardStatus(card.id, "idle");
			this.gameState.setSelectedCard(null);
			return;
		}

		// Якщо вибрана картка з ТІЄЇ Ж КОЛОНКИ (мови) — "перемикаємо" вибір
		if (selectedCard && selectedCard.language === card.language) {
			this.gameState.clearColumnSelection(card.language);
			this.gameState.updateCardStatus(card.id, "selected");
			this.gameState.setSelectedCard(card);
			return;
		}

		// Якщо вже є вибір з ІНШОЇ колонки — перевіряємо матч
		if (selectedCard && selectedCard.language !== card.language) {
			this.gameState.updateCardStatus(card.id, "selected");
			const isMatch = selectedCard.wordKey === card.wordKey;

			if (isMatch) {
				this.handleMatch(selectedCard, card);
			} else {
				this.handleMiss(selectedCard, card);
			}
			return;
		}

		// Якщо вибору ще немає — просто виділяємо картку, попередньо очистивши колонку
		this.gameState.clearColumnSelection(card.language);
		this.gameState.updateCardStatus(card.id, "selected");
		this.gameState.setSelectedCard(card);
	}

	private handleMatch(card1: ActiveCard, card2: ActiveCard) {
		// Вже setProcessing(true) в selectCard
		this.gameState.updateCardStatus(card1.id, "correct");
		this.gameState.updateCardStatus(card2.id, "correct");

		this.audioHandler.playMatch(card1, card2);
		this.gameState.recordMatch();

		const levelId = card1.level || card2.level || this.getCurrentContextId();
		const isMistakesPlaylist =
			settingsStore.value.currentPlaylists.includes("mistakes");
		this.feedbackHandler.handleCorrect(
			card1.wordKey,
			levelId,
			isMistakesPlaylist,
		);

		this.gameState.setSelectedCard(null);

		setTimeout(() => {
			this.gameState.setProcessing(false);
			this.checkAndRefill();
		}, 500);
	}

	private handleMiss(card1: ActiveCard, card2: ActiveCard) {
		this.gameState.setProcessing(true);
		this.gameState.updateCardStatus(card1.id, "wrong");
		this.gameState.updateCardStatus(card2.id, "wrong");

		this.gameState.recordMiss();

		const pair1 = this.constructWordPair(card1.wordKey);
		const pair2 = this.constructWordPair(card2.wordKey);
		const levelId = card1.level || card2.level || this.getCurrentContextId();
		this.feedbackHandler.handleWrong(pair1, pair2, levelId);

		this.gameState.setSelectedCard(null);

		setTimeout(() => {
			this.gameState.resetWrongCards(card1.id, card2.id);
			this.gameState.setProcessing(false);
		}, 500);
	}

	private checkAndRefill() {
		if (this.isRefilling) return;

		const visibleCount = this.gameState.getVisiblePairCount();
		const limit = this.gameState.getPairsLimit();

		if (visibleCount <= 2) {
			this.isRefilling = true;
			try {
				// REFILL_THRESHOLD
				const newWords = this.gameState.getAvailableWords(limit - visibleCount);
				if (newWords.length === 0) return;

				const sourceLanguage = settingsStore.value.sourceLanguage as Language;
				const targetLanguage = settingsStore.value.targetLanguage as Language;
				const interfaceLanguage = settingsStore.value.interfaceLanguage;
				const { source, target } = createCardsFromWordKeys(
					newWords,
					sourceLanguage,
					targetLanguage,
					interfaceLanguage,
					this.gameState.getTranslations("source"),
					this.gameState.getTranslations("target"),
					this.gameState.getTranscriptions("source"),
					this.gameState.getTranscriptions("target"),
					this.gameState.getData()?.wordLevels || {},
					this.gameState.totalCardsCount,
				);

				this.gameState.refillCards(source, target);
				newWords.forEach((w) => this.gameState.markWordAsUsed(w));
			} finally {
				this.isRefilling = false;
			}
		}
	}

	private getCurrentContextId(): string {
		const {
			mode,
			currentLevel,
			currentTopic,
			currentTenses,
			currentPlaylists,
		} = settingsStore.value;
		if (mode === "topics") return currentTopic.join(",");
		if (mode === "tenses") return currentTenses.join(",");
		if (mode === "playlists") return currentPlaylists.join(",") || "mixed";
		return currentLevel.join(","); // levels or phrases
	}

	private updateTimers() {
		const now = Date.now();
		if (this.lastInteractionTime > 0) {
			const diff = now - this.lastInteractionTime;
			if (diff > 5000 && this.gameState.hasHistory) {
				this.gameState.addIgnoredTime(diff - 5000);
			}
		}
		this.lastInteractionTime = now;
	}

	private constructWordPair(wordKey: string): WordPair {
		return this.gameState.constructWordPair(wordKey, settingsStore.value);
	}

	useHint(isSlow = false): boolean {
		const pair = this.gameState.findAvailableMatch();
		if (!pair) return false;

		const { src, tgt } = pair;
		const status: CardStatus = isSlow ? "hint-slow" : "hint";

		this.gameState.updateCardStatus(src.id, status);
		this.gameState.updateCardStatus(tgt.id, status);

		setTimeout(
			() => {
				this.gameState.clearHint(src.id, tgt.id, status);
			},
			isSlow ? 5000 : 2000,
		);

		return true;
	}

	toggleLearningMode(): void {
		const newState = !this.gameState.isLearningMode;
		this.stopLearningMode();
		if (newState) {
			this.gameState.setLearningMode(true);
			this.runLearningLoop();
		}
	}

	/** Вимкнути навчання й зняти його таймер — також коли поле гри зникає. */
	stopLearningMode(): void {
		clearTimeout(this.learningTimer);
		this.gameState.setLearningMode(false);
	}

	private runLearningLoop() {
		const isBusy = this.gameState.isProcessing;
		const delay = isBusy ? 500 : this.useHint(true) ? 5500 : 1000;
		this.learningTimer = setTimeout(() => this.runLearningLoop(), delay);
	}

	startTutorialMode(): void {
		this.tutorialActive = true;
		// Перша підказка через 2 секунди
		setTimeout(() => this.tutorialTick(), 2000);
	}

	private tutorialTick(): void {
		if (!this.tutorialActive) return;

		// Якщо користувач вже щось вибрав або вже є правильні відповіді — зупиняємось
		if (
			this.gameState.selectedCard ||
			this.gameState.totalAttempts > 0 ||
			this.gameState.isLearningMode
		) {
			this.tutorialActive = false;
			return;
		}

		this.useHint();

		// Наступна підказка через 5 секунд
		setTimeout(() => this.tutorialTick(), 5000);
	}
}

import { gameState } from "../controllers/GameState.svelte";

export const gameController = new GameController(
	gameState,
	gameDataService,
	gameAudioHandler,
	gameFeedbackHandler,
);
