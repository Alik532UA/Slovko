import { expect, it } from "vitest";
import { localDayKey } from "./dayKey";

it("день місцевий, а не за UTC", () => {
	// Обидва краї доби: у будь-якому поясі, крім UTC, один із них має іншу дату UTC.
	expect(localDayKey(new Date(2026, 0, 5, 0, 30))).toBe("2026-01-05");
	expect(localDayKey(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
});
