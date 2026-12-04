import { AudioLines, Gamepad2, Layers } from "@lucide/svelte";
import type { GameMode, InteractionMode } from "#lib/types/index.ts";

export interface LevelTopicTab {
	id: GameMode;
	label: string;
	testId: string;
}

export const LEVEL_TOPIC_TABS: LevelTopicTab[] = [
	{ id: "levels", label: "tabs.levels", testId: "tab-levels" },
	{ id: "topics", label: "tabs.topics", testId: "tab-topics" },
	{ id: "phrases", label: "tabs.phrases", testId: "tab-phrases" },
	{ id: "tenses", label: "tabs.tenses", testId: "tab-tenses" },
	{ id: "playlists", label: "tabs.playlists", testId: "tab-playlists" },
];

export const INTERACTION_OPTIONS = [
	{
		id: "match",
		label: "interaction.match",
		icon: Layers,
		testId: "btn-match",
	},
	{
		id: "swipe",
		label: "interaction.swipe",
		icon: Gamepad2,
		testId: "btn-swipe",
	},
	{
		id: "flow",
		label: "interaction.flow",
		icon: AudioLines,
		testId: "btn-flow",
	},
];

export function getVisibleTabs(mode: InteractionMode): LevelTopicTab[] {
	return LEVEL_TOPIC_TABS.filter((tab) => {
		if (mode === "match") return true;
		if (mode === "swipe") return tab.id === "levels" || tab.id === "topics";
		return (
			tab.id === "tenses" || tab.id === "phrases" || tab.id === "playlists"
		);
	});
}

export function applyIdUpdate(
	ids: string[],
	id: string,
	action: "add" | "remove" | "clear",
): string[] {
	if (action === "add") {
		return [...ids, id];
	}
	if (action === "remove") {
		const idx = ids.indexOf(id);
		if (idx === -1) return ids;
		const next = [...ids];
		next.splice(idx, 1);
		return next;
	}
	return ids.filter((i) => i !== id);
}
