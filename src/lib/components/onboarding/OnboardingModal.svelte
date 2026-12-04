<script lang="ts">
	import { onMount } from "svelte";
	import { fade, fly } from "svelte/transition";
	import { waitLocale, _ } from "svelte-i18n";
	import { settingsStore } from "#lib/controllers/SettingsStore.svelte.ts";
	import { setInterfaceLanguage, LANGUAGES } from "#lib/i18n/init.ts";
	import { LANGUAGE_NAMES, type Language } from "#lib/types/index.ts";
	import { asset } from "$app/paths";
	import {
		Languages,
		Speech,
		Captions,
		Download,
		UserCheck,
		Heart,
		GraduationCap,
		Lightbulb,
	} from "@lucide/svelte";
	import BaseModal from "#lib/components/ui/BaseModal.svelte";
	import { pwaStore } from "#lib/controllers/PwaStore.svelte.ts";
	import InstallGuide from "../pwa/InstallGuide.svelte";
	import { gameController } from "#lib/services/gameController.ts";

	let step = $state(1);
	let hintStep = $state(1);
	let detectedLang = $state("en");
	let isVisible = $state(true);
	let isFinalizing = $state(false);
	let showExplanation = $state(false);
	let showInstallGuide = $state(false);

	// Визначаємо список активних кроків залежно від стану PWA
	const activeSteps = $derived.by(() => {
		const steps = [1, 2, 3, 4, 5];
		if (pwaStore.isInstalled) {
			return steps.filter((s) => s !== 4);
		}
		return steps;
	});

	// Поточний ID поради (1, 2, 3, 4 або 5)
	const currentTipId = $derived(activeSteps[hintStep - 1]);

	const titles: Record<string, string> = {
		uk: "Твоя мова",
		en: "Your language",
		de: "Deine Sprache",
		nl: "Jouw taal",
		el: "Η γλώσσα σου",
		crh: "Seniñ tiliñ",
		pl: "Twój język",
	};

	onMount(() => {
		const browserLangs = navigator.languages || [navigator.language];
		for (const lang of browserLangs) {
			const shortLang = lang.split("-")[0];
			if (LANGUAGES.includes(shortLang as Language)) {
				detectedLang = shortLang;
				break;
			}
		}
	});

	async function selectStep1(lang: Language) {
		settingsStore.update({
			interfaceLanguage: lang,
			targetLanguage: lang,
		});
		setInterfaceLanguage(lang);
		await waitLocale(lang);
		step = 2;
	}

	async function selectStep2(lang: Language) {
		if (lang === settingsStore.value.targetLanguage) {
			settingsStore.update({ sourceLanguage: "en" });
		} else {
			settingsStore.update({ sourceLanguage: lang });
		}

		await waitLocale();
		showExplanation = true;
		isFinalizing = true;
	}

	function handleNextHint() {
		if (hintStep < activeSteps.length) {
			hintStep++;
		} else {
			finishOnboarding();
		}
	}

	function handlePrevHint() {
		if (hintStep > 1) {
			hintStep--;
		}
	}

	function finishOnboarding() {
		isVisible = false;
		settingsStore.completeOnboarding();
		window.dispatchEvent(new Event("resize"));

		// Запуск циклу підказок, поки користувач не почне взаємодіяти
		gameController.startTutorialMode();
	}

	const detectedTitle = $derived(
		detectedLang !== "en" ? titles[detectedLang] : null,
	);

	const transitionParams = {
		in: { y: 30, duration: 400, delay: 300 },
		out: { y: -30, duration: 300 },
	};
</script>

