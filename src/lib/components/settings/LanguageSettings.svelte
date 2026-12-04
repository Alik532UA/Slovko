<script lang="ts">
	/**
	 * LanguageSettings — Налаштування мов
	 * Красиве вікно з прапорами
	 */
	import { _ } from "svelte-i18n";
	import { Speech, Captions, Settings } from "@lucide/svelte";
	import { settingsStore } from "#lib/controllers/SettingsStore.svelte.ts";
	import { logService } from "#lib/services/logService.svelte.ts";
	import VoiceSelectionModal from "./VoiceSelectionModal.svelte";
	import { setInterfaceLanguage, LANGUAGES } from "#lib/i18n/init.ts";
	import { LANGUAGE_NAMES, type Language } from "#lib/types/index.ts";
	import { asset } from "$app/paths";
	import { onDestroy } from "svelte";
	import { fade } from "svelte/transition";

	interface Props {
		onclose: () => void;
	}

	let { onclose }: Props = $props();
	let pressTimer: ReturnType<typeof setTimeout> | null = null;
	let isLongPress = false;
	let showVoiceSelection = $state(false);

	onDestroy(() => {
		if (pressTimer) {
			clearTimeout(pressTimer);
		}
	});

	function handleInterfaceLanguage(lang: Language) {
		settingsStore.setInterfaceLanguage(lang);
		setInterfaceLanguage(lang);
	}

	let currentSide = $state<"source" | "target" | null>(null);

	async function handlePointerDown(e: PointerEvent, side: "source" | "target") {
		if (showVoiceSelection) return; // Ігноруємо, якщо модалка вже відкрита

		logService.log("settings", "PointerDown", {
			side,
			pointerType: e.pointerType,
		});
		if (e.button !== 0 && e.pointerType === "mouse") return;

		isLongPress = false;
		currentSide = side;

		if (pressTimer) clearTimeout(pressTimer);

		pressTimer = setTimeout(() => {
			if (showVoiceSelection) return;
			logService.log("settings", "LongPress triggered", { side });
			isLongPress = true;

			// Повна ізоляція від поточного тач-циклу
			setTimeout(() => {
				showVoiceSelection = true;
			}, 10);

			pressTimer = null;
		}, 600);
	}

	function openVoiceSelection(side: "source" | "target") {
		currentSide = side;
		showVoiceSelection = true;
	}

	function handleContextMenu(e: MouseEvent, side: "source" | "target") {
		if (showVoiceSelection) return;
		logService.log("settings", "ContextMenu triggered", { side });
		e.preventDefault();
		e.stopPropagation();
		currentSide = side;
		showVoiceSelection = true;
	}

	function handlePointerUp() {
		logService.log("settings", "PointerUp", {
			isLongPress,
			showVoiceSelection,
		});

		if (pressTimer) {
			clearTimeout(pressTimer);
			pressTimer = null;
		}

		// Якщо ми вже в процесі відкриття модалки вибору голосу — нічого не робимо
		if (showVoiceSelection) {
			return;
		}

		if (!isLongPress && currentSide) {
			logService.log("settings", "Simple click - toggling pronunciation", {
				currentSide,
			});
			try {
				if (currentSide === "source") {
					settingsStore.togglePronunciationSource();
				} else {
					settingsStore.togglePronunciationTarget();
				}
			} catch (err) {
				logService.error("settings", "Toggle pronunciation error", err);
			}
		}

		// Скидаємо стани тільки якщо модалка не відкрилася
		if (!showVoiceSelection) {
			currentSide = null;
			isLongPress = false;
		}
	}

	function handlePointerCancel() {
		logService.log("settings", "PointerCancel");
		if (pressTimer) {
			clearTimeout(pressTimer);
			pressTimer = null;
		}
		if (!showVoiceSelection) {
			currentSide = null;
		}
		isLongPress = false;
	}

	function handlePointerLeave() {
		if (pressTimer) {
			clearTimeout(pressTimer);
			pressTimer = null;
		}
		// On mobile, leave can happen during press, don't reset if we are waiting for long press
		if (!isLongPress && !showVoiceSelection) {
			currentSide = null;
		}
	}

	function handleBackdropClick(e: MouseEvent) {
		if (e.target === e.currentTarget) {
			onclose();
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === "Escape") {
			onclose();
		}
	}
</script>

