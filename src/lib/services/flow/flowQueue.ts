import { getTranslation } from "#lib/data/wordService.ts";
import type { GameData } from "#lib/services/gameDataService.ts";
import type { Language, TenseForm } from "#lib/types/index.ts";
import type {
	FlowCardInstance,
	FlowDeckSource,
	FlowDirection,
	FlowItem,
} from "./flowPackSchema";

let nextInstanceSeq = 0;

function createInstanceId(itemId: string): string {
	nextInstanceSeq += 1;
	return `${itemId}_${nextInstanceSeq}`;
}

const TENSE_KEY_RE = /^t\.[^.]+\.([^.]+)\.(aff|neg|ques)$/;

/**
 * Перетворює GameData на унікальний список FlowItem (без дублікатів за wordKey).
 */
export function buildItemsFromGameData(gameData: GameData): FlowItem[] {
	const sourceLanguage = gameData.settings.sourceLanguage as Language;
	const targetLanguage = gameData.settings.targetLanguage as Language;
	const seenKeys = new Set<string>();
	const items: FlowItem[] = [];

	for (const wordKey of gameData.words) {
		if (seenKeys.has(wordKey)) continue;
		seenKeys.add(wordKey);

		const sourceText = getTranslation(
			wordKey,
			gameData.sourceTranslations,
			sourceLanguage,
		);
		const targetText = getTranslation(
			wordKey,
			gameData.targetTranslations,
			targetLanguage,
		);

		if (!sourceText.trim() || !targetText.trim()) continue;

		const tenseMatch = TENSE_KEY_RE.exec(wordKey);
		items.push({
			id: wordKey,
			wordKey,
			sourceText,
			targetText,
			sourceLanguage,
			targetLanguage,
			tenseId: tenseMatch?.[1],
			form: tenseMatch?.[2] as TenseForm | undefined,
			isPackItem: false,
		});
	}

	return items;
}

/**
 * Об'єднує базові та розширені речення, прибираючи дублікати за парою текстів.
 */
export function mergeFlowItems(
	baseItems: FlowItem[],
	packItems: FlowItem[],
): FlowItem[] {
	const seenPairs = new Set<string>();
	const merged: FlowItem[] = [];

	for (const item of [...baseItems, ...packItems]) {
		const pairKey = `${item.sourceText.trim().toLowerCase()}|${item.targetText.trim().toLowerCase()}`;
		if (seenPairs.has(pairKey)) continue;
		seenPairs.add(pairKey);
		merged.push(item);
	}

	return merged;
}

/**
 * Створює вбудоване джерело колоди за контрактом FlowDeckSource.
 */
export function createDeckSource(
	baseItems: FlowItem[],
	packItems: FlowItem[],
): FlowDeckSource {
	return {
		id: "builtin",
		async loadItems() {
			return mergeFlowItems(baseItems, packItems);
		},
	};
}

function shuffleArray<T>(input: readonly T[]): T[] {
	const copy = [...input];
	for (let i = copy.length - 1; i > 0; i -= 1) {
		const j = Math.floor(Math.random() * (i + 1));
		[copy[i], copy[j]] = [copy[j], copy[i]];
	}
	return copy;
}

function resolveCardDirection(
	direction: FlowDirection,
	index: number,
): "source-to-target" | "target-to-source" {
	if (direction === "both") {
		return index % 2 === 0 ? "source-to-target" : "target-to-source";
	}
	return direction;
}

/**
 * Перетворює FlowItem у картку сесії для вказаного напрямку.
 */
export function toFlowCardInstance(
	item: FlowItem,
	direction: "source-to-target" | "target-to-source",
	isRetry = false,
): FlowCardInstance {
	const isSourcePrompt = direction === "source-to-target";
	return {
		instanceId: createInstanceId(item.id),
		item,
		promptText: isSourcePrompt ? item.sourceText : item.targetText,
		answerText: isSourcePrompt ? item.targetText : item.sourceText,
		promptLanguage: isSourcePrompt ? item.sourceLanguage : item.targetLanguage,
		answerLanguage: isSourcePrompt ? item.targetLanguage : item.sourceLanguage,
		isRetry,
	};
}

/**
 * Будує перемішану чергу карток сесії зі збалансованим розподілом напрямків.
 */
export function buildSessionQueue(
	items: FlowItem[],
	direction: FlowDirection,
): FlowCardInstance[] {
	if (!items.length) return [];
	const shuffled = shuffleArray(items);
	return shuffled.map((item, idx) =>
		toFlowCardInstance(item, resolveCardDirection(direction, idx), false),
	);
}

/**
 * Повертає картку назад у чергу через `offset` кроків з позначкою повтору.
 */
export function requeueCard(
	queue: FlowCardInstance[],
	currentIndex: number,
	card: FlowCardInstance,
	offset = 3,
): FlowCardInstance[] {
	const insertAt = Math.min(
		queue.length,
		Math.max(0, currentIndex + 1 + offset),
	);
	const retryCard: FlowCardInstance = {
		...card,
		instanceId: createInstanceId(card.item.id),
		isRetry: true,
	};
	return [...queue.slice(0, insertAt), retryCard, ...queue.slice(insertAt)];
}

/**
 * При інтерлівінгу (2+ обрані часи) приховує граматичну мітку до відкриття відповіді.
 */
export function shouldHideGrammarHint(
	mode: string,
	selectedTenses: string[],
): boolean {
	return mode === "tenses" && selectedTenses.length > 1;
}

/**
 * Повертає true, якщо елемент потрібно зберігати у плейліст `extra` як CustomWord
 * (елемент паку або базовий вираз часів `t.*`, який не завантажує `loadAllTranslations`).
 */
export function shouldStoreAsCustomExtra(item: FlowItem): boolean {
	return item.isPackItem || item.wordKey.startsWith("t.");
}

/**
 * Повертає стабільний ідентифікатор елемента для плейліста `extra`.
 */
export function getExtraWordId(item: FlowItem): string {
	return shouldStoreAsCustomExtra(item) ? `flow-${item.id}` : item.wordKey;
}
