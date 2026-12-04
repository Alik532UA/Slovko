<script lang="ts">
	import { logService } from "#lib/services/logService.svelte.ts";
	import { _ } from "svelte-i18n";
	import {
		Bookmark,
		Copy,
		Plus,
		Settings2,
		Trash2,
		Upload,
	} from "@lucide/svelte";
	import { playlistStore } from "#lib/controllers/PlaylistStore.svelte.ts";
	import { notificationStore } from "#lib/controllers/NotificationStore.svelte.ts";
	import PlaylistModal from "../PlaylistModal.svelte";
	import { activateOnKey } from "#lib/services/keyboard.ts";
	import { PLAYLIST_ICONS_MAP, type AppIconId } from "#lib/config/icons.ts";
	import type { PlaylistId } from "#lib/types/index.ts";
	import { Check, Minus } from "@lucide/svelte";

	interface Props {
		selectedIds?: string[];
		onchange?: (id: string, action: "add" | "remove" | "clear") => void;
		onselect: (id: PlaylistId) => void;
	}

	let { selectedIds = [], onchange, onselect }: Props = $props();

	let showPlaylistModal = $state(false);
	let editingPlaylistId = $state<PlaylistId | undefined>(undefined);
	let showImportOptions = $state(false);

	function handleSelect(id: PlaylistId) {
		if (onchange) {
			const count = selectedIds.filter((sid) => sid === id).length;
			if (count === 0) onchange(id, "add");
			else onchange(id, "clear");
		} else {
			onselect(id);
		}
	}

	function openPlaylistModal(id?: PlaylistId) {
		editingPlaylistId = id;
		showPlaylistModal = true;
	}

	function deletePlaylist(id: PlaylistId, e: MouseEvent) {
		e.stopPropagation();
		if (confirm($_("playlists.confirmDelete"))) {
			playlistStore.deletePlaylist(id);
		}
	}

	async function handleImport(e: Event) {
		const file = (e.target as HTMLInputElement).files?.[0];
		if (!file) return;

		const text = await file.text();
		try {
			const p = playlistStore.importFromData(text);
			if (p) {
				showImportOptions = false;
				notificationStore.success($_("playlists.importSuccess"));
			} else {
				notificationStore.error($_("playlists.importInvalidFormat"));
			}
		} catch (err) {
			logService.error("debug", "Import failed", err);
			notificationStore.error($_("playlists.importError"));
		}
		(e.target as HTMLInputElement).value = "";
	}

	async function importFromClipboard() {
		try {
			const text = await navigator.clipboard.readText();
			if (!text) {
				notificationStore.warning($_("playlists.clipboardEmpty"));
				return;
			}

			const p = playlistStore.importFromData(text);
			if (p) {
				showImportOptions = false;
				notificationStore.success($_("playlists.importSuccess"));
			} else {
				notificationStore.error($_("playlists.importInvalidFormat"));
			}
		} catch (err) {
			logService.error("debug", "Clipboard access failed", err);
			notificationStore.error($_("playlists.clipboardError"));
		}
	}
</script>