{#if isVisible}
	<div
		class="onboarding-overlay"
		class:transparent={isFinalizing && !showExplanation}
		transition:fade
		data-testid="onboarding-modal"
	>
		<div class="step-wrapper">
			{#if !showExplanation}
				<div
					class="step-container"
					in:fly={transitionParams.in}
					out:fly={transitionParams.out}
					data-testid="onboarding-container"
				>
					<div class="header-area" data-testid="onboarding-header">
						{#if !isFinalizing}
							{#key step}
								<div
									class="title-wrapper"
									in:fly={transitionParams.in}
									out:fly={transitionParams.out}
								>
									<h1 data-testid="onboarding-title">
										{#if step === 1}
											<div class="title-stack">
												{#if detectedTitle}
													<div
														class="secondary"
														data-testid="onboarding-detected-title"
													>
														{detectedTitle}
													</div>
												{/if}
												<div
													class="primary"
													data-testid="onboarding-primary-title"
												>
													{titles.en}
												</div>
											</div>
										{:else}
											<span data-testid="onboarding-step2-title"
												>{$_("onboarding.whatToLearn")}</span
											>
										{/if}
									</h1>
								</div>
							{/key}
						{/if}
					</div>

					<div class="flags-grid" data-testid="onboarding-flags-list">
						{#each LANGUAGES as lang (lang)}
							<button
								class="flag-btn"
								class:selected-step1={step === 2 &&
									lang === settingsStore.value.targetLanguage}
								data-lang={lang}
								onclick={() =>
									!isFinalizing &&
									(step === 1 ? selectStep1(lang) : selectStep2(lang))}
								disabled={isFinalizing ||
									(step === 2 && lang === settingsStore.value.targetLanguage)}
								data-testid="onboarding-flag-btn-{lang}"
							>
								<!--
									`alt=""` — прапорець ДЕКОРАТИВНИЙ: назва мови стоїть
									поруч у `<span>`, і з підписом в `alt` скрінрідер читав
									її двічі поспіль («Українська Українська»). Порожній
									`alt` прибирає картинку з дерева доступності, лишаючи
									кнопці рівно одну назву. Lighthouse ловив це як
									`image-redundant-alt`.
								-->
								<img
									src={asset(`svg/flags/${lang}.svg`)}
									alt=""
									loading="lazy"
									width="80"
									height="54"
								/>
								<span>{LANGUAGE_NAMES[lang]}</span>
							</button>
						{/each}
					</div>
				</div>
			{:else}
				<BaseModal
					onclose={finishOnboarding}
					testid="onboarding-hints-modal"
					showCloseButton={false}
				>
					<div
						class="explanation-card-inner"
						data-testid="onboarding-explanation-card"
					>
						<div class="progress-bar" data-testid="onboarding-progress-bar">
							{#each activeSteps as step, i (step)}
								<button
									class="progress-segment"
									class:active={hintStep === i + 1}
									class:completed={hintStep > i + 1}
									onclick={() => (hintStep = i + 1)}
									aria-label={$_("a11y.step", { values: { n: i + 1 } })}
									data-testid="onboarding-progress-item-{i + 1}"
								></button>
							{/each}
						</div>

						<div class="icon-header">
							<div class="icon-circle">
								{#if currentTipId === 1}
									<Languages size={32} />
								{:else if currentTipId === 2}
									<GraduationCap size={32} />
								{:else if currentTipId === 3}
									<UserCheck size={32} />
								{:else if currentTipId === 4}
									<Download size={32} />
								{:else}
									<Heart size={32} />
								{/if}
							</div>
						</div>

						<div
							class="explanation-text"
							data-testid="onboarding-explanation-text"
						>
							{#if currentTipId === 1}
								<p>
									{$_("onboarding.step1_part1")}
									<span
										class="inline-icon"
										data-testid="onboarding-icon-languages"
										><Languages size={18} /></span
									>.
									{$_("onboarding.step1_part2")}
									<span class="inline-icon" data-testid="onboarding-icon-speech"
										><Speech size={18} /></span
									>
									{$_("onboarding.step1_part3")}
									<span
										class="inline-icon"
										data-testid="onboarding-icon-captions"
										><Captions size={18} /></span
									>
									{$_("onboarding.step1_part4")}
								</p>
							{:else if currentTipId === 2}
								<p>
									{$_("onboarding.step2_part1")}
									<span
										class="inline-icon"
										data-testid="onboarding-icon-gradcap"
										><GraduationCap size={18} /></span
									>
									{$_("onboarding.step2_part2")}
									<span
										class="inline-icon"
										data-testid="onboarding-icon-lightbulb"
										><Lightbulb size={18} /></span
									>
									{$_("onboarding.step2_part3")}
								</p>
							{:else if currentTipId === 3}
								<p>{$_("onboarding.step3")}</p>
							{:else if currentTipId === 4}
								<div class="step-content-wrapper">
									<p>{$_("onboarding.step4")}</p>
									<button
										class="action-btn-secondary"
										data-testid="onboarding-install-btn"
										onclick={async () => {
											// Вікно браузера є — натиск іде йому; немає — наші кроки.
											if ((await pwaStore.install()) === "unavailable") {
												showInstallGuide = true;
											}
										}}
									>
										<Download size={18} />
										<span>
											{#if pwaStore.isMobile}
												{$_("pwa.install")}
											{:else}
												{$_("pwa.install_desktop")}
											{/if}
										</span>
									</button>
								</div>
							{:else}
								<div class="step-content-wrapper">
									<p>{$_("onboarding.step5")}</p>
									<a
										href="https://send.monobank.ua/jar/7sCsydhJnR"
										target="_blank"
										rel="noopener noreferrer"
										class="action-btn-accent"
										data-testid="onboarding-donate-link"
										onclick={finishOnboarding}
									>
										<Heart size={18} />
										<span>{$_("about.support")}</span>
									</a>
								</div>
							{/if}
						</div>

						<div class="modal-actions-wrapper">
							<div class="nav-buttons">
								{#if hintStep > 1}
									<button
										class="nav-btn prev"
										onclick={handlePrevHint}
										data-testid="onboarding-prev-btn"
									>
										<span>{$_("onboarding.prevHint")}</span>
									</button>
								{/if}

								{#if hintStep < activeSteps.length}
									<button
										class="nav-btn next"
										onclick={handleNextHint}
										data-testid="onboarding-next-btn"
									>
										<span>{$_("onboarding.nextHint")}</span>
									</button>
								{/if}
							</div>

							<button
								class="skip-all-btn"
								onclick={finishOnboarding}
								data-testid={hintStep === activeSteps.length
									? "onboarding-next-btn"
									: "onboarding-skip-btn"}
							>
								{$_("onboarding.startBtn")}
							</button>
						</div>
					</div>
				</BaseModal>
			{/if}
		</div>
	</div>
{/if}

{#if showInstallGuide}
	<InstallGuide onclose={() => (showInstallGuide = false)} />
{/if}

<style>
	.onboarding-overlay {
		position: fixed;
		inset: 0;
		z-index: 10000;
		background: var(--backdrop-bg);
		backdrop-filter: blur(var(--glass-blur));
		display: grid;
		place-items: center;
		/* Вертикальний відступ ведений висотою вікна: на низькому екрані
		   фіксовані 2rem зверху й знизу з'їдали 64px, яких бракувало вмісту, а
		   `overflow: hidden` нижче не прокручує його, а ОБРІЗАЄ. */
		padding: clamp(0.75rem, 4dvh, 2rem) 1rem;
		overflow: hidden;
		transition:
			background 0.8s ease,
			backdrop-filter 0.8s ease;
		scrollbar-width: none;
	}

	.step-wrapper {
		position: relative;
		width: 100%;
		max-width: 600px;
		display: grid;
		place-items: center;
		z-index: 20002;
	}

	.step-container {
		grid-area: 1 / 1 / 2 / 1;
		width: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.explanation-card-inner {
		text-align: center;
		display: flex;
		flex-direction: column;
		gap: 2rem;
		padding: 1rem 0;
	}

	.progress-bar {
		display: flex;
		gap: 6px;
		width: 100%;
		margin-bottom: 0.5rem;
	}

	.progress-segment {
		flex: 1;
		height: 6px;
		border-radius: 10px;
		background: var(--glass-bg);
		border: 1px solid var(--glass-border);
		cursor: pointer;
		transition: all 0.3s ease;
		padding: 0;
	}

	.progress-segment:hover {
		background: var(--glass-border);
	}

	.progress-segment.active {
		background: var(--accent);
		box-shadow: 0 0 10px var(--accent-shadow);
	}

	.progress-segment.completed {
		background: var(--accent);
		opacity: 0.5;
	}

	.icon-header {
		display: flex;
		justify-content: center;
	}

	.icon-circle {
		width: 64px;
		height: 64px;
		background: var(--accent);
		border-radius: 20px;
		display: flex;
		align-items: center;
		justify-content: center;
		color: white;
		box-shadow: 0 8px 20px var(--accent-shadow);
	}

	.explanation-text p {
		font-size: 1.2rem;
		color: var(--text-primary);
		line-height: 1.5;
		margin: 0;
		font-weight: 500;
	}

	.step-content-wrapper {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
		align-items: center;
	}

	.action-btn-secondary,
	.action-btn-accent {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.8rem;
		padding: 0.8rem 1.5rem;
		border-radius: 14px;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.2s;
		border: 1px solid var(--glass-border);
		text-decoration: none;
	}

	.action-btn-secondary {
		background: var(--glass-bg);
		color: var(--text-primary);
	}

	.action-btn-accent {
		background: var(--accent);
		color: white;
		border-color: var(--glass-border);
	}

	.action-btn-secondary:hover,
	.action-btn-accent:hover {
		transform: scale(1.02);
		filter: brightness(1.1);
	}

	.modal-actions-wrapper {
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
		width: 100%;
		margin-top: 1rem;
	}

	.nav-buttons {
		display: flex;
		gap: 0.75rem;
		width: 100%;
		container-type: inline-size;
	}

	.nav-btn {
		flex: 1;
		padding: 1.1rem 0.2rem;
		font-size: clamp(0.5rem, 3.6cqw, 1rem);
		font-weight: 700;
		border-radius: 16px;
		cursor: pointer;
		transition: all 0.2s;
		border: none;
		white-space: nowrap;
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 0;
		letter-spacing: -0.02em;
	}

	.nav-btn span {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}

	.nav-btn.next {
		background: var(--text-primary);
		color: var(--bg-primary);
	}

	.nav-btn.prev {
		background: var(--glass-bg);
		color: var(--text-primary);
		border: 1px solid var(--glass-border);
	}

	/*
	 * Тло — `--status-success-solid`, а не `--status-success`: другий підібраний
	 * як ТЕКСТ, і під білим написом давав 2,10 : 1 у темі `orange` — найгіршу
	 * пару проєкту. Причина й замір — у самому токені (`app.css`).
	 *
	 * `filter: brightness(1.1)` на наведенні прибрано разом із дублем `background`.
	 * Прояснення суцільної кнопки виводить пару з-під токенів: заміряно
	 * 4,26 : 1 на `#15803d` × 1,1, тобто станом нижче AA, якого не бачить ні
	 * `contrast.test.ts` (він розв'язує токени, не фільтри), ні axe (він не
	 * наводить). Ознака наведення лишається — масштаб і тінь, обидві вже були.
	 */
	.skip-all-btn {
		background: var(--status-success-solid);
		color: #ffffff;
		border: 1px solid var(--glass-border);
		padding: 1.1rem;
		border-radius: 18px;
		font-size: 1.1rem;
		font-weight: 700;
		cursor: pointer;
		transition: all 0.2s;
		box-shadow: 0 4px 15px var(--status-success-bg);
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.skip-all-btn:hover {
		transform: scale(1.02);
		box-shadow: 0 6px 20px var(--status-success-bg);
		border-color: var(--glass-border);
	}

	.skip-all-btn:active {
		transform: scale(0.98);
	}

	.nav-btn:hover {
		transform: scale(1.02);
	}
	.nav-btn:active {
		transform: scale(0.98);
	}

	@media (max-width: 360px) {
		.nav-btn {
			font-size: 0.85rem;
		}
	}

	.inline-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		background: var(--glass-bg);
		padding: 4px;
		border-radius: 6px;
		margin: 0 4px;
		vertical-align: middle;
		color: var(--accent);
	}

	/* Висота фіксована навмисно — заголовок міняється між кроками, і без
	   сталої висоти сітка прапорів смикалася б угору-вниз. Але саме число
	   тепер ведене висотою вікна: 120px разом із відступом з'їдали 152px, і
	   на екрані 500px це була половина всього, що бракувало вмісту. */
	.header-area {
		height: clamp(64px, 17dvh, 120px);
		position: relative;
		width: 100%;
		margin-bottom: clamp(0.75rem, 3dvh, 2rem);
		display: grid;
		place-items: center;
	}

	.title-wrapper {
		grid-area: 1 / 1 / 2 / 1;
		width: 100%;
	}

	h1 {
		font-size: clamp(1.25rem, 5dvh, 2.2rem);
		margin: 0;
		color: var(--text-primary);
		font-weight: 700;
		line-height: 1.1;
		text-align: center;
	}

	.title-stack {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
	}

	.secondary {
		font-size: clamp(0.95rem, 3.6dvh, 1.6rem);
		opacity: 0.8;
		font-weight: 500;
	}

	.primary {
		font-size: clamp(1.25rem, 5dvh, 2.2rem);
	}

	/*
	 * `minmax(0, 1fr)`, а не `1fr`.
	 *
	 * `1fr` — це скорочення для `minmax(auto, 1fr)`, тобто колонка НЕ може
	 * стати вужчою за min-content своєї картки. З фіксованим прапором 80px і
	 * відступами 1rem картка мала підлогу 128px, тож на вузькому екрані сітка
	 * впиралася в неї і вилазила за оверлей — а той має `overflow: hidden`,
	 * і назви мов обрізалися посеред слова.
	 *
	 * Нуль у мінімумі знімає цю підлогу: тепер стискається вміст, а не
	 * обрізається край.
	 */
	.flags-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: clamp(0.5rem, 2.5vw, 1.5rem);
	}

	@media (max-width: 480px) {
		.flags-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	.flag-btn {
		background: var(--glass-bg);
		border: 2px solid var(--glass-border);
		border-radius: 20px;
		/* Вертикаль ведена висотою вікна, горизонталь — шириною: картка
		   впирається в різні межі на різних екранах. */
		padding: clamp(0.3rem, 1.6dvh, 1.5rem) clamp(0.4rem, 2vw, 1rem);
		cursor: pointer;
		transition: all 0.3s ease;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: clamp(0.35rem, 1.2dvh, 0.8rem);
		color: var(--text-primary);
		/* Дозволяє картці стати вужчою за свій вміст — без цього
		   `minmax(0, 1fr)` вище не має ефекту. */
		min-width: 0;
	}

	.flag-btn:hover:not(:disabled) {
		background: var(--glass-border);
		transform: scale(1.05);
		border-color: var(--accent);
	}

	.flag-btn:active:not(:disabled) {
		transform: scale(0.95);
	}

	.flag-btn:disabled:not(.selected-step1) {
		opacity: 1;
		cursor: default;
	}

	.flag-btn:disabled {
		cursor: default;
	}

	.flag-btn.selected-step1 {
		opacity: 0.4 !important;
		border-color: var(--glass-border);
		background: transparent;
		cursor: default;
		transform: none !important;
	}

	.flag-btn.selected-step1 img {
		filter: grayscale(0.2);
	}

	/* Прапор більше не має фіксованих 80×54: він займає стільки, скільки дає
	   картка, але не більше за початковий розмір. Пропорція тримається
	   `aspect-ratio`, тож `height` рахується сам. */
	/* Прапор більше не має фіксованих 80×54. Ведена ВИСОТА, бо саме вона
	   множиться на кількість рядків: сім мов у дві колонки — це чотири ряди,
	   тож кожен зайвий піксель прапора коштує чотирьох на екрані. Ширина
	   рахується з пропорції й додатково обмежена шириною картки. */
	.flag-btn img {
		height: clamp(26px, 7dvh, 54px);
		width: auto;
		max-width: 100%;
		aspect-ratio: 80 / 54;
		object-fit: cover;
		border-radius: 10px;
	}

	.flag-btn span {
		font-size: clamp(0.72rem, 2.6vw, 1rem);
		/* Назви мов — одне довге слово («Qırımtatarca», «Nederlands»), а одне
		   слово не переноситься саме собою й тримає min-content ширину картки.
		   Тут воно може розірватися, якщо інакше не вміщується. */
		overflow-wrap: anywhere;
		min-width: 0;
	}
</style>
