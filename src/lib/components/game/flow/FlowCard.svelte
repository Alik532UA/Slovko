<script lang="ts">
	import { _ } from "svelte-i18n";
	import { fade } from "svelte/transition";
	import { Bookmark, Check, EyeOff, RotateCcw, Volume2 } from "@lucide/svelte";
	import { speakText } from "#lib/services/speechService.ts";
	import { LANGUAGE_NAMES } from "#lib/types/index.ts";
	import type { FlowCardInstance } from "#lib/services/flow/flowPackSchema.ts";

	interface Props {
		card: FlowCardInstance;
		isRevealed: boolean;
		hideGrammarBeforeReveal: boolean;
		isSavedExtra: boolean;
		onreveal: () => void;
		onrepeat: () => void;
		onknow: () => void;
		onsaveextra: () => void;
	}

	let {
		card,
		isRevealed,
		hideGrammarBeforeReveal,
		isSavedExtra,
		onreveal,
		onrepeat,
		onknow,
		onsaveextra,
	}: Props = $props();

	const showMaskedGrammar = $derived(
		Boolean(card.item.tenseId) && hideGrammarBeforeReveal && !isRevealed,
	);

	const grammarLabel = $derived.by(() => {
		if (!card.item.tenseId) return "";
		const tense = $_(`tenses.${card.item.tenseId}`);
		return card.item.form
			? `${tense} · ${$_(`tenses.forms.${card.item.form}`)}`
			: tense;
	});
</script>

