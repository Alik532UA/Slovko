import { localStorageProvider } from "#lib/services/storage/storageProvider.ts";
import { versionStore } from "./VersionStore.svelte";
import { ALL_CHECKS, BETA_TABS } from "#lib/data/beta/checks.ts";
import {
	COVERAGE_ORDER,
	type BetaCheck,
	type Mark,
	type Vote,
} from "#lib/data/beta/types.ts";

/**
 * Позначки чеклиста бета-тестування.
 *
 * Відповіді лежать у сховищі браузера, а не в базі (BETA-CHECKLIST-v8 § 6.1):
 * збирати на сервер означає таблицю, правила доступу до неї й чужі імена в ній
 * — заради даних, яких поки ніхто не читає. Рішення дешево скасувати:
 * агрегація доклеюється пізніше, не переписуючи сторінку.
 *
 * Ключ іде через фасад, тож у сховищі він стає `slovko_beta_marks`: цей сайт
 * живе на спільному origin із кількома іншими застосунками, і ключ без
 * префікса перетер би чужі дані (STORAGE-NAMESPACE-v8).
 */
const STORAGE_KEY = "beta_marks";

type MarkMap = Record<string, Mark>;

const VOTES: readonly Vote[] = ["ok", "fail", "unclear", "skip"];

function readMarks(): MarkMap {
	const raw = localStorageProvider.getJson<unknown>(STORAGE_KEY);
	if (typeof raw !== "object" || raw === null) return {};

	const known = new Set(ALL_CHECKS.map((check) => check.id));
	const out: MarkMap = {};
	for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
		if (!known.has(id)) continue;
		if (typeof value === "object" && value !== null) {
			const m = value as Record<string, unknown>;
			const vote = m.vote === "weird" ? "unclear" : m.vote;
			if (VOTES.includes(vote as Vote) && typeof m.version === "string") {
				out[id] = { vote: vote as Vote, version: m.version };
			}
		}
	}
	return out;
}

class BetaChecklistStore {
	private marks = $state<MarkMap>({});
	private loaded = false;

	/** Читання відкладене до першого звернення: сховища на сервері немає. */
	private ensureLoaded() {
		if (this.loaded) return;
		this.loaded = true;
		this.marks = readMarks();
	}

	load() {
		this.ensureLoaded();
	}

	markOf(id: string): Mark | null {
		return this.marks[id] ?? null;
	}

	voteOf(id: string): Vote | null {
		return this.marks[id]?.vote ?? null;
	}

	/**
	 * Позначка з іншої версії не зникає — вона все ще щось означає, — але
	 * підписується й не рахується в «зроблено на цій» (§ 3.1). Без цього список
	 * поступово стає звітом про минуле, який читають як звіт про теперішнє.
	 */
	isStale(id: string): boolean {
		const mark = this.marks[id];
		return !!mark && mark.version !== versionStore.currentVersion;
	}

	setVote(id: string, vote: Vote) {
		this.ensureLoaded();
		const current = this.marks[id];
		// Повторне натискання того самого стану знімає позначку: інакше
		// помилковий клік неможливо скасувати, і людина лишає неправду.
		//
		// УМОВА ПРО ВЕРСІЮ НЕ ДЕКОРАТИВНА (§ 3.3, `BETA-VOTE-UNDO`). Доти тут
		// стояло саме `?.vote === vote`, і на позначці З ІНШОЇ ЗБІРКИ повторне
		// натискання її СТИРАЛО. Тобто людина, яка приходить підтвердити торішнє
		// «працює» на новій версії, натомість його втрачала — і поступ не ріс, бо
		// стирати нічого вже не було. Тепер так знімається лише позначка ЦІЄЇ
		// збірки, а стара перепоставляється на поточній.
		if (
			current?.vote === vote &&
			current.version === versionStore.currentVersion
		) {
			delete this.marks[id];
		} else {
			this.marks[id] = { vote, version: versionStore.currentVersion };
		}
		localStorageProvider.setJson(STORAGE_KEY, this.marks);
	}

	/**
	 * Чи зведена кнопка стирання (§ 6.3, `BETA-CLEAR-TWO-STEP`).
	 *
	 * «Стерти» — ЄДИНА незворотна дія на сторінці, і стоїть вона поруч зі
	 * «Скопіювати звіт», до якого тягнуться щоразу. Ціна помилки несиметрична:
	 * година роботи проти одного зайвого кліка.
	 *
	 * Не `confirm()`: нативний діалог блокує потік, не перекладається, виглядає
	 * чужим у будь-якій темі й у headless вимагає окремого обробника.
	 */
	clearArmed = $state(false);

	/**
	 * Стирання у два кроки: перший виклик лише зводить кнопку, другий стирає.
	 * Повертає `true`, коли позначки справді зникли.
	 */
	requestClear(): boolean {
		if (!this.clearArmed) {
			this.clearArmed = true;
			this.rearmTimer();
			return false;
		}
		this.clear();
		return true;
	}

	/**
	 * Зведення знімається САМО через п'ять секунд (§ 6.3.1, `BETA-CLEAR-DISARM`).
	 *
	 * Доти `disarmClear()` існував і його ніхто не кликав, тож кнопка лишалася
	 * зведеною до перезавантаження — і наступний прихід на сторінку починався з
	 * того, що між усією роботою і порожнім списком стоїть ОДНЕ натискання.
	 * П'ять секунд — більше, ніж треба прочитати «Точно стерти?» і натиснути
	 * вдруге, і значно менше, ніж пауза між двома відвідуваннями.
	 */
	private armTimer: ReturnType<typeof setTimeout> | undefined;

