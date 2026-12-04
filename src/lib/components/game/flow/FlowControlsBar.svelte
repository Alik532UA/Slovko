<script lang="ts">
	import { _ } from "svelte-i18n";
	import {
		ArrowLeftRight,
		Clock,
		Flag,
		Pause,
		Play,
		Volume2,
		VolumeX,
	} from "@lucide/svelte";
	import type {
		FlowDirection,
		FlowDurationMinutes,
	} from "#lib/services/flow/flowPackSchema.ts";

	interface Props {
		remainingSeconds: number;
		elapsedSeconds: number;
		isTimerEnabled: boolean;
		isRunning: boolean;
		durationMinutes: FlowDurationMinutes;
		direction: FlowDirection;
		autoSpeakAnswer: boolean;
		sourceLanguage: string;
		targetLanguage: string;
		knownCount: number;
		reviewedCount: number;
		onToggleTimer: () => void;
		onCycleDuration: () => void;
		onCycleDirection: () => void;
		onToggleAutoSpeak: () => void;
		onFinish: () => void;
	}

	let {
		remainingSeconds,
		elapsedSeconds,
		isTimerEnabled,
		isRunning,
		durationMinutes,
		direction,
		autoSpeakAnswer,
		sourceLanguage,
		targetLanguage,
		knownCount,
		reviewedCount,
		onToggleTimer,
		onCycleDuration,
		onCycleDirection,
		onToggleAutoSpeak,
		onFinish,
	}: Props = $props();

	function formatTime(totalSeconds: number): string {
		const mins = Math.floor(totalSeconds / 60);
		const secs = totalSeconds % 60;
		return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
	}

	const displayedTime = $derived(
		formatTime(isTimerEnabled ? remainingSeconds : elapsedSeconds),
	);

	const srcCode = $derived(sourceLanguage.toUpperCase());
	const tgtCode = $derived(targetLanguage.toUpperCase());

	const directionLabel = $derived.by(() => {
		if (direction === "source-to-target") return `${srcCode} → ${tgtCode}`;
		if (direction === "target-to-source") return `${tgtCode} → ${srcCode}`;
		return `${srcCode} ⇄ ${tgtCode}`;
	});

	const directionTitle = $derived(
		direction === "both" ? $_("flow.directionBoth") : directionLabel,
	);

	const durationLabel = $derived(
		durationMinutes === 0
			? $_("flow.noTimer")
			: $_("flow.minutesShort", { values: { n: durationMinutes } }),
	);
</script>

<div class="flow-controls-container">
	<div
		class="flow-controls-bar"
		role="toolbar"
		aria-label={$_("a11y.flowControls")}
		data-testid="flow-controls-toolbar"
	>
		<div class="control-group timer-group">
			<span class="timer-value" data-testid="flow-timer-value">
				{displayedTime}
			</span>
			<button
				type="button"
				class="control-btn icon-only"
				onclick={onToggleTimer}
				aria-label={$_("a11y.flowTimerToggle")}
				title={$_("a11y.flowTimerToggle")}
				data-testid="flow-timer-toggle-btn"
			>
				{#if isRunning}
					<Pause size={15} />
				{:else}
					<Play size={15} />
				{/if}
			</button>
			<button
				type="button"
				class="control-btn"
				onclick={onCycleDuration}
				aria-label={$_("a11y.flowDuration")}
				title={$_("a11y.flowDuration")}
				data-testid="flow-duration-btn"
			>
				<Clock size={14} />
				<span>{durationLabel}</span>
			</button>
		</div>

		<div class="control-group actions-group">
			<button
				type="button"
				class="control-btn"
				onclick={onCycleDirection}
				aria-label={$_("a11y.flowDirection")}
				title={directionTitle}
				data-testid="flow-direction-btn"
			>
				<ArrowLeftRight size={14} />
				<span>{directionLabel}</span>
			</button>

			<button
				type="button"
				class="control-btn icon-only"
				class:active={autoSpeakAnswer}
				onclick={onToggleAutoSpeak}
				aria-label={$_("a11y.flowAutoSpeak")}
				aria-pressed={autoSpeakAnswer}
				title={$_("a11y.flowAutoSpeak")}
				data-testid="flow-autospeak-btn"
			>
				{#if autoSpeakAnswer}
					<Volume2 size={15} />
				{:else}
					<VolumeX size={15} />
				{/if}
			</button>

			<span class="session-count" data-testid="flow-session-count">
				{knownCount}/{reviewedCount}
			</span>

			<button
				type="button"
				class="control-btn icon-only"
				onclick={onFinish}
				aria-label={$_("flow.finishSession")}
				title={$_("flow.finishSession")}
				data-testid="flow-finish-btn"
			>
				<Flag size={14} />
			</button>
		</div>
	</div>
</div>

<style>
	.flow-controls-container {
		container-type: inline-size;
		width: 100%;
	}

	.flow-controls-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.45rem;
		padding: 0.5rem 0.65rem;
		border-radius: 16px;
		background: var(--card-bg);
		color: var(--text-primary);
		border: 1px solid var(--card-border);
		box-shadow: var(--shadow-sm);
	}

	.control-group {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		flex-wrap: wrap;
	}

	.timer-value {
		font-weight: 700;
		font-size: 0.95rem;
		font-variant-numeric: tabular-nums;
		padding: 0 0.25rem;
		color: var(--text-primary);
	}

	.control-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.3rem;
		height: 32px;
		padding: 0 0.55rem;
		border-radius: 10px;
		border: 1px solid var(--border);
		background: var(--bg-secondary);
		color: var(--text-primary);
		font-size: 0.78rem;
		font-weight: 600;
		cursor: pointer;
		white-space: nowrap;
		transition: var(--hover-transition);
	}

	.control-btn.icon-only {
		width: 32px;
		padding: 0;
	}

	.control-btn:hover {
		border-color: var(--card-hover-border);
		transform: scale(1.03);
	}

	.control-btn.active {
		background: var(--selected-bg);
		border-color: var(--accent);
	}

	.session-count {
		font-size: 0.8rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		color: var(--text-secondary);
		padding: 0 0.25rem;
	}

	@container (max-width: 380px) {
		.flow-controls-bar {
			padding: 0.4rem 0.5rem;
			gap: 0.35rem;
		}
		.control-btn {
			height: 30px;
			padding: 0 0.45rem;
			font-size: 0.72rem;
		}
		.control-btn.icon-only {
			width: 30px;
		}
		.timer-value {
			font-size: 0.88rem;
		}
	}
</style>