<article class="flow-card" data-testid="flow-card">
	<header class="card-header">
		<div class="lang-cluster">
			<span class="lang-badge">{card.promptLanguage.toUpperCase()}</span>
			<button
				type="button"
				class="icon-btn"
				onclick={() => speakText(card.promptText, card.promptLanguage)}
				aria-label={$_("common.listen")}
				title={$_("common.listen")}
				data-testid="flow-speak-prompt-btn"
			>
				<Volume2 size={17} />
			</button>
		</div>

		<div class="badges-cluster">
			{#if card.isRetry}
				<span class="retry-badge" data-testid="flow-retry-badge"
					>{$_("flow.retryBadge")}</span
				>
			{/if}
			{#if card.item.tenseId}
				<span
					class="grammar-badge"
					class:masked={showMaskedGrammar}
					data-testid="flow-grammar-badge"
				>
					{#if showMaskedGrammar}
						<EyeOff size={13} />
						<span>{$_("flow.guessTense")}</span>
					{:else}
						{grammarLabel}
					{/if}
				</span>
			{/if}
		</div>
	</header>

	<div class="card-body">
		<p class="prompt-text" data-testid="flow-prompt-text">{card.promptText}</p>

		{#if !isRevealed}
			<div class="prompt-stage" in:fade={{ duration: 150 }}>
				<p class="visualize-hint" data-testid="flow-visualize-hint">
					{$_("flow.visualizeHint", {
						values: { lang: LANGUAGE_NAMES[card.answerLanguage] },
					})}
				</p>
				<button
					type="button"
					class="reveal-btn"
					onclick={onreveal}
					data-testid="flow-reveal-btn"
				>
					{$_("flow.showAnswer")}
				</button>
			</div>
		{:else}
			<div class="answer-stage" in:fade={{ duration: 180 }}>
				<div class="divider"></div>
				<div class="answer-header">
					<span class="lang-badge">{card.answerLanguage.toUpperCase()}</span>
					<div class="answer-actions">
						<button
							type="button"
							class="icon-btn"
							onclick={() => speakText(card.answerText, card.answerLanguage)}
							aria-label={$_("common.listen")}
							title={$_("common.listen")}
							data-testid="flow-speak-answer-btn"
						>
							<Volume2 size={17} />
						</button>
						<button
							type="button"
							class="icon-btn"
							class:saved={isSavedExtra}
							onclick={onsaveextra}
							aria-label={$_("a11y.flowSaveExtra")}
							aria-pressed={isSavedExtra}
							title={$_("a11y.flowSaveExtra")}
							data-testid="flow-save-extra-btn"
						>
							<Bookmark size={17} />
						</button>
					</div>
				</div>

				<p class="answer-text" data-testid="flow-answer-text">
					{card.answerText}
				</p>

				<div class="verdict-row">
					<button
						type="button"
						class="verdict-btn repeat-btn"
						onclick={onrepeat}
						data-testid="flow-repeat-btn"
					>
						<RotateCcw size={18} />
						<span>{$_("flow.repeat")}</span>
					</button>
					<button
						type="button"
						class="verdict-btn know-btn"
						onclick={onknow}
						data-testid="flow-know-btn"
					>
						<Check size={18} />
						<span>{$_("flow.know")}</span>
					</button>
				</div>
			</div>
		{/if}
	</div>
</article>

<style>
	.flow-card {
		width: 100%;
		background: var(--card-bg);
		color: var(--text-on-card);
		border: 1px solid var(--card-border);
		border-radius: 24px;
		padding: 1.25rem;
		box-shadow: var(--shadow-md);
		display: flex;
		flex-direction: column;
		gap: 1.1rem;
	}
	.card-header,
	.answer-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.lang-cluster,
	.badges-cluster,
	.answer-actions {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
	}
	.lang-badge {
		display: inline-flex;
		align-items: center;
		padding: 0.2rem 0.55rem;
		border-radius: 8px;
		background: var(--bg-secondary);
		color: var(--text-secondary);
		border: 1px solid var(--border);
		font-size: 0.72rem;
		font-weight: 800;
		letter-spacing: 0.04em;
	}
	.icon-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		border-radius: 10px;
		border: 1px solid var(--border);
		background: var(--bg-secondary);
		color: var(--text-primary);
		cursor: pointer;
		transition: var(--hover-transition);
	}
	.icon-btn:hover {
		border-color: var(--card-hover-border);
		transform: scale(1.05);
	}
	.icon-btn.saved {
		background: var(--selected-bg);
		border-color: var(--accent);
	}
	.grammar-badge,
	.retry-badge {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.25rem 0.6rem;
		border-radius: 999px;
		font-size: 0.75rem;
		font-weight: 600;
	}
	.grammar-badge {
		background: var(--bg-secondary);
		color: var(--text-secondary);
		border: 1px solid var(--border);
	}
	.grammar-badge.masked {
		color: var(--text-primary);
	}
	.retry-badge {
		background: var(--status-warning-bg);
		color: var(--text-primary);
		border: 1px solid var(--status-warning);
	}
	.card-body {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		text-align: center;
	}
	.prompt-text {
		margin: 0.35rem 0 0;
		font-size: clamp(1.25rem, 4.8cqi, 1.75rem);
		font-weight: 700;
		line-height: 1.35;
		text-wrap: balance;
		color: var(--text-primary);
	}
	.prompt-stage,
	.answer-stage {
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}
	.prompt-stage {
		align-items: center;
	}
	.visualize-hint {
		margin: 0;
		font-size: 0.9rem;
		color: var(--text-secondary);
	}
	.reveal-btn {
		width: 100%;
		padding: 0.95rem 1.25rem;
		border-radius: 16px;
		border: none;
		background: var(--accent-hover);
		color: var(--text-on-accent);
		font-size: 1rem;
		font-weight: 700;
		cursor: pointer;
		transition: var(--hover-transition);
	}
	.reveal-btn:hover {
		transform: scale(var(--hover-scale));
		box-shadow: var(--shadow-sm);
	}
	.divider {
		height: 1px;
		background: var(--border);
		width: 100%;
	}
	.answer-text {
		margin: 0;
		font-size: clamp(1.15rem, 4.4cqi, 1.55rem);
		font-weight: 600;
		line-height: 1.35;
		text-wrap: balance;
		color: var(--text-primary);
	}
	.verdict-row {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.75rem;
		margin-top: 0.25rem;
	}
	.verdict-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.45rem;
		padding: 0.9rem 0.75rem;
		border-radius: 14px;
		font-size: 0.95rem;
		font-weight: 700;
		cursor: pointer;
		transition: var(--hover-transition);
	}
	.verdict-btn:hover {
		transform: scale(var(--hover-scale));
	}
	.repeat-btn {
		background: var(--bg-secondary);
		color: var(--text-primary);
		border: 1px solid var(--border);
	}
	.know-btn {
		background: var(--status-success-solid);
		color: var(--text-on-accent);
		border: none;
	}
	@container (max-width: 360px) {
		.flow-card {
			padding: 1rem;
			border-radius: 20px;
			gap: 0.9rem;
		}
		.verdict-btn {
			padding: 0.8rem 0.5rem;
			font-size: 0.88rem;
		}
	}
</style>
