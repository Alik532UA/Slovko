// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("$app/environment", () => ({ browser: false, dev: false }));

import {
	buildSessionQueue,
	mergeFlowItems,
	requeueCard,
	shouldHideGrammarHint,
} from "./flowQueue";
import type { FlowItem } from "./flowPackSchema";

function makeItem(
	id: string,
	sourceText: string,
	targetText: string,
): FlowItem {
	return {
		id,
		wordKey: id,
		sourceText,
		targetText,
		sourceLanguage: "en",
		targetLanguage: "uk",
		tenseId: "present_simple",
		form: "aff",
		isPackItem: true,
	};
}

describe("flowQueue", () => {
	it("збалансовано розподіляє напрямки при direction: 'both'", () => {
		const items = Array.from({ length: 10 }, (_, idx) =>
			makeItem(`id_${idx}`, `Sentence ${idx}`, `Речення ${idx}`),
		);

		const queue = buildSessionQueue(items, "both");
		expect(queue).toHaveLength(10);

		const srcToTgt = queue.filter((c) => c.promptLanguage === "en").length;
		const tgtToSrc = queue.filter((c) => c.promptLanguage === "uk").length;

		expect(srcToTgt).toBe(5);
		expect(tgtToSrc).toBe(5);
	});

	it("вставляє картку повтору через 3–4 кроки та в кінець короткої черги", () => {
		const items = Array.from({ length: 6 }, (_, idx) =>
			makeItem(`id_${idx}`, `Sentence ${idx}`, `Речення ${idx}`),
		);
		const queue = buildSessionQueue(items, "source-to-target");
		const first = queue[0];

		const updated = requeueCard(queue, 0, first, 3);
		expect(updated).toHaveLength(7);
		expect(updated[4].item.id).toBe(first.item.id);
		expect(updated[4].isRetry).toBe(true);
		expect(updated[4].instanceId).not.toBe(first.instanceId);

		const shortQueue = queue.slice(0, 2);
		const updatedShort = requeueCard(shortQueue, 1, shortQueue[1], 3);
		expect(updatedShort).toHaveLength(3);
		expect(updatedShort[2].item.id).toBe(shortQueue[1].item.id);
		expect(updatedShort[2].isRetry).toBe(true);
	});

	it("shouldHideGrammarHint вмикає інтерлівінг лише для 2+ часів у режимі tenses", () => {
		expect(shouldHideGrammarHint("tenses", ["present_simple"])).toBe(false);
		expect(
			shouldHideGrammarHint("tenses", ["present_simple", "past_simple"]),
		).toBe(true);
		expect(
			shouldHideGrammarHint("phrases", ["present_simple", "past_simple"]),
		).toBe(false);
	});

	it("mergeFlowItems дедуплікує пари без урахування регістру й крайніх пробілів", () => {
		const base = [makeItem("b1", "I drink coffee.", "Я п'ю каву.")];
		const pack = [
			makeItem("p1", "  i drink coffee. ", "Я П'Ю КАВУ."),
			makeItem("p2", "She reads books.", "Вона читає книжки."),
		];

		const merged = mergeFlowItems(base, pack);
		expect(merged).toHaveLength(2);
		expect(merged.map((i) => i.id)).toEqual(["b1", "p2"]);
	});
});
