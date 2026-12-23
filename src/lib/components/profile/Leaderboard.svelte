<script lang="ts">
	import { logService } from "#lib/services/logService.svelte.ts";
	import { _ } from "svelte-i18n";
	import { fade, slide } from "svelte/transition";
	import { ALL_LEVELS } from "#lib/types/index.ts";
	import {
		Medal,
		Crown,
		Target,
		CheckCircle,
		Loader2,
		Flame,
		Lock,
		Calendar,
		ChevronDown,
		ChevronUp,
	} from "@lucide/svelte";
	import {
		FriendsService,
		LEADERBOARD_THRESHOLDS,
		type LeaderboardEntry,
	} from "#lib/services/firebase/FriendsService.ts";
	import { authStore } from "#lib/controllers/AuthStore.svelte.ts";
	import { progressStore } from "#lib/controllers/ProgressStore.svelte.ts";
	import UserAvatar from "../friends/UserAvatar.svelte";
	import SegmentedControl from "../ui/SegmentedControl.svelte";
	import { smoothHeight } from "#lib/utils/actions/smoothHeight.ts";

	let selectedLevel = $state("all");
	let lastSelectedLevel = $state("all");
	const levelOptions = $derived([
		{ id: "all", label: "common.all", testId: "level-tab-all" },
		...ALL_LEVELS.map((level) => ({
			id: level,
			label: level,
			testId: `level-tab-${level}`,
		})),
	]);

	let selectedMetric = $state<
		| "bestStreak"
		| "bestCorrectStreak"
		| "totalCorrect"
		| "accuracy"
		| "activeDaysCount"
	>("totalCorrect");

	let isMetricExpanded = $state(false);

	const supportsLevels = $derived(
		selectedMetric !== "activeDaysCount" && selectedMetric !== "bestStreak",
	);

	const allMetricOptions = [
		{
			id: "totalCorrect",
			label: "profile.stats.correct",
			icon: CheckCircle,
			testId: "metric-tab-correct-total",
		},
		{
			id: "activeDaysCount",
			label: "profile.stats.activeDays",
			icon: Calendar,
			testId: "metric-tab-active-days",
		},
		{
			id: "bestStreak",
			label: "profile.stats.bestStreak",
			icon: Flame,
			testId: "metric-tab-streak-days",
		},
		{
			id: "bestCorrectStreak",
			label: "profile.stats.bestCorrectStreak",
			icon: Medal,
			testId: "metric-tab-streak-correct",
		},
		{
			id: "accuracy",
			label: "profile.stats.accuracy",
			icon: Target,
			testId: "metric-tab-accuracy",
		},
	];

	const metricOptions = $derived.by(() => {
		if (isMetricExpanded) {
			return [
				...allMetricOptions,
				{
					id: "show-less",
					label: "profile.stats.showLess",
					icon: ChevronUp,
					testId: "metric-tab-show-less",
				},
			];
		}
		return [
			allMetricOptions[0], // totalCorrect
			allMetricOptions[1], // activeDaysCount
			{
				id: "show-more",
				label: "profile.stats.showMore",
				icon: ChevronDown,
				testId: "metric-tab-show-more",
			},
		];
	});

	function handleMetricChange(id: string) {
		if (id === "show-more") {
			isMetricExpanded = true;
		} else if (id === "show-less") {
			isMetricExpanded = false;
		} else {
			selectedMetric = id as typeof selectedMetric;
			if (
				selectedMetric === "activeDaysCount" ||
				selectedMetric === "bestStreak"
			) {
				selectedLevel = "all";
			} else {
				selectedLevel = lastSelectedLevel;
			}
		}
	}

	function handleLevelChange(id: string) {
		selectedLevel = id;
		lastSelectedLevel = id;
	}

	let isLoading = $state(true);
	let loadFailed = $state(false);
	let leaderboardData = $state<
		(LeaderboardEntry & { _shuffleWeight?: number })[]
	>([]);
	let latestRequestId = 0;

	$effect(() => {
		loadLeaderboard(selectedMetric, selectedLevel);
	});

	async function loadLeaderboard(
		metric: typeof selectedMetric,
		level: typeof selectedLevel,
	) {
		const requestId = ++latestRequestId;
		isLoading = true;
		loadFailed = false;
		try {
			// Запускаємо оновлення профілю у фоні, тільки якщо користувач залогінений
			if (!authStore.isGuest && authStore.user?.uid)
				FriendsService.updatePublicProfile().catch((e) =>
					logService.error("debug", "Promise rejection:", e),
				);
			const data = await FriendsService.getLeaderboard(metric, level);
			if (requestId !== latestRequestId) return;

			// System approach: shuffle users with identical scores on the client (Req 1B, 2A)
			// We assign a temporary random weight to ensure the sort is stable but random for ties
			leaderboardData = data
				.map((u) => ({ ...u, _shuffleWeight: Math.random() }))
				.sort((a, b) => {
					// Primary sort: score descending
					if (a.score !== b.score) return b.score - a.score;
					// Secondary sort: totalCorrect descending (for fair ranking)
					if (a.totalCorrect !== b.totalCorrect)
						return (b.totalCorrect || 0) - (a.totalCorrect || 0);
					// Tertiary sort: random weight (only for exact ties)
					return a._shuffleWeight - b._shuffleWeight;
				});
		} catch {
			// Причину вже записав сервіс.
			if (requestId === latestRequestId) loadFailed = true;
		} finally {
			if (requestId === latestRequestId) isLoading = false;
		}
	}

	/**
	 * Отримує актуальне значення метрики для поточного користувача з локального стору.
	 * Це забезпечує Optimistic UI, поки Firestore не оновив індекси.
	 */
	function getLocalMetricValue(metric: string, level: string): number {
		const p = progressStore.value;
		if (level === "all") {
			if (metric === "totalCorrect") return p.totalCorrect;
			if (metric === "bestStreak") return p.bestStreak;
			if (metric === "bestCorrectStreak") return p.bestCorrectStreak;
			if (metric === "accuracy") return progressStore.getAccuracy();
			if (metric === "activeDaysCount") return p.activeDaysCount || 0;
		} else {
			const stats = progressStore.getLevelStats(level);
			if (metric === "totalCorrect") return stats.totalCorrect;
			if (metric === "bestCorrectStreak") return stats.bestCorrectStreak;
			if (metric === "accuracy") {
				return stats.totalAttempts > 0
					? Math.round((stats.totalCorrect / stats.totalAttempts) * 100)
					: 0;
			}
		}
		return 0;
	}

	const thresholdMap = {
		totalCorrect: {
			val: LEADERBOARD_THRESHOLDS.totalCorrect,
			unit: "unitCorrect",
		},
		bestStreak: { val: LEADERBOARD_THRESHOLDS.bestStreak, unit: "unitDays" },
		bestCorrectStreak: {
			val: LEADERBOARD_THRESHOLDS.bestCorrectStreak,
			unit: "unitCorrectStreak",
		},
		accuracy: { val: LEADERBOARD_THRESHOLDS.accuracy, unit: "unitAttempts" },
		activeDaysCount: {
			val: LEADERBOARD_THRESHOLDS.activeDaysCount,
			unit: "unitActiveDays",
		},
	};
