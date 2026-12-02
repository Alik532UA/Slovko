import { browser } from "$app/env";
import { notificationStore } from "#lib/controllers/NotificationStore.svelte.ts";
import { playlistStore } from "#lib/controllers/PlaylistStore.svelte.ts";
import { settingsStore } from "#lib/controllers/SettingsStore.svelte.ts";
import { logService } from "#lib/services/logService.svelte.ts";
import { speakText, stopSpeech } from "#lib/services/speechService.ts";
import { localStorageProvider } from "#lib/services/storage/storageProvider.ts";
import {
	buildSessionQueue,
	getExtraWordId,
	requeueCard,
	shouldStoreAsCustomExtra,
	toFlowCardInstance,
} from "#lib/services/flow/flowQueue.ts";
import {
	FlowSettingsSchema,
	type FlowCardInstance,
	type FlowDirection,
	type FlowDurationMinutes,
	type FlowItem,
	type FlowSettings,
} from "#lib/services/flow/flowPackSchema.ts";
import type { CustomWord, Language } from "#lib/types/index.ts";

const STORAGE_KEY = "flow_settings";

export interface FlowSessionStats {
	reviewed: number;
	known: number;
	repeated: number;
}

function loadFlowSettings(): FlowSettings {
	if (!browser) return FlowSettingsSchema.parse({});
	const stored = localStorageProvider.getJson<unknown>(STORAGE_KEY);
	const parsed = FlowSettingsSchema.safeParse(stored);
	if (parsed.success) return parsed.data;
	if (stored !== null) {
		logService.warn("settings", "Invalid flow settings, using defaults");
	}
	return FlowSettingsSchema.parse({});
}

class FlowSessionStore {
	settings = $state<FlowSettings>(loadFlowSettings());
	items = $state<FlowItem[]>([]);
	queue = $state<FlowCardInstance[]>([]);
	currentIndex = $state(0);
	isRevealed = $state(false);
	isRunning = $state(false);
	isCompleted = $state(false);
	remainingSeconds = $state(this.settings.durationMinutes * 60);
	elapsedSeconds = $state(0);
	stats = $state<FlowSessionStats>({ reviewed: 0, known: 0, repeated: 0 });

	private timerId: ReturnType<typeof setInterval> | null = null;

	currentCard = $derived<FlowCardInstance | null>(
		this.queue[this.currentIndex] ?? null,
	);
	accuracy = $derived(
		this.stats.reviewed > 0
			? Math.round((this.stats.known / this.stats.reviewed) * 100)
			: 100,
	);

	isTimerEnabled = $derived(this.settings.durationMinutes > 0);

	private getLearningLanguage(card: FlowCardInstance): Language {
		const uiLang = settingsStore.value.interfaceLanguage;
		if (
			card.item.sourceLanguage === uiLang &&
			card.item.targetLanguage !== uiLang
		) {
			return card.item.targetLanguage;
		}
		return card.item.sourceLanguage;
	}

	private speakPromptIfNeeded(card: FlowCardInstance | null) {
		if (
			this.settings.autoSpeakAnswer &&
			card &&
			!this.isCompleted &&
			card.promptLanguage === this.getLearningLanguage(card)
		) {
			speakText(card.promptText, card.promptLanguage, { silentOnError: true });
		}
	}

	private persistSettings() {
		if (!browser) return;
		localStorageProvider.setJson(STORAGE_KEY, $state.snapshot(this.settings));
	}

	private updateSettings(patch: Partial<FlowSettings>) {
		this.settings = { ...this.settings, ...patch };
		this.persistSettings();
	}

	private stopTimer() {
		if (this.timerId !== null) {
			clearInterval(this.timerId);
			this.timerId = null;
		}
	}

	private startTimer() {
		if (!browser) return;
		this.stopTimer();
		this.timerId = setInterval(() => {
			if (!this.isRunning || this.isCompleted) return;
			this.elapsedSeconds += 1;
			if (!this.isTimerEnabled) return;

			this.remainingSeconds = Math.max(0, this.remainingSeconds - 1);
			if (this.remainingSeconds === 0) {
				this.isRunning = false;
				this.isCompleted = true;
				this.stopTimer();
				stopSpeech();
			}
		}, 1000);
	}

	startSession(items: FlowItem[]) {
		this.stopTimer();
		stopSpeech();

		this.items = items;
		this.queue = buildSessionQueue(items, this.settings.direction);
		this.currentIndex = 0;
		this.isRevealed = false;
		this.isCompleted = false;
		this.elapsedSeconds = 0;
		this.remainingSeconds = this.settings.durationMinutes * 60;
		this.stats = { reviewed: 0, known: 0, repeated: 0 };

		if (this.queue.length === 0) {
			this.isRunning = false;
			return;
		}

		this.isRunning = true;
		this.startTimer();
		this.speakPromptIfNeeded(this.queue[0] ?? null);
	}