	private rearmTimer() {
		clearTimeout(this.armTimer);
		this.armTimer = setTimeout(() => (this.clearArmed = false), 5000);
	}

	/** Знімає зведення, нічого не стираючи: кнопка не лишається зарядженою. */
	disarmClear() {
		clearTimeout(this.armTimer);
		this.clearArmed = false;
	}

	clear() {
		this.marks = {};
		clearTimeout(this.armTimer);
		this.clearArmed = false;
		localStorageProvider.removeItem(STORAGE_KEY);
	}

	/**
	 * Поступ ОКРЕМОЇ вкладки (§ 8.1, `BETA-TAB-PROGRESS`).
	 *
	 * Загальне «14 / 45» не відповідає на єдине питання, яке тестувальник собі
	 * ставить: чи закінчена ЦЯ вкладка. Вкладок вісім, проходять їх по одній.
	 */
	progressOf(checks: readonly { id: string }[]): {
		done: number;
		total: number;
	} {
		// `ensureLoaded()` тут НЕ кличеться, і це не оптимізація. Метод читає
		// розмітка, тобто виклик стається під час рендера, а `ensureLoaded()` пише
		// в `$state` — Svelte 5 на це кидає `state_unsafe_mutation` і сторінка
		// падає цілком (заміряно: замість чеклиста показувалася панель
		// діагностики збою). Читання робить `load()` з `onMount` сторінки, і на
		// момент першого малювання воно вже зроблене або ще не потрібне.
		const done = checks.filter(
			(check) => this.marks[check.id]?.version === versionStore.currentVersion,
		).length;
		return { done, total: checks.length };
	}

	/** Скільки пунктів позначено САМЕ на цій збірці. */
	get doneOnThisVersion(): number {
		return ALL_CHECKS.filter((c) => {
			const mark = this.marks[c.id];
			return !!mark && mark.version === versionStore.currentVersion;
		}).length;
	}

	/** Скільки позначок лишилося від інших версій. */
	get staleCount(): number {
		return ALL_CHECKS.filter((c) => this.isStale(c.id)).length;
	}

	get total(): number {
		return ALL_CHECKS.length;
	}

	/**
	 * Текст звіту.
	 *
	 * Лише позначені пункти: перелік недивленого робить звіт нечитним.
	 * Поламане — вгорі. Пункт, помічений як зламаний, але оголошений покритим
	 * автотестом, отримує окремий рядок: це звіт про дефект ТЕСТА, і новина
	 * гірша за звичайний баг, бо знецінює всі зелені прогони (§ 3).
	 */
	buildReport(now: string, lang: "uk" | "en" = "uk"): string {
		this.ensureLoaded();
		/*
		 * Мова й тема читаються з кореневого елемента, а не зі сховища
		 * налаштувань. Причина не стилістична: `SettingsStore` статично тягне
		 * `SyncService`, тобто весь SDK бази, — і щойно чеклист став досяжним із
		 * маршруту, гейт `check:build` показав SDK у критичному шляху ГОЛОВНОЇ
		 * сторінки. Чеклистові налаштування гри не потрібні; йому потрібні два
		 * рядки, які кореневий layout сам виставляє на `<html>`.
		 */
		const root =
			typeof document === "undefined" ? null : document.documentElement;
		const head = [
			`Slovko — звіт бета-тестування`,
			`версія: ${versionStore.currentVersion}`,
			`час: ${now}`,
			`браузер: ${typeof navigator === "undefined" ? "—" : navigator.userAgent}`,
			`мова інтерфейсу: ${root?.lang || "—"}`,
			`тема: ${root?.dataset.theme || "—"}`,
			"",
		];

		const order: Vote[] = ["fail", "unclear", "ok", "skip"];
		const label: Record<Vote, string> = {
			fail: "[НЕ ПРАЦЮЄ]",
			unclear: "[НЕ ЗРОЗУМІЛО]",
			ok: "[ПРАЦЮЄ]",
			skip: "[ПРОПУЩЕНО]",
		};

		const lines: string[] = [];
		for (const vote of order) {
			for (const tab of BETA_TABS) {
				for (const check of tab.checks) {
					const mark = this.marks[check.id];
					const actualVote =
						mark?.vote === ("weird" as unknown) ? "unclear" : mark?.vote;
					if (!mark || actualVote !== vote) continue;
					lines.push(`${label[vote]} ${check.id} (${tab.title.uk})`);
					lines.push(`    ${check.text[lang]}`);
					if (mark.version !== versionStore.currentVersion) {
						lines.push(`    (позначено на версії ${mark.version})`);
					}
					if (vote !== "ok" && check.coverage === "covered") {
						lines.push(`    !!! ПУНКТ ПОКРИТО АВТОТЕСТОМ ${check.test} —`);
						lines.push(`        тест не побачив цієї помилки`);
					}
					lines.push("");
				}
			}
		}

		if (lines.length === 0) lines.push("(жодного пункта не позначено)");
		return [...head, ...lines].join("\n");
	}
}

export const betaChecklistStore = new BetaChecklistStore();

/**
 * Пункти вкладки, згруповані рівнем покриття, у порядку `manual → testable →
 * covered` і зі ЗБЕРЕЖЕНИМ порядком оголошення всередині рівня: він
 * тематичний, і сортування за іншим ключем розсипало б розділи.
 */
export function groupByCoverage(checks: readonly BetaCheck[]) {
	return COVERAGE_ORDER.map((coverage) => ({
		coverage,
		checks: checks.filter((c) => c.coverage === coverage),
	})).filter((group) => group.checks.length > 0);
}
