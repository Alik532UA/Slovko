<script lang="ts">
	import { _ } from "svelte-i18n";
	import { RefreshCw, ShieldCheck, AlertTriangle } from "@lucide/svelte";
	import { applyUpdate, skipUpdate } from "#lib/services/versionService.ts";
	import { versionStore } from "#lib/controllers/VersionStore.svelte.ts";
	import { logService } from "#lib/services/logService.svelte.ts";
	import { fade, scale } from "svelte/transition";
	import { onMount } from "svelte";

	interface Props {
		version: string; // Server version
	}
	let { version }: Props = $props();
	let isUpdating = $state(false);
	let updateStatus = $state("");
	let progress = $state(0);

	onMount(() => {
		logService.log("version", "UpdateNotification mounted on screen.");
	});

	async function handleUpdate() {
		logService.log("version", "User clicked 'Update' button.");
		if (isUpdating) return;
		isUpdating = true;
		updateStatus = $_("updateNotification.progressRemoving");
		progress = 20;
		await applyUpdate(version, (step) => {
			if (step === "sw") {
				updateStatus = $_("updateNotification.progressCache");
				progress = 50;
			} else if (step === "cache") {
				updateStatus = $_("updateNotification.progressReload");
				progress = 90;
			}
		});
	}

	/** Ручна відмова — переносить на 5 днів */
	function handlePostpone() {
		logService.log(
			"version",
			"User manually postponed the update (5-day delay activated).",
		);
		skipUpdate();
	}

	/** Тимчасове закриття — з'явиться знову при наступному релоаді */
	function handleDismiss() {
		logService.log(
			"version",
			"Update notification dismissed temporarily (session-only).",
		);
		versionStore.setUpdate(false);
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === "Escape") {
			handleDismiss();
		}
	}
</script>

<!--
	Тло — НЕ кнопка: див. розгорнуте обґрунтування в `ui/BaseModal.svelte`.
	Коротко: роль віджета на елементі з фокусованими нащадками дає порушення
	axe `nested-interactive`, оголошення цілого вікна як «Закрити, кнопка» й
	зайву мертву зупинку табуляції. Escape лишається на цьому ж елементі —
	він ловить подію, що спливає від справжніх кнопок усередині.
-->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="modal-backdrop"
	transition:fade={{ duration: 200 }}
	onclick={handleDismiss}
	onkeydown={handleKeydown}
	data-testid="update-notification-backdrop"
