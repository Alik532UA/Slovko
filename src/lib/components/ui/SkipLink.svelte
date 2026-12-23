<script lang="ts">
	/**
	 * SkipLink.svelte — «Перейти до вмісту» для клавіатури й читалки
	 * (A11Y-SKIP-LINK, WCAG SC 2.4.1). Видно лише у фокусі.
	 */
	import { _ } from "svelte-i18n";

	const TARGET = "main-content";

	// Фокус переносимо самі: перехід за хешем розбудив би звірку адреси з
	// налаштуваннями гри, а потрібен тут лише фокус.
	function skip(event: MouseEvent) {
		event.preventDefault();
		document.getElementById(TARGET)?.focus();
	}
</script>

<a class="skip-link" href="#{TARGET}" onclick={skip} data-testid="skip-link">
	{$_("a11y.skipToContent")}
</a>

<style>
	.skip-link {
		position: fixed;
		top: 0.5rem;
		left: 0.5rem;
		z-index: 10000;
		padding: 0.75rem 1.25rem;
		border-radius: 8px;
		background: var(--bg-primary);
		color: var(--text-primary);
		transform: translateY(-200%);
	}

	.skip-link:focus {
		transform: none;
	}
</style>
