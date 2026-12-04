<script lang="ts">
	import { _ } from "svelte-i18n";
	import { ALL_TOPICS } from "#lib/types/index.ts";
	import { APP_ICONS, type AppIconId } from "#lib/config/icons.ts";
	import { Check } from "@lucide/svelte";

	interface Props {
		selectedIds: string[];
		onselect: (topicId: string) => void;
	}

	let { selectedIds, onselect }: Props = $props();
</script>

<div class="grid topics-grid safe-scale-grid" data-testid="topic-list">
	{#each ALL_TOPICS as topic (topic.id)}
		{@const Icon = APP_ICONS[topic.icon as AppIconId]}
		<button
			class="item topic-item"
			class:selected={selectedIds.includes(topic.id)}
			onclick={() => onselect(topic.id)}
			data-testid="topic-item-{topic.id}"
		>
			<span class="item-icon">
				{#if Icon}
					<Icon size={24} />
				{:else}
					?
				{/if}
			</span>
			<span class="item-title">{$_(`topics.${topic.id}`)}</span>

			<div class="check-indicator">
				{#if selectedIds.includes(topic.id)}
					<Check size={16} />
				{/if}
			</div>
		</button>
	{/each}
</div>

<style>
	.grid {
		display: grid;
		gap: 0.75rem;
	}

	.topics-grid {
		/* min(): гола довжина в minmax тримає колонку 240px навіть у вужчому
		   контейнері. Поріг переносу лишається той самий. */
		grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
	}

	.item {
		display: flex;
		align-items: center;
		padding: 0.75rem 1rem;
		background: var(--card-bg);
		border: 2px solid var(--card-border);
		border-radius: 16px;
		cursor: pointer;
		transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
		min-height: 72px;
		gap: 0.75rem;
		text-align: left;
		position: relative;
	}

	.check-indicator {
		width: 20px;
		height: 20px;
		border-radius: 50%;
		border: 2px solid var(--card-border);
		display: flex;
		align-items: center;
		justify-content: center;
		color: transparent;
		transition: all 0.2s;
		flex-shrink: 0;
	}

	.item.selected .check-indicator {
		background: var(--accent);
		border-color: var(--accent);
		color: white;
	}

	.item:hover {
		border-color: var(--card-hover-border);
		transform: scale(var(--hover-scale));
		box-shadow: 0 8px 20px rgba(0, 0, 0, 0.2);
		z-index: 2;
	}

	.item:active {
		transform: scale(var(--active-scale));
	}

	.item.selected {
		background: var(--selected-bg);
		border-color: var(--selected-border);
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
	}

	.item-icon {
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--accent);
		flex-shrink: 0;
	}

	.item-title {
		font-size: 1rem;
		font-weight: 700;
		color: var(--text-primary);
		line-height: 1.25;
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
	}
</style>