>
	<!--
		Обґрунтування: єдине призначення цього `onclick` — `stopPropagation`, щоб
		клік ВНУТРІШНЬОЮ частиною вікна не дійшов до тла й не закрив його. Це не
		дія, а щит; клавіатурного еквівалента в нього немає й бути не може, бо
		клавіатура не має чого «промахнутися». Усе, що вікно вміє, лежить у двох
		справжніх `<button>` унизу, а закривається воно з клавіатури Escape.
	-->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div
		class="modal"
		transition:scale={{ duration: 300, start: 0.9 }}
		onclick={(e) => e.stopPropagation()}
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		data-testid="update-notification-modal"
	>
		<div class="content">
			<div class="header" data-testid="update-notification-header">
				<AlertTriangle
					size={48}
					class="warning-icon"
					data-testid="update-notification-icon"
				/>
				<div class="message">
					<span class="text" data-testid="update-notification-title"
						>{$_("updateNotification.message")}</span
					>
					<div
						class="version-info"
						data-testid="update-notification-versions-text"
					>
						<span class="version-tag">
							{$_("updateNotification.yourVersion")}:
							<b>{versionStore.currentVersion || "???"}</b>
						</span>
						<span class="version-tag">
							{$_("updateNotification.availableVersion")}: <b>{version}</b>
						</span>
					</div>
				</div>
			</div>

			<p class="warning-text" data-testid="update-notification-warning">
				{$_("updateNotification.warning")}
			</p>

			<div class="actions">
				<button
					class="update-btn full"
					onclick={handleUpdate}
					disabled={isUpdating}
					data-testid="apply-update-btn"
				>
					{#if isUpdating}
						<div class="spinner"></div>
					{:else}
						<RefreshCw size={20} />
					{/if}
					{$_("updateNotification.button")}
				</button>

				{#if isUpdating}
					<div class="progress-container" data-testid="update-progress">
						<div class="progress-bar" style="width: {progress}%"></div>
					</div>
					<span class="progress-status">{updateStatus}</span>
				{/if}

				<button
					class="update-btn outline"
					onclick={handlePostpone}
					disabled={isUpdating}
					data-testid="skip-update-btn"
				>
					<ShieldCheck size={20} />
					{$_("updateNotification.buttonSkip")}
				</button>
			</div>
		</div>
	</div>
</div>

<style>
	.modal-backdrop {
		position: fixed;
		inset: 0;
		z-index: 10002;
		background: var(--backdrop-bg);
		backdrop-filter: blur(12px);
		display: flex;
		justify-content: center;
		align-items: flex-start;
		padding: 2rem 1rem;
		overflow-y: auto;
		transition: background-color 0.3s ease;
	}

	.modal {
		background: transparent;
		max-width: 480px;
		width: 100%;
		position: relative;
		color: var(--text-primary);
		margin: auto 0;
	}

	.content {
		text-align: center;
		display: flex;
		flex-direction: column;
		gap: 2rem;
		padding: 1rem;
	}

	.header {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		align-items: center;
	}

	.message {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.text {
		font-weight: 800;
		font-size: 1.8rem;
		color: var(--text-primary);
		line-height: 1.1;
	}

	.version-info {
		display: flex;
		gap: 1.5rem;
		justify-content: center;
	}

	.version-tag {
		font-size: 0.9rem;
		color: var(--text-secondary);
	}

	.version-tag b {
		color: var(--text-primary);
		font-family: monospace;
	}

	:global(.warning-icon) {
		color: #ff9800;
	}

	.warning-text {
		font-size: 1.1rem;
		line-height: 1.5;
		color: var(--text-primary);
		margin: 0;
		opacity: 0.9;
	}

	.actions {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		align-items: center;
		width: 100%;
	}

	.update-btn {
		padding: 1rem 2rem;
		border-radius: 16px;
		font-weight: 700;
		font-size: 1.1rem;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.8rem;
		transition: var(--hover-transition);
		cursor: pointer;
		width: 100%;
		max-width: 360px;
		border: 2px solid transparent;
	}

	.update-btn.full {
		background: var(--accent);
		color: white;
		box-shadow: 0 4px 15px rgba(58, 143, 214, 0.3);
	}

	.update-btn.outline {
		background: transparent;
		border-color: var(--border);
		color: var(--text-primary);
	}

	.update-btn:hover:not(:disabled) {
		transform: scale(var(--hover-scale));
	}

	.update-btn.full:hover:not(:disabled) {
		background: var(--accent-hover);
		box-shadow: 0 6px 20px rgba(58, 143, 214, 0.4);
	}

	.update-btn.outline:hover:not(:disabled) {
		background: rgba(255, 255, 255, 0.05);
		border-color: var(--text-secondary);
	}

	.update-btn:active:not(:disabled) {
		transform: scale(var(--active-scale));
	}

	.update-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.spinner {
		width: 20px;
		height: 20px;
		border: 2px solid rgba(255, 255, 255, 0.3);
		border-top-color: white;
		border-radius: 50%;
		animation: spin 1s linear infinite;
	}

	.progress-container {
		width: 100%;
		max-width: 360px;
		height: 6px;
		background: var(--border, rgba(255, 255, 255, 0.1));
		border-radius: 3px;
		overflow: hidden;
	}

	.progress-bar {
		height: 100%;
		background: var(--accent);
		border-radius: 3px;
		transition: width 0.4s ease;
	}

	.progress-status {
		font-size: 0.85rem;
		color: var(--text-secondary);
		animation: pulse 1.5s ease-in-out infinite;
	}

	@keyframes pulse {
		0%,
		100% {
			opacity: 0.7;
		}
		50% {
			opacity: 1;
		}
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (max-width: 480px) {
		.text {
			font-size: 1.5rem;
		}
		.version-info {
			flex-direction: column;
			gap: 4px;
		}
	}
</style>