<div class="grid topics-grid safe-scale-grid" data-testid="playlist-list">
	<!-- System Playlists -->
	{#each [playlistStore.systemPlaylists.favorites, playlistStore.systemPlaylists.mistakes, playlistStore.systemPlaylists.extra] as p (p.id)}
		{@const Icon =
			PLAYLIST_ICONS_MAP[
				p.id === "mistakes"
					? "RotateCcw"
					: p.id === "favorites"
						? "Heart"
						: "Bookmark"
			]}
		{@const count = selectedIds.filter((sid) => sid === p.id).length}
		<div class="playlist-wrapper">
			<div
				class="item topic-item {p.id}"
				class:selected={count > 0}
				onclick={() => handleSelect(p.id)}
				onkeydown={activateOnKey(() => handleSelect(p.id))}
				role="button"
				tabindex="0"
				data-testid="playlist-card-{p.id}"
			>
				<div class="check-indicator">
					{#if count > 0}
						<Check size={14} />
					{/if}
				</div>
				<span class="item-icon">
					{#if Icon}<Icon size={24} />{/if}
				</span>
				<div class="item-info">
					<span class="item-title" data-testid="playlist-title-{p.id}"
						>{$_(p.name)}</span
					>
					<span class="word-count" data-testid="playlist-count-{p.id}"
						>{$_("playlists.wordsCount", {
							values: { count: p.words.length },
						})}</span
					>
				</div>
				<div class="actions">
					<button
						class="action-btn"
						onclick={(e) => {
							e.stopPropagation();
							openPlaylistModal(p.id);
						}}
						title={$_("common.edit")}
						data-testid="playlist-edit-btn-{p.id}"
					>
						<Settings2 size={18} />
					</button>
				</div>
			</div>
			{#if count > 0 && onchange}
				<div
					class="multiplier-controls"
					onclick={(e) => e.stopPropagation()}
					role="presentation"
				>
					<button
						class="ctrl-btn"
						aria-label={$_("common.decrease")}
						onclick={() => onchange(p.id, "remove")}
					>
						<Minus size={14} />
					</button>
					<span class="count-badge">x{count}</span>
					<button
						class="ctrl-btn"
						aria-label={$_("common.increase")}
						onclick={() => onchange(p.id, "add")}
						disabled={count >= 5}
					>
						<Plus size={14} />
					</button>
				</div>
			{/if}
		</div>
	{/each}

	<!-- Custom Playlists -->
	{#each playlistStore.customPlaylists as p (p.id)}
		{@const Icon =
			PLAYLIST_ICONS_MAP[(p.icon as AppIconId) || "Bookmark"] || Bookmark}
		{@const count = selectedIds.filter((sid) => sid === p.id).length}
		<div class="playlist-wrapper">
			<div
				class="item topic-item custom-playlist"
				style="border-color: {p.color}"
				class:selected={count > 0}
				onclick={() => handleSelect(p.id)}
				onkeydown={activateOnKey(() => handleSelect(p.id))}
				role="button"
				tabindex="0"
				data-testid="playlist-custom-badge-{p.id}"
			>
				<div class="check-indicator">
					{#if count > 0}
						<Check size={14} />
					{/if}
				</div>
				<span class="item-icon" style="color: {p.color}">
					<Icon size={24} />
				</span>
				<div class="item-info">
					<span class="item-title" data-testid="playlist-custom-title-{p.id}"
						>{p.name}</span
					>
					<span class="word-count" data-testid="playlist-custom-count-{p.id}"
						>{$_("playlists.wordsCount", {
							values: { count: p.words.length },
						})}</span
					>
				</div>
				<div class="actions">
					<button
						class="action-btn"
						onclick={(e) => {
							e.stopPropagation();
							openPlaylistModal(p.id);
						}}
						aria-label={$_("common.edit")}
						data-testid="playlist-edit-btn-{p.id}"
					>
						<Settings2 size={18} />
					</button>
					<button
						class="action-btn danger"
						onclick={(e) => deletePlaylist(p.id, e)}
						aria-label={$_("a11y.delete")}
						data-testid="playlist-delete-btn-{p.id}"
					>
						<Trash2 size={18} />
					</button>
				</div>
			</div>
			{#if count > 0 && onchange}
				<div
					class="multiplier-controls"
					onclick={(e) => e.stopPropagation()}
					role="presentation"
				>
					<button
						class="ctrl-btn"
						aria-label={$_("common.decrease")}
						onclick={() => onchange(p.id, "remove")}
					>
						<Minus size={14} />
					</button>
					<span class="count-badge">x{count}</span>
					<button
						class="ctrl-btn"
						aria-label={$_("common.increase")}
						onclick={() => onchange(p.id, "add")}
						disabled={count >= 5}
					>
						<Plus size={14} />
					</button>
				</div>
			{/if}
		</div>
	{/each}

	<!-- Create New & Import -->
	<div class="playlist-controls">
		<div
			class="item topic-item add-playlist"
			onclick={() => openPlaylistModal()}
			onkeydown={activateOnKey(() => openPlaylistModal())}
			role="button"
			tabindex="0"
			data-testid="playlist-create-new-btn"
		>
			<Plus size={24} />
			<span>{$_("playlists.createNew")}</span>
		</div>

		{#if !showImportOptions}
			<div
				class="item topic-item import-playlist"
				data-testid="playlist-import-btn"
				onclick={() => (showImportOptions = true)}
				onkeydown={activateOnKey(() => (showImportOptions = true))}
				role="button"
				tabindex="0"
			>
				<Upload size={24} />
				<span>{$_("playlists.import")}</span>
			</div>
		{:else}
			<div class="import-choice-container" data-testid="playlist-io-section">
				<label
					class="item topic-item import-choice-btn"
					data-testid="playlist-import-file-btn"
				>
					<Upload size={20} />
					<span>{$_("playlists.importFile")}</span>
					<input
						type="file"
						accept=".json,.txt"
						onchange={handleImport}
						class="sr-only"
						data-testid="playlist-import-input"
					/>
				</label>
				<div
					class="item topic-item import-choice-btn"
					onclick={importFromClipboard}
					onkeydown={activateOnKey(importFromClipboard)}
					role="button"
					tabindex="0"
					data-testid="playlist-import-clipboard-btn"
				>
					<Copy size={20} />
					<span>{$_("playlists.importClipboard")}</span>
				</div>
				<div
					class="cancel-import"
					onclick={() => (showImportOptions = false)}
					onkeydown={activateOnKey(() => (showImportOptions = false))}
					role="button"
					tabindex="0"
					data-testid="playlist-import-cancel-btn"
				>
					<Plus size={18} style="transform: rotate(45deg)" />
				</div>
			</div>
		{/if}
	</div>
</div>

{#if showPlaylistModal}
	<PlaylistModal
		playlistId={editingPlaylistId}
		onclose={() => (showPlaylistModal = false)}
	/>
{/if}

<style>
	.grid {
		display: grid;
		gap: 0.75rem;
	}

	.topics-grid {
		/* min(), бо гола довжина в minmax — це підлога, а не поріг: колонка
		   лишається 240px і тоді, коли контейнер вужчий, і картка розпирає
		   сторінку. З min() 240px лишається порогом переносу. */
		grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
	}

	.playlist-wrapper {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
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
		position: absolute;
		top: -8px;
		right: -8px;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		border: 2px solid var(--card-border);
		display: flex;
		align-items: center;
		justify-content: center;
		color: transparent;
		transition: all 0.2s;
		background: var(--card-bg);
		z-index: 3;
	}

	.item.selected .check-indicator {
		background: var(--accent);
		border-color: var(--accent);
		color: white;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
	}

	.multiplier-controls {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		background: var(--card-bg);
		border: 1px solid var(--card-border);
		border-radius: 12px;
		padding: 0.25rem;
	}

	.ctrl-btn {
		background: var(--bg-primary);
		border: none;
		color: var(--text-secondary);
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		/*
		 * WCAG 2.2 SC 2.5.8: ціль не менша за 24x24 CSS-пікселі.
		 *
		 * `width: 24px` цього НЕ гарантував: кнопка стоїть у flex-рядку, а
		 * `flex-shrink` типово дорівнює 1, тож у вузькій картці ширина
		 * стискалася до 18px. Оголошене й фактичне розходилися мовчки — axe
		 * міряв 18x24 там, де в стилях стоїть 24x24.
		 */
		flex-shrink: 0;
		border-radius: 8px;
		transition: all 0.2s;
	}

	.ctrl-btn:hover:not(:disabled) {
		background: var(--accent);
		color: white;
	}

	.ctrl-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.count-badge {
		font-weight: 700;
		font-size: 0.9rem;
		color: var(--text-primary);
		min-width: 1.5rem;
		text-align: center;
	}

	.topic-item.favorites {
		border-color: var(--playlist-favorites-border);
	}
	.topic-item.mistakes {
		border-color: var(--playlist-mistakes-border);
	}
	.topic-item.extra {
		border-color: var(--playlist-extra-border);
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
		box-shadow: 0 0 0 2px var(--selected-border);
	}

	.item-icon {
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--accent);
		flex-shrink: 0;
	}

	.item-info {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
	}

	.item-title {
		font-size: 1rem;
		font-weight: 700;
		color: var(--text-primary);
		line-height: 1.25;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.word-count {
		font-size: 0.8rem;
		color: var(--text-secondary);
		opacity: 0.8;
	}

	.actions {
		display: flex;
		gap: 0.15rem;
		margin-left: auto;
	}

	.action-btn {
		padding: 0.35rem;
		border-radius: 10px;
		color: var(--text-secondary);
		background: rgba(255, 255, 255, 0.03);
		border: 1px solid transparent;
		transition: all 0.2s;
		cursor: pointer;
	}

	.action-btn:hover {
		background: rgba(255, 255, 255, 0.1);
		color: var(--text-primary);
	}

	.action-btn.danger:hover {
		color: var(--toast-error);
		background: rgba(239, 68, 68, 0.1);
	}

	.playlist-controls {
		display: contents;
	}

	.import-choice-container {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}

	.import-choice-btn {
		flex: 1;
		padding: 0.5rem 0.75rem;
		min-height: 72px;
		font-size: 0.9rem;
		border-style: dashed;
		background: rgba(255, 255, 255, 0.05);
	}

	.cancel-import {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		border-radius: 50%;
		background: rgba(255, 255, 255, 0.1);
		cursor: pointer;
		transition: all 0.2s;
		flex-shrink: 0;
	}

	.cancel-import:hover {
		background: rgba(255, 255, 255, 0.2);
		color: var(--toast-error);
	}

	.add-playlist,
	.import-playlist {
		border-style: dashed;
		opacity: 0.7;
		background: rgba(255, 255, 255, 0.02);
		font-weight: 600;
		justify-content: center;
	}

	.add-playlist:hover,
	.import-playlist:hover {
		opacity: 1;
		border-color: var(--accent);
		color: var(--accent);
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		border: 0;
	}
</style>
