<script lang="ts">
	import { untrack } from "svelte";
	import { _ } from "svelte-i18n";
	import { fade } from "svelte/transition";
	import { Info } from "@lucide/svelte";
	import { flowSessionStore } from "#lib/controllers/FlowSessionStore.svelte.ts";
	import { navigationState } from "#lib/controllers/NavigationState.svelte.ts";
	import { settingsStore } from "#lib/controllers/SettingsStore.svelte.ts";
	import type { GameData } from "#lib/services/gameDataService.ts";
	import { acceptsShortcut } from "#lib/services/keyboard.ts";
	import { speakText } from "#lib/services/speechService.ts";
	import { loadFlowPackItems } from "#lib/services/flow/flowPackLoader.ts";
	import {
		buildItemsFromGameData,
		createDeckSource,
		shouldHideGrammarHint,
	} from "#lib/services/flow/flowQueue.ts";
	import type {
		FlowDirection,
		FlowDurationMinutes,
		FlowItem,
	} from "#lib/services/flow/flowPackSchema.ts";
	import type { Language, TenseForm } from "#lib/types/index.ts";
	import FlowCard from "./FlowCard.svelte";
	import FlowControlsBar from "./FlowControlsBar.svelte";
	import FlowSessionSummary from "./FlowSessionSummary.svelte";

	let { gameData }: { gameData?: GameData } = $props();

	let lastDataKey = "";
	let isLoadingPack = $state(false);
	let isPackFallback = $state(false);
	let loadGeneration = 0;

	const DURATION_CYCLE: FlowDurationMinutes[] = [15, 10, 5, 0];
	const DIRECTION_CYCLE: FlowDirection[] = [
		"both",
		"target-to-source",
		"source-to-target",
	];

	const hideGrammarBeforeReveal = $derived(
		shouldHideGrammarHint(
			gameData?.settings.mode ?? settingsStore.value.mode,
			gameData?.settings.currentTenses ?? settingsStore.value.currentTenses,
		),
	);

	const isSavedExtra = $derived(
		flowSessionStore.currentCard !== null &&
			flowSessionStore.isItemInExtra(flowSessionStore.currentCard.item),
	);

	async function initializeDeck(data: GameData) {
		const generation = ++loadGeneration;
		const baseItems = buildItemsFromGameData(data);
		let packItems: FlowItem[] = [];
		const wantsManyPack =
			data.settings.mode === "tenses" && data.settings.tenseQuantity === "many";

		if (wantsManyPack) {
			isLoadingPack = true;
			packItems = await loadFlowPackItems(
				data.settings.sourceLanguage as Language,
				data.settings.targetLanguage as Language,
				data.settings.currentTenses,
				data.settings.currentForms as TenseForm[],
			);
			if (generation !== loadGeneration) return;
			isLoadingPack = false;
			isPackFallback = packItems.length === 0;
		} else {
			isLoadingPack = false;
			isPackFallback = false;
		}

		const source = createDeckSource(baseItems, packItems);
		const items = await source.loadItems();
		if (generation !== loadGeneration) return;
		flowSessionStore.startSession(items);
	}

	$effect(() => {
		const data = gameData;
		untrack(() => {
			if (!data) return;
			const key = JSON.stringify(data.settings);
			if (key !== lastDataKey) {
				lastDataKey = key;
				void initializeDeck(data);
			}
		});
	});

	$effect(() => {
		return () => {
			loadGeneration += 1;
			flowSessionStore.destroy();
		};
	});

	function cycleDuration() {
		const current = flowSessionStore.settings.durationMinutes;
		const idx = DURATION_CYCLE.indexOf(current);
		const next = DURATION_CYCLE[(idx + 1) % DURATION_CYCLE.length];
		flowSessionStore.setDuration(next);
	}

	function cycleDirection() {
		const current = flowSessionStore.settings.direction;
		const idx = DIRECTION_CYCLE.indexOf(current);
		const next = DIRECTION_CYCLE[(idx + 1) % DIRECTION_CYCLE.length];
		flowSessionStore.setDirection(next);
	}

	function handleKeydown(event: KeyboardEvent) {
		if (!acceptsShortcut(event)) return;
		if (flowSessionStore.isCompleted || !flowSessionStore.currentCard) return;

		if (event.code === "Space") {
			event.preventDefault();
			if (!flowSessionStore.isRevealed) {
				flowSessionStore.reveal();
			} else {
				speakText(
					flowSessionStore.currentCard.answerText,
					flowSessionStore.currentCard.answerLanguage,
				);
			}
		} else if (event.code === "ArrowUp" && flowSessionStore.isRevealed) {
			event.preventDefault();
			flowSessionStore.markKnown();
		} else if (event.code === "ArrowDown" && flowSessionStore.isRevealed) {
			event.preventDefault();
			flowSessionStore.markRepeat();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<section
	class="flow-board"
	role="main"
	tabindex="-1"
	aria-label={$_("a11y.flowBoard")}
	data-testid="flow-board-container"
>
	{#if isLoadingPack}
		<div class="loading-state" in:fade aria-live="polite">
			<div class="loading-spinner" aria-label={$_("leaderboard.loading")}></div>
		</div>
	{:else if flowSessionStore.isCompleted}
		<FlowSessionSummary
			stats={flowSessionStore.stats}
			accuracy={flowSessionStore.accuracy}
			elapsedSeconds={flowSessionStore.elapsedSeconds}
			isTimerEnabled={flowSessionStore.isTimerEnabled}
			onExtend={() => flowSessionStore.extendSession(5)}
			onRestart={() => flowSessionStore.restartSession()}
			onChangeTopic={() => navigationState.openModal("levels")}
		/>
	{:else if !flowSessionStore.currentCard}
		<div
			class="empty-state-message"
			role="status"
			data-testid="game-empty-message"
		>
			<p>
				{settingsStore.value.mode === "playlists"
					? settingsStore.value.currentPlaylists.includes("mistakes")
						? $_("playlists.emptyMistakes")
						: $_("playlists.empty")
					: $_("levels.underConstruction")}
			</p>
		</div>
	{:else}
		<FlowControlsBar
			remainingSeconds={flowSessionStore.remainingSeconds}
			elapsedSeconds={flowSessionStore.elapsedSeconds}
			isTimerEnabled={flowSessionStore.isTimerEnabled}
			isRunning={flowSessionStore.isRunning}
			durationMinutes={flowSessionStore.settings.durationMinutes}
			direction={flowSessionStore.settings.direction}
			autoSpeakAnswer={flowSessionStore.settings.autoSpeakAnswer}
			sourceLanguage={gameData?.settings.sourceLanguage ??
				settingsStore.value.sourceLanguage}
			targetLanguage={gameData?.settings.targetLanguage ??
				settingsStore.value.targetLanguage}
			knownCount={flowSessionStore.stats.known}
			reviewedCount={flowSessionStore.stats.reviewed}
			onToggleTimer={() => flowSessionStore.togglePause()}
			onCycleDuration={cycleDuration}
			onCycleDirection={cycleDirection}
			onToggleAutoSpeak={() => flowSessionStore.toggleAutoSpeakAnswer()}
			onFinish={() => flowSessionStore.finishEarly()}
		/>

		{#if isPackFallback}
			<p class="pack-fallback-hint" data-testid="flow-pack-fallback-hint">
				<Info size={14} />
				<span>{$_("flow.packFallbackHint")}</span>
			</p>
		{/if}

		{#key flowSessionStore.currentCard.instanceId}
			<div class="card-stage" in:fade={{ duration: 150 }}>
				<FlowCard
					card={flowSessionStore.currentCard}
					isRevealed={flowSessionStore.isRevealed}
					{hideGrammarBeforeReveal}
					{isSavedExtra}
					onreveal={() => flowSessionStore.reveal()}
					onrepeat={() => flowSessionStore.markRepeat()}
					onknow={() => flowSessionStore.markKnown()}
					onsaveextra={() =>
						flowSessionStore.toggleCurrentInExtra(
							$_("flow.savedToExtra"),
							$_("flow.removedFromExtra"),
						)}
				/>
			</div>
		{/key}
	{/if}
</section>

<style>
	.flow-board {
		container-type: inline-size;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: flex-start;
		gap: 0.9rem;
		width: 100%;
		max-width: 520px;
		min-height: 56dvh;
		margin: 0 auto;
		padding: 0.25rem 0 1rem;
		outline: none;
	}

	.card-stage {
		width: 100%;
		display: flex;
		justify-content: center;
	}

	.pack-fallback-hint {
		margin: 0;
		width: 100%;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.4rem;
		padding: 0.4rem 0.75rem;
		border-radius: 12px;
		background: var(--status-info-bg);
		color: var(--text-primary);
		border: 1px solid var(--border);
		font-size: 0.78rem;
		text-align: center;
	}

	.empty-state-message,
	.loading-state {
		width: 100%;
		text-align: center;
		padding: 2rem 1rem;
		color: var(--text-secondary);
		display: flex;
		justify-content: center;
		align-items: center;
	}
</style>
