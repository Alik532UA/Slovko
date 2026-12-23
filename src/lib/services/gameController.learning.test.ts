// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../controllers/GameState.svelte", () => ({ gameState: {} }));
vi.mock("../controllers/SettingsStore.svelte", () => ({ settingsStore: {} }));
vi.mock("../controllers/PlaylistStore.svelte", () => ({ playlistStore: {} }));
vi.mock("./logService.svelte", () => ({ logService: {} }));
vi.mock("./gameDataService", () => ({ gameDataService: {} }));
vi.mock("./gameAudioHandler", () => ({ gameAudioHandler: {} }));
vi.mock("./gameFeedbackHandler", () => ({ gameFeedbackHandler: {} }));

import { GameController } from "./gameController";

const findAvailableMatch = vi.fn(() => null);
function createController() {
	const state = {
		isLearningMode: false,
		isProcessing: false,
		setLearningMode(value: boolean) {
			this.isLearningMode = value;
		},
		findAvailableMatch,
	};
	const none = {} as never;
	return {
		state,
		controller: new GameController(state as never, none, none, none),
	};
}

beforeEach(() => {
	vi.useFakeTimers();
	findAvailableMatch.mockClear();
});
afterEach(() => vi.useRealTimers());

it("швидке перемикання лишає один цикл", () => {
	const { controller } = createController();
	for (let i = 0; i < 5; i++) controller.toggleLearningMode();
	findAvailableMatch.mockClear();
	vi.advanceTimersByTime(1000);
	expect(findAvailableMatch).toHaveBeenCalledTimes(1);
	expect(vi.getTimerCount()).toBe(1);
});

it("вихід із поля гри зупиняє цикл", () => {
	const { controller, state } = createController();
	controller.toggleLearningMode();
	controller.stopLearningMode();
	expect(state.isLearningMode).toBe(false);
	expect(vi.getTimerCount()).toBe(0);
});
