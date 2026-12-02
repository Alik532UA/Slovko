// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$app/environment", () => ({ browser: false, dev: false }));
vi.mock("#lib/services/speechService.ts", () => ({
	speakText: vi.fn(),
	stopSpeech: vi.fn(),
}));

import { flowSessionStore } from "#lib/controllers/FlowSessionStore.svelte.ts";
import { playlistStore } from "#lib/controllers/PlaylistStore.svelte.ts";
import { settingsStore } from "#lib/controllers/SettingsStore.svelte.ts";
import type { FlowItem } from "#lib/services/flow/flowPackSchema.ts";
import { speakText, stopSpeech } from "#lib/services/speechService.ts";

describe("FlowSessionStore - session extension, toggle extra, and smart speech", () => {
	const packItem: FlowItem = {
		id: "item-1",
		wordKey: "flow-item-1",
		sourceLanguage: "en",
		targetLanguage: "uk",
		sourceText: "I sleep",
		targetText: "Я сплю",
		isPackItem: true,
		tenseId: "present_simple",
		form: "aff",
	};

	const baseTenseItem: FlowItem = {
		id: "t.p1.present_simple.aff",
		wordKey: "t.p1.present_simple.aff",
		sourceLanguage: "en",
		targetLanguage: "uk",
		sourceText: "I work every day",
		targetText: "Я працюю щодня",
		isPackItem: false,
		tenseId: "present_simple",
		form: "aff",
	};

	const phraseItem: FlowItem = {
		id: "phrase_hello_how_are_you",
		wordKey: "phrase_hello_how_are_you",
		sourceLanguage: "en",
		targetLanguage: "uk",
		sourceText: "Hello, how are you?",
		targetText: "Привіт, як справи?",
		isPackItem: false,
	};

	const sampleItems: FlowItem[] = [
		packItem,
		{
			id: "item-2",
			wordKey: "flow-item-2",
			sourceLanguage: "en",
			targetLanguage: "uk",
			sourceText: "I do not sleep",
			targetText: "Я не сплю",
			isPackItem: true,
			tenseId: "present_simple",
			form: "neg",
		},
	];

	beforeEach(() => {
		vi.clearAllMocks();
		playlistStore.reset();
		flowSessionStore.destroy();
		settingsStore.setInterfaceLanguage("uk");
		if (!flowSessionStore.settings.autoSpeakAnswer) {
			flowSessionStore.toggleAutoSpeakAnswer();
		}
	});

	it("extendSession у режимі без таймера (durationMinutes === 0) відновлює сесію без додавання секунд", () => {
		flowSessionStore.setDuration(0);
		expect(flowSessionStore.isTimerEnabled).toBe(false);

		flowSessionStore.startSession(sampleItems);
		expect(flowSessionStore.isRunning).toBe(true);
		expect(flowSessionStore.isCompleted).toBe(false);

		flowSessionStore.finishEarly();
		expect(flowSessionStore.isCompleted).toBe(true);
		expect(flowSessionStore.isRunning).toBe(false);

		const remainingBefore = flowSessionStore.remainingSeconds;
		flowSessionStore.extendSession(5);

		expect(flowSessionStore.isCompleted).toBe(false);
		expect(flowSessionStore.isRunning).toBe(true);
		expect(flowSessionStore.isTimerEnabled).toBe(false);
		expect(flowSessionStore.remainingSeconds).toBe(remainingBefore);
	});

	it("extendSession у режимі з таймером збільшує remainingSeconds", () => {
		flowSessionStore.setDuration(5);
		expect(flowSessionStore.isTimerEnabled).toBe(true);

		flowSessionStore.startSession(sampleItems);
		flowSessionStore.finishEarly();
		expect(flowSessionStore.isCompleted).toBe(true);

		const remainingBefore = flowSessionStore.remainingSeconds;
		flowSessionStore.extendSession(5);

		expect(flowSessionStore.isCompleted).toBe(false);
		expect(flowSessionStore.isRunning).toBe(true);
		expect(flowSessionStore.remainingSeconds).toBe(remainingBefore + 300);
	});

	it("toggleCurrentInExtra для pack-елемента додає та видаляє CustomWord", () => {
		flowSessionStore.startSession([packItem]);
		expect(flowSessionStore.isItemInExtra(packItem)).toBe(false);

		flowSessionStore.toggleCurrentInExtra("Added", "Removed");
		expect(flowSessionStore.isItemInExtra(packItem)).toBe(true);
		expect(playlistStore.systemPlaylists.extra.words).toContainEqual({
			id: "flow-item-1",
			left: "I sleep",
			right: "Я сплю",
		});

		flowSessionStore.toggleCurrentInExtra("Added", "Removed");
		expect(flowSessionStore.isItemInExtra(packItem)).toBe(false);
		expect(playlistStore.systemPlaylists.extra.words).toHaveLength(0);
	});

	it("toggleCurrentInExtra для базового tenses-елемента (t.*) зберігає як CustomWord", () => {
		flowSessionStore.startSession([baseTenseItem]);
		expect(flowSessionStore.isItemInExtra(baseTenseItem)).toBe(false);

		flowSessionStore.toggleCurrentInExtra("Added", "Removed");
		expect(flowSessionStore.isItemInExtra(baseTenseItem)).toBe(true);
		const words = playlistStore.systemPlaylists.extra.words;
		expect(words).toHaveLength(1);
		expect(typeof words[0]).toBe("object");
		expect(words[0]).toEqual({
			id: "flow-t.p1.present_simple.aff",
			left: "I work every day",
			right: "Я працюю щодня",
		});

		flowSessionStore.toggleCurrentInExtra("Added", "Removed");
		expect(flowSessionStore.isItemInExtra(baseTenseItem)).toBe(false);
		expect(playlistStore.systemPlaylists.extra.words).toHaveLength(0);
	});

	it("toggleCurrentInExtra для фрази (phrase_*) зберігає як рядковий ключ", () => {
		flowSessionStore.startSession([phraseItem]);
		expect(flowSessionStore.isItemInExtra(phraseItem)).toBe(false);

		flowSessionStore.toggleCurrentInExtra("Added", "Removed");
		expect(flowSessionStore.isItemInExtra(phraseItem)).toBe(true);
		expect(playlistStore.systemPlaylists.extra.words).toContain(
			"phrase_hello_how_are_you",
		);

		flowSessionStore.toggleCurrentInExtra("Added", "Removed");
		expect(flowSessionStore.isItemInExtra(phraseItem)).toBe(false);
		expect(playlistStore.systemPlaylists.extra.words).toHaveLength(0);
	});

	it("розумна авто-озвучка у напрямку source-to-target (EN → UK) озвучує лише промпт", () => {
		flowSessionStore.setDirection("source-to-target");
		vi.clearAllMocks();

		flowSessionStore.startSession([packItem]);
		expect(speakText).toHaveBeenCalledTimes(1);
		expect(speakText).toHaveBeenCalledWith("I sleep", "en", {
			silentOnError: true,
		});

		vi.clearAllMocks();
		flowSessionStore.reveal();
		expect(speakText).not.toHaveBeenCalled();
	});

	it("розумна авто-озвучка у напрямку target-to-source (UK → EN) озвучує лише відповідь", () => {
		flowSessionStore.setDirection("target-to-source");
		vi.clearAllMocks();

		flowSessionStore.startSession([packItem]);
		expect(speakText).not.toHaveBeenCalled();

		flowSessionStore.reveal();
		expect(speakText).toHaveBeenCalledTimes(1);
		expect(speakText).toHaveBeenCalledWith("I sleep", "en", {
			silentOnError: true,
		});
	});

	it("markKnown і markRepeat викликають stopSpeech при переході", () => {
		flowSessionStore.setDirection("target-to-source");
		flowSessionStore.startSession(sampleItems);
		vi.clearAllMocks();

		flowSessionStore.markKnown();
		expect(stopSpeech).toHaveBeenCalledTimes(1);

		vi.clearAllMocks();
		flowSessionStore.markRepeat();
		expect(stopSpeech).toHaveBeenCalledTimes(1);
	});
});
