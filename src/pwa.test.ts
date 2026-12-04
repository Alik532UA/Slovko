// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Контракт PWA-маніфеста та значків: стабільний `id`, окремий `maskable` 512x512
 * і непрозорий 180x180 `apple-touch-icon.png` без альфа-каналу.
 */

function pngHeader(path: string) {
	const buf = readFileSync(path);
	return {
		width: buf.readUInt32BE(16),
		height: buf.readUInt32BE(20),
		colorType: buf[25],
	};
}

describe("PWA маніфест і значки", () => {
	const server = readFileSync("src/routes/manifest.json/+server.ts", "utf8");
	const html = readFileSync("src/app.html", "utf8");

	it("маніфест задає id, scope, start_url і значки any + maskable", () => {
		expect(server).toContain("id: scope");
		expect(server).toContain("start_url: scope");
		expect(server).toContain('sizes: "192x192"');
		expect(server).toContain('sizes: "512x512"');
		expect(server).toContain("icon-maskable-512.png");
		expect(server).toContain('purpose: "maskable"');
	});

	it("значок maskable має 512x512, а apple-touch-icon — 180x180 без альфа-каналу", () => {
		expect(pngHeader("static/icon-192.png")).toMatchObject({
			width: 192,
			height: 192,
		});
		expect(pngHeader("static/icon-512.png")).toMatchObject({
			width: 512,
			height: 512,
		});
		expect(pngHeader("static/icon-maskable-512.png")).toMatchObject({
			width: 512,
			height: 512,
		});
		expect(pngHeader("static/apple-touch-icon.png")).toEqual({
			width: 180,
			height: 180,
			colorType: 2,
		});
	});

	it("app.html підключає manifest.json і окремий apple-touch-icon.png", () => {
		expect(html).toContain('rel="manifest" href="%sveltekit.assets%/manifest.json"');
		expect(html).toContain('href="%sveltekit.assets%/apple-touch-icon.png"');
	});
});
