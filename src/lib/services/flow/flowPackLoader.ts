import { logService } from "#lib/services/logService.svelte.ts";
import type { Language, TenseForm } from "#lib/types/index.ts";
import { FlowPackSchema, type FlowItem, type FlowPack } from "./flowPackSchema";

const flowPackModules = import.meta.glob<string>(
	"../../data/flow/packs/*.json",
	{
		query: "?raw",
		import: "default",
	},
);

const packCache = new Map<Language, FlowPack | null>();

function stripBom(raw: string): string {
	return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
}

/**
 * Ліниво завантажує й валідує згрупований flow-пак для вказаної мови.
 * Тихо повертає null, якщо паку для мови ще немає.
 */
export async function loadFlowPack(
	language: Language,
): Promise<FlowPack | null> {
	if (packCache.has(language)) {
		return packCache.get(language) ?? null;
	}

	const suffix = `/${language}.json`;
	const modulePath = Object.keys(flowPackModules).find((path) =>
		path.replace(/\\/g, "/").endsWith(suffix),
	);

	if (!modulePath) {
		packCache.set(language, null);
		return null;
	}

	try {
		const raw = await flowPackModules[modulePath]();
		const parsedJson: unknown = JSON.parse(stripBom(raw));
		const validated = FlowPackSchema.safeParse(parsedJson);

		if (!validated.success) {
			logService.warn("data", `Invalid flow pack for "${language}"`, {
				issues: validated.error.issues.length,
			});
			packCache.set(language, null);
			return null;
		}

		if (validated.data.language !== language) {
			logService.warn(
				"data",
				`Flow pack language mismatch for "${language}": got "${validated.data.language}"`,
			);
			packCache.set(language, null);
			return null;
		}

		packCache.set(language, validated.data);
		return validated.data;
	} catch (error) {
		logService.warn(
			"data",
			`Failed to load flow pack for "${language}"`,
			error,
		);
		packCache.set(language, null);
		return null;
	}
}

/**
 * Завантажує та зіставляє пари речень для обраних часів і форм.
 * Повертає [] для мовних пар без розширеного паку (фолбек на p1–p3).
 */
export async function loadFlowPackItems(
	sourceLanguage: Language,
	targetLanguage: Language,
	tenses: string[],
	forms: TenseForm[],
): Promise<FlowItem[]> {
	if (!tenses.length || !forms.length) return [];

	const [sourcePack, targetPack] = await Promise.all([
		loadFlowPack(sourceLanguage),
		loadFlowPack(targetLanguage),
	]);

	if (!sourcePack || !targetPack) return [];

	const tenseSet = new Set(tenses);
	const formSet = new Set(forms);
	const targetById = new Map(
		targetPack.entries.map((entry) => [entry.id, entry]),
	);

	const items: FlowItem[] = [];
	for (const src of sourcePack.entries) {
		if (!tenseSet.has(src.tense) || !formSet.has(src.form)) continue;
		const tgt = targetById.get(src.id);
		if (!tgt) continue;

		items.push({
			id: src.id,
			wordKey: src.id,
			sourceText: src.text,
			targetText: tgt.text,
			sourceLanguage,
			targetLanguage,
			tenseId: src.tense,
			form: src.form,
			isPackItem: true,
		});
	}

	return items;
}
