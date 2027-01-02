<script lang="ts">
	import { jsonLdScript } from "#lib/security/jsonLd.ts";

	/**
	 * Structured Data — розмітка Schema.org для пошуковиків і AI-краулерів
	 * (SEO-v8 § 3.2, SECURITY-v11 § 5.3).
	 *
	 * JSON-LD вставляється лише через `jsonLdScript()`, що екранує `<`, `>`, `&`,
	 * U+2028 і U+2029, аби рядок із даних не міг закрити `<script>`.
	 */
	let { data }: { data: unknown } = $props();
</script>

<svelte:head>
	{@html jsonLdScript(data)}
</svelte:head>
