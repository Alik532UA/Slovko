// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FlowPackSchema } from "./flowPackSchema";

const PACKS_DIR = join(process.cwd(), "src/lib/data/flow/packs");

function readPack(lang: string): unknown {
	const raw = readFileSync(join(PACKS_DIR, `${lang}.json`), "utf8");
	return JSON.parse(raw);
}

describe("FlowPackSchema та вбудовані офлайн-паки", () => {
	it("валідує вбудовані паки en.json і uk.json", () => {
		const en = FlowPackSchema.safeParse(readPack("en"));
		const uk = FlowPackSchema.safeParse(readPack("uk"));

		expect(en.success).toBe(true);
		expect(uk.success).toBe(true);
		if (!en.success || !uk.success) return;

		expect(en.data.language).toBe("en");
		expect(uk.data.language).toBe("uk");
		expect(en.data.entries.length).toBeGreaterThanOrEqual(54);
	});

	it("має 100% збіг id, tense і form між en.json та uk.json", () => {
		const en = FlowPackSchema.parse(readPack("en"));
		const uk = FlowPackSchema.parse(readPack("uk"));

		expect(en.entries.length).toBe(uk.entries.length);

		const enKeys = en.entries
			.map((e) => `${e.id}|${e.tense}|${e.form}`)
			.sort();
		const ukKeys = uk.entries
			.map((e) => `${e.id}|${e.tense}|${e.form}`)
			.sort();

		expect(enKeys).toEqual(ukKeys);
	});

	it("відхиляє невалідний JSON-пак (контракт для 1D)", () => {
		expect(
			FlowPackSchema.safeParse({
				app: "OtherApp",
				version: 1,
				language: "en",
				entries: [],
			}).success,
		).toBe(false);

		expect(
			FlowPackSchema.safeParse({
				app: "SlovkoFlow",
				version: 1,
				language: "xx",
				entries: [{ id: "1", tense: "present_simple", form: "aff", text: "Hi" }],
			}).success,
		).toBe(false);
	});
});
