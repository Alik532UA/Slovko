import { expect, it } from "vitest";
import { jsonLdScript } from "./jsonLd.ts";

it("рядок із даних не закриває <script>, а парсер читає те саме значення (§ 5.3)", () => {
	const data = {
		name: "</script><script>alert(1)</script>",
		note: "A & B \u{2028}\u{2029}",
	};
	const html = jsonLdScript(data);
	expect(html.match(/<\/script>/g), "дані закрили тег").toHaveLength(1);
	const json = html.slice(html.indexOf(">") + 1, html.lastIndexOf("</script>"));
	expect(json).not.toMatch(/[<>&\u{2028}\u{2029}]/u);
	expect(JSON.parse(json)).toEqual(data);
});
