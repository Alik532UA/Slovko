// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { themeFirstFrame } from "#lib/config/themeFirstFrame.ts";

const APP_HTML = "src/app.html";
const PREFIX = "slovko-dev_";
const html = readFileSync(APP_HTML, "utf8");
const firstFrame = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";
const metadata = themeFirstFrame(PREFIX);
const key = JSON.parse(metadata).key as string;

function runFirstFrame(theme: string | null, prefersDark: boolean) {
	const attributes = new Map<string, string>();
	const reads: string[] = [];
	const document = {
		documentElement: {
			setAttribute: (name: string, value: string) =>
				attributes.set(name, value),
		},
		querySelector: (selector: string) => {
			if (selector === 'meta[name="theme-first-frame"]') {
				return { content: metadata };
			}
			if (selector === 'meta[name="color-scheme"]') {
				return {
					setAttribute: (_name: string, value: string) =>
						attributes.set("color-scheme", value),
				};
			}
			return null;
		},
	};
	const window = {
		matchMedia: () => ({ matches: prefersDark }),
	};
	const localStorage = {
		getItem: (storageKey: string) => {
			reads.push(storageKey);
			return storageKey === key && theme !== null
				? JSON.stringify({ theme })
				: null;
		},
	};

	runInNewContext(firstFrame, { document, window, localStorage });
	return { attributes, reads };
}

describe("theme first-frame metadata", () => {
	it("reads the complete environment-specific key from metadata", () => {
		expect(key).toBe("slovko-dev_settings");
		expect(firstFrame).toContain('meta[name="theme-first-frame"]');
		expect(firstFrame).toContain("localStorage.getItem(config.key)");
		expect(firstFrame).not.toContain("storage-prefix");
		expect(firstFrame).not.toContain("PREFIX +");
		expect(readFileSync("src/routes/+layout.svelte", "utf8")).toContain(
			"themeFirstFrame(STORAGE_PREFIX)",
		);
	});

	it("applies validated themes, the legacy alias, and their color schemes", () => {
		const dark = runFirstFrame("dark-gray", false);
		expect(dark.attributes.get("data-theme")).toBe("dark-gray");
		expect(dark.attributes.get("color-scheme")).toBe("dark");

		const legacy = runFirstFrame("purple", false);
		expect(legacy.attributes.get("data-theme")).toBe("orange");
		expect(legacy.attributes.get("color-scheme")).toBe("dark");

		const green = runFirstFrame("green", true);
		expect(green.attributes.get("data-theme")).toBe("green");
		expect(green.attributes.get("color-scheme")).toBe("only light");
	});

	it("uses the system fallback for missing and invalid settings", () => {
		expect(runFirstFrame(null, true).attributes.get("data-theme")).toBe(
			"dark-gray",
		);
		expect(
			runFirstFrame("not-a-theme", false).attributes.get("data-theme"),
		).toBe("light-gray");
	});

	it("reads the theme settings once and leaves storage failures to the safe CSS default", () => {
		const frame = runFirstFrame("light-gray", false);
		expect(frame.reads).toEqual([key]);

		const failingStorage = {
			getItem: () => {
				throw new Error("blocked");
			},
		};
		expect(() =>
			runInNewContext(firstFrame, {
				document: {
					documentElement: { setAttribute: () => {} },
					querySelector: (selector: string) =>
						selector === 'meta[name="theme-first-frame"]'
							? { content: metadata }
							: null,
				},
				window: { matchMedia: () => ({ matches: false }) },
				localStorage: failingStorage,
			}),
		).not.toThrow();
	});

	it("keeps all other inline Web Storage access out of app.html", () => {
		const inlineStorage = html.match(/\b(?:local|session)Storage\.\w+/g) ?? [];
		expect(inlineStorage).toEqual(["localStorage.getItem"]);
	});
});
