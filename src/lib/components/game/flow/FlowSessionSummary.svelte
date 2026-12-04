<script lang="ts">
	import { _ } from "svelte-i18n";
	import { Clock, RotateCcw, SlidersHorizontal, Trophy } from "@lucide/svelte";
	import type { FlowSessionStats } from "#lib/controllers/FlowSessionStore.svelte.ts";

	interface Props {
		stats: FlowSessionStats;
		accuracy: number;
		elapsedSeconds: number;
		isTimerEnabled: boolean;
		onExtend: () => void;
		onRestart: () => void;
		onChangeTopic: () => void;
	}

	let {
		stats,
		accuracy,
		elapsedSeconds,
		isTimerEnabled,
		onExtend,
		onRestart,
		onChangeTopic,
	}: Props = $props();

	function formatTime(totalSeconds: number): string {
		const mins = Math.floor(totalSeconds / 60);
		const secs = totalSeconds % 60;
		return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
	}
</script>

<section class="summary-card" data-testid="flow-summary-card">
	<header class="summary-header">
		<div class="trophy-badge">
			<Trophy size={26} />
		</div>
		<h2 class="summary-title">{$_("flow.summaryTitle")}</h2>
		<p class="elapsed-pill">
			<Clock size={14} />
			<span>{formatTime(elapsedSeconds)}</span>
		</p>
	</header>

	<div class="metrics-grid">
		<div class="metric-item">
			<span class="metric-label">{$_("flow.summaryReviewed")}</span>
			<span class="metric-value">{stats.reviewed}</span>
		</div>
		<div class="metric-item">
			<span class="metric-label">{$_("flow.summaryKnown")}</span>
			<span class="metric-value">{stats.known}</span>
		</div>
		<div class="metric-item">
			<span class="metric-label">{$_("flow.summaryRepeated")}</span>
			<span class="metric-value">{stats.repeated}</span>
		</div>
		<div class="metric-item">
			<span class="metric-label">{$_("flow.summaryAccuracy")}</span>
			<span class="metric-value">{accuracy}%</span>
		</div>
	</div>

	<div class="summary-actions">
		<button
			type="button"
			class="summary-btn secondary"
			onclick={onExtend}
			data-testid="flow-extend-btn"
		>
			{isTimerEnabled ? $_("flow.extendFiveMin") : $_("flow.continueSession")}
		</button>
		<button
			type="button"
			class="summary-btn primary"
			onclick={onRestart}
			data-testid="flow-restart-btn"
		>
			<RotateCcw size={16} />
			<span>{$_("flow.restart")}</span>
		</button>
		<button
			type="button"
			class="summary-btn secondary full-span"
			onclick={onChangeTopic}
			data-testid="flow-change-topic-btn"
		>
			<SlidersHorizontal size={16} />
			<span>{$_("flow.changeTopic")}</span>
		</button>
	</div>
</section>

<style>
	.summary-card {
		width: 100%;
		background: var(--card-bg);
		color: var(--text-on-card);
		border: 1px solid var(--card-border);
		border-radius: 24px;
		padding: 1.5rem 1.25rem;
		box-shadow: var(--shadow-md);
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
		text-align: center;
	}

	.summary-header {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
	}

	.trophy-badge {
		width: 52px;
		height: 52px;
		border-radius: 16px;
		background: var(--status-success-solid);
		color: var(--text-on-accent);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.summary-title {
		margin: 0;
		font-size: 1.35rem;
		font-weight: 800;
		color: var(--text-primary);
	}

	.elapsed-pill {
		margin: 0;
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.25rem 0.7rem;
		border-radius: 999px;
		background: var(--bg-secondary);
		color: var(--text-secondary);
		border: 1px solid var(--border);
		font-size: 0.85rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.metrics-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.75rem;
	}

	.metric-item {
		background: var(--bg-secondary);
		color: var(--text-primary);
		border: 1px solid var(--border);
		border-radius: 16px;
		padding: 0.75rem;
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	.metric-label {
		font-size: 0.78rem;
		color: var(--text-secondary);
		font-weight: 600;
	}

	.metric-value {
		font-size: 1.35rem;
		font-weight: 800;
		font-variant-numeric: tabular-nums;
		color: var(--text-primary);
	}

	.summary-actions {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.65rem;
	}

	.summary-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.45rem;
		padding: 0.85rem 0.75rem;
		border-radius: 14px;
		font-size: 0.92rem;
		font-weight: 700;
		cursor: pointer;
		transition: var(--hover-transition);
	}

	.summary-btn:hover {
		transform: scale(var(--hover-scale));
	}

	.summary-btn.primary {
		background: var(--status-success-solid);
		color: var(--text-on-accent);
		border: none;
	}

	.summary-btn.secondary {
		background: var(--bg-secondary);
		color: var(--text-primary);
		border: 1px solid var(--border);
	}

	.full-span {
		grid-column: 1 / -1;
	}

	@container (max-width: 360px) {
		.summary-card {
			padding: 1.1rem 0.95rem;
		}
	}
</style>
