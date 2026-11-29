import { z } from "zod";
import {
	ALL_LANGUAGES,
	type Language,
	type TenseForm,
	type TenseId,
} from "$lib/types";

export const FlowDirectionSchema = z.enum([
	"both",
	"source-to-target",
	"target-to-source",
]);
export type FlowDirection = z.infer<typeof FlowDirectionSchema>;

export const FlowDurationSchema = z.union([
	z.literal(0),
	z.literal(5),
	z.literal(10),
	z.literal(15),
]);
export type FlowDurationMinutes = z.infer<typeof FlowDurationSchema>;

export const FlowSettingsSchema = z.object({
	direction: FlowDirectionSchema.default("both"),
	durationMinutes: FlowDurationSchema.default(15),
	autoSpeakPrompt: z.boolean().default(false),
	autoSpeakAnswer: z.boolean().default(true),
});
export type FlowSettings = z.infer<typeof FlowSettingsSchema>;

export const FlowPackEntrySchema = z.object({
	id: z.string().min(1),
	tense: z.string().min(1),
	form: z.enum(["aff", "neg", "ques"]),
	text: z.string().min(1).max(240),
});
export type FlowPackEntry = z.infer<typeof FlowPackEntrySchema>;

/**
 * Версіонована схема паку для режиму Flow.
 * Валідує вбудовані офлайн-паки (1A) і слугує стабільним контрактом
 * для майбутнього імпорту JSON від ШІ (1D).
 */
export const FlowPackSchema = z.object({
	app: z.literal("SlovkoFlow"),
	version: z.literal(1),
	language: z.enum(ALL_LANGUAGES),
	entries: z.array(FlowPackEntrySchema).min(1),
});
export type FlowPack = z.infer<typeof FlowPackSchema>;

export interface FlowItem {
	id: string;
	wordKey: string;
	sourceText: string;
	targetText: string;
	sourceLanguage: Language;
	targetLanguage: Language;
	/** Заповнюється для режиму tenses (потрібно для прихованої підказки при інтерлівінгу) */
	tenseId?: TenseId | string;
	form?: TenseForm;
	/** true для речень із вбудованого flow-паку (при збереженні в extra записуються як CustomWord) */
	isPackItem: boolean;
}

export interface FlowCardInstance {
	instanceId: string;
	item: FlowItem;
	promptText: string;
	answerText: string;
	promptLanguage: Language;
	answerLanguage: Language;
	isRetry: boolean;
}

/**
 * Абстракція джерела колоди (заділ під 1D: CustomJsonFlowSource / AiPromptImportSource).
 */
export interface FlowDeckSource {
	readonly id: string;
	loadItems(): Promise<FlowItem[]>;
}
