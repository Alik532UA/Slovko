// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$app/environment", () => ({ browser: false, dev: false }));

import { flowSessionStore } from "$lib/controllers/FlowSessionStore.svelte";
import type { FlowItem } from "$lib/services/flow/flowPackSchema";

describe("FlowSessionStore - session extension and toggle extra", () => {
	const sampleItems: FlowItem[] = [
		{
			id: "item-1",
			wordKey: "flow-item-1",
			sourceLanguage: "en",
			targetLanguage: "uk",
			sourceText: "I sleep",
			targetText: "Я сплю",
			isPackItem: true,
			tenseId: "present_simple",
			form: "aff",
		},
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
		flowSessionStore.destroy();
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
});
