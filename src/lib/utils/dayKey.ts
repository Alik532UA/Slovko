/**
 * Ключ дня `РРРР-ММ-ДД` за місцевим часом людини.
 *
 * Не `toISOString()`: той віддає день за UTC, і в Києві до другої (влітку до
 * третьої) ночі це ще вчорашня дата — статистика лягала б у чужий документ.
 */
export function localDayKey(date: Date = new Date()): string {
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${date.getFullYear()}-${month}-${day}`;
}