	reveal() {
		const card = this.currentCard;
		if (!card || this.isRevealed || this.isCompleted) return;
		this.isRevealed = true;
		if (
			this.settings.autoSpeakAnswer &&
			card.answerLanguage === this.getLearningLanguage(card)
		) {
			speakText(card.answerText, card.answerLanguage, { silentOnError: true });
		}
	}

	markKnown() {
		if (!this.currentCard || this.isCompleted) return;
		this.stats = {
			...this.stats,
			reviewed: this.stats.reviewed + 1,
			known: this.stats.known + 1,
		};
		this.advanceCard();
	}

	markRepeat() {
		const card = this.currentCard;
		if (!card || this.isCompleted) return;
		this.stats = {
			...this.stats,
			reviewed: this.stats.reviewed + 1,
			repeated: this.stats.repeated + 1,
		};
		this.queue = requeueCard(this.queue, this.currentIndex, card, 3);
		this.advanceCard();
	}

	private advanceCard() {
		stopSpeech();
		this.isRevealed = false;
		const nextIndex = this.currentIndex + 1;
		if (nextIndex < this.queue.length) {
			this.currentIndex = nextIndex;
		} else if (this.items.length > 0) {
			this.queue = buildSessionQueue(this.items, this.settings.direction);
			this.currentIndex = 0;
		}

		this.speakPromptIfNeeded(this.currentCard);
	}

	isItemInExtra(item: FlowItem): boolean {
		const extraId = getExtraWordId(item);
		const words = playlistStore.systemPlaylists.extra.words;
		return words.some((w) => (typeof w === "string" ? w : w.id) === extraId);
	}

	toggleCurrentInExtra(addedToast?: string, removedToast?: string) {
		const card = this.currentCard;
		if (!card) return;
		const { item } = card;
		const extraId = getExtraWordId(item);

		if (this.isItemInExtra(item)) {
			playlistStore.removeWordFromPlaylist("extra", extraId);
			if (removedToast) {
				notificationStore.info(removedToast, 2200);
			}
		} else {
			if (!shouldStoreAsCustomExtra(item)) {
				playlistStore.addWordToPlaylist("extra", item.wordKey);
			} else {
				const customWord: CustomWord = {
					id: extraId,
					left: item.sourceText.slice(0, 200),
					right: item.targetText.slice(0, 200),
				};
				playlistStore.addWordToPlaylist("extra", customWord);
			}
			if (addedToast) {
				notificationStore.success(addedToast, 2500);
			}
		}
	}

	togglePause() {
		if (this.isCompleted || this.queue.length === 0) return;
		if (this.isRunning) {
			this.isRunning = false;
			this.stopTimer();
		} else {
			this.isRunning = true;
			this.startTimer();
		}
	}

	extendSession(minutes = 5) {
		this.isCompleted = false;
		if (this.isTimerEnabled) {
			this.remainingSeconds += minutes * 60;
		}
		if (this.queue.length === 0 && this.items.length > 0) {
			this.queue = buildSessionQueue(this.items, this.settings.direction);
			this.currentIndex = 0;
		}
		this.isRunning = true;
		this.startTimer();
	}

	finishEarly() {
		this.stopTimer();
		stopSpeech();
		this.isRunning = false;
		this.isCompleted = true;
	}

	restartSession() {
		this.startSession(this.items);
	}

	setDirection(direction: FlowDirection) {
		this.updateSettings({ direction });
		if (!this.queue.length) return;

		const head = this.queue.slice(0, this.currentIndex);
		const tail = this.queue.slice(this.currentIndex).map((card, idx) => {
			const resolvedDir =
				direction === "both"
					? idx % 2 === 0
						? "source-to-target"
						: "target-to-source"
					: direction;
			return toFlowCardInstance(card.item, resolvedDir, card.isRetry);
		});

		this.queue = [...head, ...tail];
		this.isRevealed = false;
		stopSpeech();
		this.speakPromptIfNeeded(this.currentCard);
	}

	setDuration(minutes: FlowDurationMinutes) {
		this.updateSettings({ durationMinutes: minutes });
		this.remainingSeconds = minutes * 60;
	}

	toggleAutoSpeakAnswer() {
		this.updateSettings({
			autoSpeakAnswer: !this.settings.autoSpeakAnswer,
		});
	}

	destroy() {
		this.stopTimer();
		stopSpeech();
	}
}

export const flowSessionStore = new FlowSessionStore();
