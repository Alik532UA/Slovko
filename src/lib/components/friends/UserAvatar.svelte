<script lang="ts">
	import {
		User as UserIcon,
		Cat,
		Dog,
		Rabbit,
		Bird,
		Fish,
		Snail,
		Turtle,
		Bug,
		Smile,
		Star,
		Heart,
		Zap,
		Target,
	} from "@lucide/svelte";
	import { _ } from "svelte-i18n";
	import { PresenceService } from "#lib/services/firebase/PresenceService.svelte.ts";
	import { authStore } from "#lib/controllers/AuthStore.svelte.ts";
	import { logService } from "#lib/services/logService.svelte.ts";
	import { resolve } from "$app/paths";
	import AvatarInteractionMenu from "./AvatarInteractionMenu.svelte";

	interface Props {
		uid: string | null;
		photoURL: string | null;
		displayName?: string | null;
		size?: number;
		className?: string;
		interactive?: boolean;
		showStatus?: boolean;
	}

	let {
		uid,
		photoURL,
		displayName,
		size = 24,
		className = "",
		interactive = true,
		showStatus = true,
	}: Props = $props();

	const AVATAR_ICONS: Record<string, typeof UserIcon> = {
		user: UserIcon,
		cat: Cat,
		dog: Dog,
		rabbit: Rabbit,
		bird: Bird,
		fish: Fish,
		snail: Snail,
		turtle: Turtle,
		bug: Bug,
		smile: Smile,
		star: Star,
		heart: Heart,
		zap: Zap,
		target: Target,
	};

	function getIconId(url: string | null) {
		if (url?.startsWith("internal:")) {
			return url.split(":")[1];
		}
		return "user";
	}

	function getAvatarColor(url: string | null) {
		if (url?.startsWith("internal:")) {
			return url.split(":")[2] || "var(--accent)";
		}
		return "var(--accent)";
	}

	let isInternal = $derived(photoURL?.startsWith("internal:"));
	let iconId = $derived(getIconId(photoURL));
	let Icon = $derived(
		iconId === "none" ? null : AVATAR_ICONS[iconId] || UserIcon,
	);
	let rawColor = $derived(getAvatarColor(photoURL));
	let isFlagColor = $derived(rawColor?.startsWith("flag-"));
	let bgColor = $derived(isFlagColor ? "transparent" : rawColor);

	// Відстежуємо статус тільки якщо увімкнено показ і є UID
	$effect(() => {
		if (uid && showStatus) {
			const unsub = PresenceService.trackFriendStatus(uid);
			return () => unsub();
		}
	});

	let isOnline = $derived(uid ? PresenceService.isOnline(uid) : false);
	let isCurrentUser = $derived(uid === authStore.uid);

	let showMenu = $state(false);
	let anchorEl = $state<HTMLElement | null>(null);

	function handleClick(e: MouseEvent | KeyboardEvent) {
		if (interactive && uid && !isCurrentUser) {
			if (e instanceof KeyboardEvent && e.key !== "Enter" && e.key !== " ")
				return;

			logService.log("interaction", `[UserAvatar] Toggle menu for ${uid}`);
			e.preventDefault();
			e.stopPropagation();
			anchorEl = e.currentTarget as HTMLElement;
			showMenu = !showMenu;
		}
	}

	let avatarLabel = $derived(
		`${displayName || "User"} avatar${isOnline ? ", online" : ""}`,
	);
</script>

<button
	type="button"
	class="avatar-container {className}"
	class:interactive={interactive && uid && !isCurrentUser}
	class:menu-open={showMenu}
	style:width="{size * 1.6}px"
	style:height="{size * 1.6}px"
	onclick={handleClick}
	onkeydown={handleClick}
	aria-label={avatarLabel}
	aria-haspopup={interactive && uid && !isCurrentUser ? "dialog" : undefined}
	aria-expanded={showMenu}
	disabled={!(interactive && uid && !isCurrentUser)}
	data-testid="user-avatar-container"
	data-uid={uid}
>
	{#if isInternal}
		<div
			class="avatar-circle"
			style:background-color={bgColor}
			aria-hidden="true"
			data-testid="user-avatar-internal-container"
		>
			{#if isFlagColor}
				{@const lang = rawColor.replace("flag-", "")}
				<div class="flag-bg-wrapper">
					<img
						src="{resolve('/')}svg/flags/{lang}.svg"
						alt=""
						class="flag-bg-img"
						loading="lazy"
						width="100%"
						height="100%"
					/>
				</div>
			{/if}
			{#if Icon}
				<Icon {size} color="white" />
			{/if}
		</div>
	{:else if photoURL}
		<img
			src={photoURL}
			alt=""
			class="avatar-img"
			loading="lazy"
			decoding="async"
			referrerpolicy="no-referrer"
			aria-hidden="true"
			width="100%"
			height="100%"
			data-testid="user-avatar-img"
		/>
	{:else}
		<div
			class="avatar-circle fallback"
			aria-hidden="true"
			data-testid="user-avatar-fallback-text"
		>
			<UserIcon {size} />
		</div>
	{/if}

	{#if showStatus && isOnline}
		<div
			class="online-indicator"
			style:width="{size / 2.5}px"
			style:height="{size / 2.5}px"
			aria-label={$_("a11y.online")}
			data-testid="user-avatar-online-status"
		></div>
	{/if}
</button>

{#if showMenu && uid && anchorEl}
	<AvatarInteractionMenu
		{uid}
		displayName={displayName || "Користувач"}
		{photoURL}
		{anchorEl}
		onclose={() => (showMenu = false)}
	/>
{/if}

<style>
	.avatar-container {
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		position: relative;
		background: transparent;
		border: none;
		padding: 0;
		outline: none;
	}

	.avatar-container:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 4px;
		border-radius: 12px;
	}

	.avatar-container.interactive {
		cursor: pointer;
		transition: transform 0.2s;
	}

	.avatar-container.interactive:hover {
		transform: scale(1.1);
	}

	.avatar-container.interactive:active {
		transform: scale(0.95);
	}

	.avatar-circle {
		width: 100%;
		height: 100%;
		border-radius: 12px;
		display: flex;
		align-items: center;
		justify-content: center;
		box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.05);
		position: relative;
		overflow: hidden;
	}

	.flag-bg-wrapper {
		position: absolute;
		inset: 0;
		z-index: 0;
	}

	.flag-bg-img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.avatar-circle :global(svg) {
		position: relative;
		z-index: 1;
		filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.4));
	}

	.avatar-circle.fallback {
		background: rgba(255, 255, 255, 0.05);
		color: var(--text-secondary);
	}

	.avatar-img {
		width: 100%;
		height: 100%;
		border-radius: 12px;
		object-fit: cover;
	}

	.online-indicator {
		position: absolute;
		bottom: -2px;
		right: -2px;
		background: #2ecc71;
		border: 2px solid var(--bg-primary, #1a1a2e);
		border-radius: 50%;
		box-shadow: 0 0 8px rgba(46, 204, 113, 0.6);
		z-index: 2;
	}
</style>