{#if showVoiceSelection}
	<VoiceSelectionModal
		onclose={() => (showVoiceSelection = false)}
		language={currentSide === "source"
			? settingsStore.value.sourceLanguage
			: settingsStore.value.targetLanguage}
	/>
{/if}

<!--
	Тло — НЕ кнопка: див. розгорнуте обґрунтування в `ui/BaseModal.svelte`.
	Коротко: роль віджета на елементі з фокусованими нащадками дає порушення
	axe `nested-interactive`, оголошення цілого вікна як «Закрити, кнопка» й
	зайву мертву зупинку табуляції. Escape лишається на цьому ж елементі —
	він ловить подію, що спливає від справжніх контролів усередині.
-->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="modal-backdrop"
	transition:fade={{ duration: 200 }}
	onclick={handleBackdropClick}
	onkeydown={handleKeydown}
>
	<div
		class="modal"
		data-testid="language-settings-modal"
		role="dialog"
		aria-modal="true"
		aria-label={$_("settings.languages")}
		tabindex="-1"
		onclick={(e) => e.stopPropagation()}
		onkeydown={(e) => e.stopPropagation()}
	>
		<div class="content">
			<!-- Мова інтерфейсу -->
			<section data-testid="interface-language-section">
				<h3>{$_("settings.interfaceLanguage")}</h3>
				<div
					class="flags-row"
					role="group"
					aria-label={$_("settings.interfaceLanguage")}
					data-testid="interface-flags-row"
				>
					{#each LANGUAGES as lang (lang)}
						<button
							type="button"
							class="flag-btn"
							class:selected={settingsStore.value.interfaceLanguage === lang}
							onclick={() => handleInterfaceLanguage(lang)}
							aria-label={LANGUAGE_NAMES[lang]}
							aria-pressed={settingsStore.value.interfaceLanguage === lang}
							data-testid="interface-lang-option-{lang}"
						>
							<img
								src={asset(`svg/flags/${lang}.svg`)}
								alt=""
								class="flag-img"
								loading="lazy"
								width="100%"
								height="100%"
							/>
						</button>
					{/each}
				</div>
			</section>

			<div class="separator" data-testid="settings-separator-container"></div>

			<!-- Мови карток -->
			<section data-testid="card-language-section">
				<div class="card-langs" data-testid="card-langs-container">
					<!-- З мови (Ліва колонка) -->
					<div class="lang-column" data-testid="source-lang-panel">
						<div class="column-header">
							<h4 class="column-title">
								{$_("settings.columnLeft")}
							</h4>
						</div>
						<div
							class="flags-column"
							role="group"
							aria-label={$_("settings.columnLeft")}
							data-testid="source-flags-panel"
						>
							{#each LANGUAGES as lang (lang)}
								<button
									type="button"
									class="flag-btn small"
									class:selected={settingsStore.value.sourceLanguage === lang}
									onclick={() => {
										const currentTarget = settingsStore.value.targetLanguage;
										const currentSource = settingsStore.value.sourceLanguage;
										if (lang === currentTarget) {
											// Swap logic
											settingsStore.setCardLanguages(lang, currentSource);
										} else {
											settingsStore.setCardLanguages(lang, currentTarget);
										}
										// Manual 'goto' removed to fix sync race condition
									}}
									aria-label={LANGUAGE_NAMES[lang]}
									aria-pressed={settingsStore.value.sourceLanguage === lang}
									data-testid="source-lang-option-{lang}"
								>
									<img
										src={asset(`svg/flags/${lang}.svg`)}
										alt=""
										class="flag-img"
										loading="lazy"
										width="100%"
										height="100%"
									/>
								</button>
							{/each}
						</div>

						<div
							class="controls-wrapper"
							data-testid="source-controls-container"
						>
							<!-- Transcription Toggle -->
							<button
								type="button"
								class="icon-btn small"
								class:active={settingsStore.value.showTranscriptionSource}
								onclick={() => settingsStore.toggleTranscriptionSource()}
								aria-label={$_("settings.transcription")}
								aria-pressed={settingsStore.value.showTranscriptionSource}
								data-testid="transcription-left-btn"
							>
								<Captions size={16} />
							</button>

							<!-- Pronunciation Toggle -->
							<button
								type="button"
								class="icon-btn small"
								class:active={settingsStore.value.enablePronunciationSource}
								onpointerdown={(e) => handlePointerDown(e, "source")}
								onpointerup={handlePointerUp}
								onpointercancel={handlePointerCancel}
								onpointerleave={handlePointerLeave}
								oncontextmenu={(e) => handleContextMenu(e, "source")}
								aria-label={$_("settings.pronunciation")}
								aria-pressed={settingsStore.value.enablePronunciationSource}
								aria-haspopup="dialog"
								data-testid="pronunciation-left-btn"
							>
								<Speech size={16} />
							</button>

							<!-- Voice Settings -->
							<button
								type="button"
								class="icon-btn small"
								onclick={() => openVoiceSelection("source")}
								aria-label={$_("settings.voiceSettings")}
								aria-haspopup="dialog"
								data-testid="voice-settings-left-btn"
							>
								<Settings size={16} />
							</button>
						</div>
					</div>

					<!-- На мову (Права колонка) -->
					<div class="lang-column" data-testid="target-lang-panel">
						<div class="column-header">
							<h4 class="column-title">
								{$_("settings.columnRight")}
							</h4>
						</div>

						<div
							class="flags-column"
							role="group"
							aria-label={$_("settings.columnRight")}
							data-testid="target-flags-panel"
						>
							{#each LANGUAGES as lang (lang)}
								<button
									type="button"
									class="flag-btn small"
									class:selected={settingsStore.value.targetLanguage === lang}
									onclick={() => {
										const currentSource = settingsStore.value.sourceLanguage;
										const currentTarget = settingsStore.value.targetLanguage;
										if (lang === currentSource) {
											// Swap logic
											settingsStore.setCardLanguages(currentTarget, lang);
										} else {
											settingsStore.setCardLanguages(currentSource, lang);
										}
										// Manual 'goto' removed to fix sync race condition
									}}
									aria-label={LANGUAGE_NAMES[lang]}
									aria-pressed={settingsStore.value.targetLanguage === lang}
									data-testid="target-lang-option-{lang}"
								>
									<img
										src={asset(`svg/flags/${lang}.svg`)}
										alt=""
										class="flag-img"
										loading="lazy"
										width="100%"
										height="100%"
									/>
								</button>
							{/each}
						</div>

						<div
							class="controls-wrapper"
							data-testid="target-controls-container"
						>
							<!-- Transcription Toggle -->
							<button
								type="button"
								class="icon-btn small"
								class:active={settingsStore.value.showTranscriptionTarget}
								onclick={() => settingsStore.toggleTranscriptionTarget()}
								aria-label={$_("settings.transcription")}
								aria-pressed={settingsStore.value.showTranscriptionTarget}
								data-testid="transcription-right-btn"
							>
								<Captions size={16} />
							</button>

							<!-- Pronunciation Toggle -->
							<button
								type="button"
								class="icon-btn small"
								class:active={settingsStore.value.enablePronunciationTarget}
								onpointerdown={(e) => handlePointerDown(e, "target")}
								onpointerup={handlePointerUp}
								onpointercancel={handlePointerCancel}
								onpointerleave={handlePointerLeave}
								oncontextmenu={(e) => handleContextMenu(e, "target")}
								aria-label={$_("settings.pronunciation")}
								aria-pressed={settingsStore.value.enablePronunciationTarget}
								aria-haspopup="dialog"
								data-testid="pronunciation-right-btn"
							>
								<Speech size={16} />
							</button>

							<!-- Voice Settings -->
							<button
								type="button"
								class="icon-btn small"
								onclick={() => openVoiceSelection("target")}
								aria-label={$_("settings.voiceSettings")}
								aria-haspopup="dialog"
								data-testid="voice-settings-right-btn"
							>
								<Settings size={16} />
							</button>
						</div>
					</div>
				</div>
			</section>

			<button
				type="button"
				class="confirm-btn"
				onclick={onclose}
				data-testid="confirm-language-settings-btn"
			>
				{$_("common.backToLearning")}
			</button>
		</div>
	</div>
</div>

<style>
	.modal-backdrop {
		position: fixed;
		inset: 0;
		z-index: 10002;
		background: var(--backdrop-bg);
		backdrop-filter: blur(var(--glass-blur));
		display: flex;
		flex-direction: column;
		/* justify-content: center; - Removed to fix scroll clipping */
		align-items: center;
		padding: 1.5rem 0;
		overflow-y: auto;
		/* Smooth transition for theme switch */
		transition: background 0.3s;
	}

	/* Light theme override for backdrop removed - now handled via var */

	.modal {
		background: transparent;
		max-width: 480px;
		width: 100%;
		position: relative;
		/* Ensure text color inherits correctly from body/theme */
		color: var(--text-primary);
		margin: auto;
		padding: 0 1.5rem;
	}

	.confirm-btn {
		margin-top: 1rem;
		padding: 0.8rem 2.5rem;
		font-size: 1.1rem;
		font-weight: 600;
		background: var(--accent);
		color: white;
		border: none;
		border-radius: 12px;
		cursor: pointer;
		transition: all var(--hover-transition);
		box-shadow: var(--shadow-sm);
	}

	.confirm-btn:hover {
		background: var(--accent-hover);
		transform: scale(var(--hover-scale));
		z-index: 2;
	}

	.confirm-btn:active {
		transform: scale(0.98);
	}

	.content {
		display: flex;
		flex-direction: column;
		gap: 2rem;
		align-items: center;
	}

	section {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		align-items: center;
		width: 100%;
	}

	h3 {
		margin: 0;
		font-size: 0.875rem;
		font-weight: 500;
		color: var(
			--text-primary
		); /* Changed to primary for better contrast on backdrop */
		text-align: center;
	}

	.flags-row {
		display: flex;
		gap: 1rem;
		justify-content: center;
		flex-wrap: wrap; /* Дозволити перенос прапорів */
		padding: 0.5rem;
	}

	.flags-column {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
		align-items: center;
		padding: 0.5rem;
	}

	.flag-btn {
		width: 64px;
		height: 42px;
		padding: 0;
		background: transparent;
		border: 3px solid transparent;
		border-radius: 10px;
		cursor: pointer;
		transition: all 0.2s ease;
		overflow: hidden;
		opacity: 0.6;
	}

	.flag-btn:hover:not(:disabled) {
		opacity: 1;
		transform: scale(1.08);
	}

	.flag-btn.selected {
		border-color: var(--selected-border);
		opacity: 1;
		box-shadow: 0 0 16px rgba(58, 143, 214, 0.5);
		transform: scale(1.3);
		z-index: 2;
	}

	.flag-btn.small {
		width: 56px;
		height: 36px;
		border-radius: 8px;
		border-width: 2px;
	}

	.flag-btn:disabled {
		opacity: 0.25;
		cursor: not-allowed;
	}

	.flag-img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		border-radius: 7px;
	}

	.flag-btn.small .flag-img {
		border-radius: 6px;
	}

	/*
	 * Дві колонки мов на вузькому екрані вилазили за край модалки на 28px.
	 *
	 * Причина не в самому рядку, а в тому, що поступитися не міг ніхто:
	 * `gap: 2rem` фіксований, у колонок не було `min-width: 0`, а підпис
	 * колонки мав `white-space: nowrap` — тобто задавав min-content ширину
	 * рівною повній фразі «мова карток що ліворуч». Флекс-елемент за
	 * замовчуванням не стискається менше за вміст, тож рядок просто ріс.
	 */
	.card-langs {
		display: flex;
		justify-content: center;
		gap: clamp(0.5rem, 4vw, 2rem);
		flex-wrap: wrap;
		width: 100%;
	}

	.lang-column {
		display: flex;
		flex-direction: column;
		align-items: center;
		/* Без цього `flex-wrap` вище нічого не дає: колонка все одно тримає
		   ширину свого вмісту. */
		min-width: 0;
	}

	.icon-btn {
		background: var(--icon-btn-bg);
		border: 1px solid var(--icon-btn-border);
		color: var(--icon-btn-text);
		padding: 0.5rem;
		border-radius: 12px;
		cursor: pointer;
		transition: all var(--hover-transition);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.icon-btn:hover {
		background: var(--icon-btn-border);
		transform: scale(var(--hover-scale));
		z-index: 2;
	}

	.icon-btn:active {
		transform: scale(0.95);
	}

	.icon-btn.active {
		background: var(--icon-btn-active-bg);
		color: var(--icon-btn-active-text);
		border-color: var(--icon-btn-active-bg);
		box-shadow: 0 0 12px rgba(0, 0, 0, 0.2);
	}

	.column-header {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
	}

	.column-title {
		margin: 0;
		font-size: clamp(0.68rem, 2.6vw, 0.8rem);
		font-weight: 500;
		color: var(--text-secondary);
		text-align: center;
		/* Було `nowrap` — саме воно й задавало ширину колонки повною фразою.
		   Підпис із двох слів спокійно переноситься; ціна — один зайвий рядок
		   замість вилізлого за екран блока. */
		white-space: normal;
		line-height: 1.2;
	}

	.controls-wrapper {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}

	.icon-btn.small {
		padding: 0.35rem;
		border-radius: 8px;
	}

	.separator {
		width: 100%;
		height: 1px;
		background: rgba(255, 255, 255, 0.1);
	}
</style>
