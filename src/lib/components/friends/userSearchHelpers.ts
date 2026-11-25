/**
 * Допоміжні функції для пошуку користувачів та режиму виявлення поруч:
 * захищають UI від застарілих відповідей та профілів без displayName.
 */

export interface LatestRequestTracker {
	next(): number;
	isCurrent(id: number): boolean;
	invalidate(): void;
}

export function createLatestRequestTracker(): LatestRequestTracker {
	let latestId = 0;
	return {
		next: () => ++latestId,
		isCurrent: (id: number) => id === latestId,
		invalidate: () => {
			latestId++;
		},
	};
}

export function resolveDiscoveryDisplayName(user: {
	displayName?: string | null;
	email?: string | null;
}): string {
	return user.displayName || user.email?.split("@")[0] || "User";
}