</script>

{#snippet limitHint(metric: keyof typeof thresholdMap)}
	{@const config = thresholdMap[metric]}
	<div class="limit-hint" in:fade data-testid="leaderboard-limit-hint">
		<span>
			{$_("leaderboard.limitHint", {
				values: {
					required: config.val,
					unit: $_(`leaderboard.${config.unit}`),
				},
			})}
		</span>
	</div>
{/snippet}

<div class="leaderboard-container" data-testid="leaderboard-container">
	<!-- Filters -->
	<div class="filters">
		<div class="metric-tabs-wrapper" use:smoothHeight={{ duration: 300 }}>
			<div class="modal-content-measure">
				<SegmentedControl
					options={metricOptions}
					value={selectedMetric}
					onchange={handleMetricChange}
					variant="vertical"
					testid="metric-tabs"
					class="mb-6"
				/>
			</div>
		</div>

		{#if supportsLevels}
			<div transition:slide={{ duration: 300 }}>
				<SegmentedControl
					options={levelOptions}
					value={selectedLevel}
					onchange={handleLevelChange}
					testid="leaderboard-level-tabs"
					class="mb-3 max-w-[500px]"
				/>
			</div>
		{/if}
	</div>

	<!-- List -->
	<div class="leaderboard-list-wrapper">
		{#key [selectedLevel, selectedMetric]}
			<div
				in:fade={{ duration: 250, delay: 50 }}
				out:fade={{ duration: 150 }}
				class="leaderboard-list safe-scale-container"
				data-testid="leaderboard-list"
				role="list"
			>
				{#if isLoading}
					<div class="loading-state">
						<Loader2 size={32} class="spinner" />
						<p>{$_("leaderboard.loading")}</p>
					</div>
				{:else if loadFailed}
					<div
						class="loading-state"
						role="alert"
						data-testid="leaderboard-error"
					>
						<p>{$_("errors.loadFailed")}</p>
						<button
							class="retry-btn"
							onclick={() => loadLeaderboard(selectedMetric, selectedLevel)}
							data-testid="leaderboard-retry-btn"
						>
							{$_("common.retry")}
						</button>
					</div>
				{:else if leaderboardData.length === 0}
					<div class="empty-state">
						<p>{$_("leaderboard.noData")}</p>
					</div>
				{:else}
					{#each leaderboardData as user (user.uid)}
						<!-- 
						   Визначаємо чи це поточний користувач на основі актуального UID з authStore.
						   Це надійніше, ніж використовувати запечене в кеш значення isMe.
						-->
						{@const isMe = String(user.uid) === String(authStore.uid)}

						{@const realName =
							isMe && authStore.displayName
								? authStore.displayName
								: user.displayName}
						{@const realPhoto =
							isMe && authStore.photoURL ? authStore.photoURL : user.photoURL}

						{@const localValue = isMe
							? getLocalMetricValue(selectedMetric, selectedLevel)
							: 0}
						{@const displayScore = isMe
							? Math.max(user.score, localValue)
							: user.score}
						{@const config =
							thresholdMap[selectedMetric as keyof typeof thresholdMap]}
						{@const optimisticMeetsThreshold =
							isMe && config && localValue >= config.val
								? true
								: user.meetsThreshold}
						{@const optimisticRank =
							isMe && optimisticMeetsThreshold && !user.rank
								? leaderboardData.filter(
										(u) => u.meetsThreshold && u.score > displayScore,
									).length + 1
								: user.rank}

						<div
							class="leaderboard-item"
							class:me={isMe}
							class:below-threshold={optimisticMeetsThreshold === false}
							data-testid="leaderboard-item-{optimisticRank || 'none'}"
							role="listitem"
						>
							<div class="col-rank">
								{#if optimisticMeetsThreshold === false}
									<span class="lock-icon"><Lock size={16} /></span>
								{:else if optimisticRank === 1}
									<Crown size={20} color="#FFD700" fill="#FFD700" />
								{:else if optimisticRank === 2}
									<Medal size={20} color="#C0C0C0" />
								{:else if optimisticRank === 3}
									<Medal size={20} color="#CD7F32" />
								{:else if optimisticRank}
									<span class="rank-num">{optimisticRank}</span>
								{:else}
									<span class="rank-num">-</span>
								{/if}
							</div>

							<div class="col-user">
								<div class="user-info-row">
									<UserAvatar
										uid={user.uid}
										photoURL={realPhoto}
										displayName={realName}
										size={24}
									/>
									<span class="username">{realName}</span>
									{#if isMe}
										<span class="me-badge">You</span>
									{/if}
								</div>

								{#if isMe && optimisticMeetsThreshold === false}
									{@render limitHint(selectedMetric)}
								{/if}
							</div>

							<div class="col-score">
								<span class="score-val">
									{displayScore}{selectedMetric === "accuracy" ? "%" : ""}
								</span>
							</div>
						</div>
					{/each}
				{/if}
			</div>
		{/key}
	</div>

	{#if authStore.isGuest}
		<div class="guest-cta" data-testid="leaderboard-guest-cta-btn">
			<p>
				{$_("leaderboard.authWarning")}
			</p>
		</div>
	{/if}
</div>

<style>
	.leaderboard-container {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		height: 100%;
	}

	.filters {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		margin-bottom: 0.5rem;
	}

	.guest-cta {
		margin-top: 1rem;
		padding: 1rem;
		background: rgba(var(--accent-rgb, 58, 143, 214), 0.1);
		border: 1px dashed var(--accent);
		border-radius: 12px;
		text-align: center;
		font-size: 0.9rem;
		color: var(--text-primary);
		line-height: 1.4;
	}

	/* List Styles */
	.col-rank {
		width: 44px;
		display: flex;
		justify-content: center;
		align-items: center;
	}
	.col-user {
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
		min-width: 0;
	}
	.col-score {
		min-width: 50px;
		text-align: right;
		font-variant-numeric: tabular-nums;
		margin-left: 0.5rem; /* Smaller gap */
	}

	.leaderboard-list-wrapper {
		display: grid;
		grid-template-columns: 100%;
		grid-template-rows: 1fr;
		width: 100%;
	}

	.leaderboard-list {
		grid-area: 1 / 1 / 2 / 2;
		display: flex;
		flex-direction: column;
		gap: 0.65rem;
		width: 100%;
	}

	.loading-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 3rem 1rem;
		gap: 1rem;
		color: var(--text-secondary);
	}

	.retry-btn {
		padding: 0.5rem 1rem;
		background: var(--bg-secondary);
		border: 1px solid var(--border);
		border-radius: 8px;
		color: var(--text-primary);
		cursor: pointer;
	}

	:global(.spinner) {
		animation: spin 1s linear infinite;
		color: var(--accent);
	}

	@keyframes spin {
		from {
			transform: rotate(0deg);
		}
		to {
			transform: rotate(360deg);
		}
	}

	.leaderboard-item {
		display: flex;
		align-items: center;
		background: rgba(255, 255, 255, 0.03);
		backdrop-filter: blur(16px);
		padding: 0.85rem 1rem;
		border-radius: 16px;
		border: 1px solid rgba(255, 255, 255, 0.05);
		transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
		box-shadow: 0 4px 15px rgba(0, 0, 0, 0.05);
	}

	.leaderboard-item:hover {
		transform: scale(var(--hover-scale));
		background: rgba(255, 255, 255, 0.06);
		border-color: rgba(255, 255, 255, 0.1);
		z-index: 2;
	}

	.leaderboard-item.me {
		background: rgba(255, 255, 255, 0.1);
		border-color: rgba(255, 255, 255, 0.1);
		box-shadow: 0 4px 15px rgba(0, 0, 0, 0.1);
	}

	.rank-num {
		font-weight: 600;
		color: var(--text-secondary);
		font-size: 0.95rem;
	}

	.username {
		font-weight: 600;
		color: var(--text-primary);
		font-size: 0.95rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		flex-shrink: 1;
	}

	.me-badge {
		font-size: 0.65rem;
		padding: 0.15rem 0.45rem;
		border-radius: 6px;
		font-weight: 600;
		text-transform: none;
		letter-spacing: 0.02em;
		flex-shrink: 0;
	}

	.me-badge {
		background: var(--accent);
		color: white;
		margin-left: 0.25rem;
	}

	.score-val {
		font-weight: 600;
		color: var(--text-primary);
		font-size: 1rem;
	}

	/* New Styles for Thresholds */
	.leaderboard-item.below-threshold {
		opacity: 0.8;
		background: rgba(255, 255, 255, 0.02);
		border-style: dashed;
	}

	.user-info-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		width: 100%;
	}

	.limit-hint {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		margin-top: 0.35rem;
		padding-left: 1.75rem; /* Offset for avatar */
		color: var(--accent);
		font-size: 0.75rem;
		font-weight: 500;
		line-height: 1.2;
	}

	.lock-icon {
		opacity: 0.8;
		color: var(--accent);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.leaderboard-item.me.below-threshold {
		background: rgba(var(--accent-rgb), 0.05);
		border: 1px dashed var(--accent);
	}
</style>
