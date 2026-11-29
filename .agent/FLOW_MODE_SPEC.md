# ТЗ для IDE-агента: Інтеграція третього режиму взаємодії «Потік» (`flow`) у Slovko

> **Обов'язково перед стартом:** прочитай `AGENTS.md` і `PROJECT-CONTEXT.md`. Усі інваріанти, гейти та обмеження SLOC звідти мають найвищий пріоритет.

---

## 1. Ідея та продуктова концепція режиму

### Мета
Додати третій режим взаємодії **`flow` («Потік»)** поруч із наявними **`match` («Стовпці»)** та **`swipe` («Свайп»)**.

Режим реалізує методику автоматизації усного мовлення через:
1. **Фокус на одній граматичній структурі** (наприклад, лише `Present Simple`) на знайомій побутовій лексиці A1–A2, щоб розвантажити робочу пам'ять і довести граматичний патерн до рефлексу.
2. **Інтерлівінг (змішування тем):** коли користувач обирає 2+ часи одночасно (наприклад, `Present Simple` + `Present Continuous`), граматична підказка приховується до моменту перевірки — мозок змушений щоразу самостійно обирати правильний час.
3. **Двосторонній усний тренажер із візуалізацією:** показ/озвучка речення → коротка пауза на уявлення образу й промовляння вголос → відкриття еталона з автоозвучкою TTS → самоперевірка («Знаю» / «Повторити»).
4. **Короткі сесії по 15 хвилин:** вбудований таймер зворотного відліку з фінальним підсумком сесії, щоб фіксувати завершеність тренування.
5. **Повтор складних речень усередині сесії:** речення, позначені як «Повторити», повертаються в чергу через 3–4 картки; окремо користувач може зберегти речення в системний плейліст `extra` («Додаткове вивчення»).

### Затверджений скоуп (MVP)
- **Джерело даних (`1A` + архітектурний заділ під `1D`):** повністю офлайн статичні згруповані JSON-паки (без зовнішніх API), але з єдиною Zod-схемою `FlowPackSchema` та інтерфейсом `FlowDeckSource`, щоб у наступній ітерації легко підключити генератор промпта для ШІ та імпорт кастомних JSON-паків без переписування контролера чи UI.
- **Механіка відповіді (`2A`):** усна самоперевірка у 2 кроки (Промпт → Відкрити еталон + TTS → «Повторити» / «Знаю»).
- **Інтеграція з вкладками (`3B`):** режим перевикористовує наявні вкладки в `LevelTopicModal.svelte`: **`tenses`** (головна, із розблокованою опцією `qtyMany`), **`phrases`** та **`playlists`**.
- **Мультимовність (`4B`):** усі 7 мов інтерфейсу (`uk`, `en`, `crh`, `nl`, `de`, `el`, `pl`) мають 100% паритет i18n-ключів; усі 7 мов працюють одразу на наявних `tenses` (`p1–p3`), `phrases` і `playlists`, а розширений пак `many` створюється спочатку для пари `en` / `uk` з автоматичним фолбеком на `p1–p3` для решти мовних пар.
- **Прогрес і Firebase (`5A` + `5B`):** автономна сесія без змін у `SyncService`, `ProgressStore` і правилах Firebase (`firestore.rules`). Режим самоперевірки не накручує лідерборд (узгоджено з чинним правилом у `swipe.warningMessage`). Налаштування сесії зберігаються локально через `localStorageProvider` (`slovko_flow_settings`), складні речення можна зберігати в `playlistStore` (`extra`).
- **Назва та іконка (`6C`):** українською **«Потік»**, англійською **«Flow»**, іконка `AudioLines` з `lucide-svelte`.

---

## 2. Критичні інваріанти й пастки репозиторію (НЕ зламати!)

Перед написанням коду врахуй кожне обмеження:

| Гейт / Файл | Обмеження | Як обійти правильно |
|---|---|---|
| `src/file-size.test.ts` | Нульовий запас SLOC у `GameStats.svelte` (399), `gameDataService.ts` (325), `ProgressStore.svelte.ts` (364), `SyncService.svelte.ts` (651). Нові файли: `.svelte` ≤ 300, `.svelte.ts` ≤ 300, `.ts` ≤ 250 SLOC. | У `GameStats.svelte` робити **тільки 1-до-1 заміни** (0 нових рядків). `gameDataService.ts` **не чіпати взагалі** — завантаження розширеного паку для `flow` винести в окремий `src/lib/services/flow/flowPackLoader.ts`. |
| `scripts/check-bundle.mjs` | Стеля коду ≤ 204 КБ gzip; стеля реєстру адрес `import.meta.glob` ≤ 20 КБ. | **ЗАБОРОНЕНО** створювати десятки дрібних JSON-файлів (`p4..p50.json` × 7 мов). Весь розширений пак класти в **1 згрупований файл на мову** (`src/lib/data/flow/packs/en.json`, `uk.json`) з лінивим імпортом. |
| `src/i18n-coverage.test.ts` та `translations.test.ts` | 0 відсутніх ключів; рівно 20 мертвих ключів (`KNOWN_UNUSED_KEYS = 20`); рівно 1 захардкоджений `aria-label` (`KNOWN_HARDCODED_LABELS = 1`); заборонено `$_('...') \|\| '...'`. | Кожен доданий ключ у коді мусить бути в усіх **7 файлах** `src/lib/i18n/translations/{uk,en,crh,nl,de,el,pl}.json` і реально використовуватися в коді. Усі `aria-label` — тільки через `$_("...")`. |
| `src/fluid-sizing.test.ts` | Заборонено `vh` (тільки `dvh`). Заборонено нові `@media (max-width/min-width)` всередині компонентів (ратчет 17). | Для вертикальних розмірів — тільки `dvh`. Для адаптивності нових компонентів — тільки `container-type: inline-size` на батьку й `@container (...)` на дітях. |
| `tests/e2e/reflow.spec.ts` | На ширині **320 CSS px** не має бути горизонтальної прокрутки (`scrollWidth <= innerWidth + 1`) на `home`, `?modal=levels`, `?modal=profile`. | Перевірити `SegmentedControl.svelte` із трьома кнопками (`Стовпці`, `Свайп`, `Потік`) на 320 px; зменшити `padding`/`gap` або шрифт через `@container`, щоб три кнопки гарантовано влазили без переповнення. |
| `src/a11y-static.test.ts` та `src/ui-conventions.test.ts` | Жодної значкової кнопки без `aria-label`/`title`. Поруч із `class:disabled` мусить бути `disabled` або `aria-disabled`. Жодних емодзі в `.svelte`. | Використовувати тільки `lucide-svelte`. Кожна icon-only кнопка має `aria-label={$_("...")}`. |
| `src/hotkeys.test.ts` | `acceptsShortcut(event)` обов'язковий на `svelte:window onkeydown`. `T`, `L`, `V`, `R` зарезервовані. `ArrowLeft`/`ArrowRight` зайняті в `BottomBar.svelte`. | У `FlowDeck.svelte` використовувати лише `Space` (відкрити відповідь), `ArrowUp` (Знаю), `ArrowDown` (Повторити), із перевіркою `if (!acceptsShortcut(event)) return;` та `event.preventDefault()` першим рядком гілки. |
| `src/contrast.test.ts` та `src/css-variables.test.ts` | Усі 4 теми (`dark-gray`, `light-gray`, `orange`, `green`) перевіряються статично на контраст AA та існування CSS-змінних. | Не вигадувати нові неоголошені `var(--...)`. Не ставити `color: var(--accent)` на картках і не використовувати `light-dark()` для не-колірних значень. Орієнтуватися на чинні токени (`--card-bg`, `--text-primary`, `--text-secondary`, `--text-on-card`, `--border`, `--accent`, `--status-success-solid`). |
| `src/module-reachability.test.ts` | Жодних «мертвих» файлів або неімпортованих експортів. | Усі створені файли, включно з `flowPackSchema.ts`, мусять бути підключені в робочому графі імпортів. |
| `src/svelte-core.test.ts` | Слухачі й таймери мусять зніматися; `$state` за межею серіалізації передається через `$state.snapshot(...)`. | У `FlowSessionStore.svelte.ts` перед записом у `localStorageProvider.setJson(...)` використовувати `$state.snapshot(...)` і гарантувати `clearInterval` при демонтажі `FlowDeck.svelte`. |
| `src/beta-checklist.test.ts` | Кожен стан у `APP_STATES` заявляє 1 вкладка `BETA_TABS`; `covered <= manual`; прямий апостроф `'` в `uk`; заборонені технічні слова (`testid`, `localstorage` тощо); `state.id` без `_`. | Додати стан `flow` у `appStates.ts` і прив'язати його до вкладки `game` у `src/lib/data/beta/checks.ts` із новими пунктами (`manual` + `negative`). |

---

## 3. Архітектура та карта змін

### Нові файли (усі в межах SLOC-лімітів)

```text
src/lib/
  data/
    flow/
      packs/
        en.json                        # Згрупований офлайн-пак (EN) для qty="many"
        uk.json                        # Згрупований офлайн-пак (UK) для qty="many"
  services/
    flow/
      flowPackSchema.ts                # Zod-схеми FlowPackSchema, типи FlowItem, FlowDeckSource (заділ під 1D)
      flowPackLoader.ts                # Ліниве завантаження паків (import.meta.glob) + BOM strip + валідація + кеш
      flowQueue.ts                     # Чисті функції: збірка колоди, інтерлівінг, напрямки, повтор через 3–4 картки
      flowQueue.test.ts                # Юніт-тести для логіки черги, інтерлівінгу та напрямків
      flowPackSchema.test.ts           # Юніт-тести для валідації JSON-паків та контракту 1D
  controllers/
    FlowSessionStore.svelte.ts         # Svelte 5 Runes контролер сесії (таймер, картки, налаштування в slovko_flow_settings)
  components/
    game/
      flow/
        FlowDeck.svelte                # Головний контейнер режиму Flow (монтується в +page.svelte)
        FlowControlsBar.svelte         # Компактна панель керування: таймер, напрямок, авто-TTS, лічильник
        FlowCard.svelte                # Двофазна картка: промпт -> розкриття еталона + озвучка + збереження в extra
        FlowSessionSummary.svelte      # Екран підсумку сесії (таймер 00:00 або завершення вручну)
```

### Існуючі файли, які змінюються точково
1. `src/lib/types/index.ts` — розширити `InteractionMode`.
2. `src/lib/data/schemas.ts` — розширити `AppSettingsCoreSchema` та `UrlParamsSchema`.
3. `src/lib/services/urlSyncService.ts` — перевірити й адаптувати синхронізацію `interactionMode` (спершу прочитай файл!).
4. `src/routes/+page.svelte` — додати гілку рендера `<FlowDeck />`.
5. `src/lib/components/game/GameStats.svelte` — **рівно 4 точкові заміни без збільшення SLOC**.
6. `src/lib/config/icons.ts` — додати `AudioLines` (та за потреби `Play`, `Pause`, `VolumeX`).
7. `src/lib/components/ui/SegmentedControl.svelte` — перевірити на 320 px із 3 опціями (за потреби адаптувати через `@container`).
8. `src/lib/components/navigation/LevelTopicModal.svelte` — додати 3-тю кнопку «Потік», оновити `visibleTabs`, `setInteractionMode`, передати `allowMany` у `TenseFilters`.
9. `src/lib/components/navigation/modes/TenseFilters.svelte` — додати проп `allowMany?: boolean` для розблокування `qtyMany` у режимі `flow`.
10. `src/lib/i18n/translations/{uk,en,crh,nl,de,el,pl}.json` — додати всі нові ключі (повний паритет 7 мов).
11. `src/lib/config/appStates.ts` та `src/lib/data/beta/checks.ts` — зареєструвати стан `flow` і чеклист-пункти.

---

## 4. Поетапна інструкція реалізації

### Етап 1. Типи, Zod-схеми та URL-синхронізація

1. **`src/lib/types/index.ts`**:
   Зміни тип `InteractionMode`:
   ```ts
   export type InteractionMode = "match" | "swipe" | "flow";
   ```

2. **`src/lib/data/schemas.ts`**:
   - У `AppSettingsCoreSchema`:
     ```ts
     interactionMode: z.enum(["match", "swipe", "flow"]).default("match"),
     ```
   - У `UrlParamsSchema`:
     ```ts
     interaction: z.enum(["match", "swipe", "flow"]).optional(),
     ```

3. **`src/lib/services/urlSyncService.ts`** та **`src/routes/+page.ts`**:
   - Прочитай обидва файли.
   - Переконайся, що `interactionMode === "flow"` коректно читається з `?interaction=flow` і записується назад у URL (без жорстких перевірок лише на `"match" | "swipe"`).
   - Переконайся, що при `interaction=flow` і `mode=tenses&qty=many` параметри не відкидаються.

4. **`src/lib/config/icons.ts`**:
   - Імпортуй із `lucide-svelte` та додай у `APP_ICONS`: `AudioLines`, `Play`, `Pause`, `VolumeX`, `EyeOff` (якщо якихось іще немає в `APP_ICONS`).

---

### Етап 2. Контракт даних, архітектурний заділ під `1D` та офлайн-паки (`1A`)

1. **Створи `src/lib/services/flow/flowPackSchema.ts`** (≤ 250 SLOC):
   - Опиши Zod-схему версіонованого паку (вона одразу валідує статичні файли `1A` і в майбутньому без змін валідуватиме JSON, імпортований від ШІ у `1D`):
     ```ts
     import { z } from "zod";
     import { ALL_LANGUAGES, type Language, type TenseForm, type TenseId } from "$lib/types";

     export const FlowDirectionSchema = z.enum([
       "both",
       "source-to-target",
       "target-to-source",
     ]);
     export type FlowDirection = z.infer<typeof FlowDirectionSchema>;

     export const FlowDurationSchema = z.union([
       z.literal(0),
       z.literal(5),
       z.literal(10),
       z.literal(15),
     ]);
     export type FlowDurationMinutes = z.infer<typeof FlowDurationSchema>;

     export const FlowSettingsSchema = z.object({
       direction: FlowDirectionSchema.default("both"),
       durationMinutes: FlowDurationSchema.default(15),
       autoSpeakPrompt: z.boolean().default(false),
       autoSpeakAnswer: z.boolean().default(true),
     });
     export type FlowSettings = z.infer<typeof FlowSettingsSchema>;

     export const FlowPackEntrySchema = z.object({
       id: z.string().min(1),
       tense: z.string().min(1),
       form: z.enum(["aff", "neg", "ques"]),
       text: z.string().min(1).max(240),
     });

     /**
      * Версіонована схема паку для режиму Flow.
      * Використовується для валідації вбудованих офлайн-паків (1A)
      * і слугує стабільним контрактом для майбутнього імпорту JSON від ШІ (1D).
      */
     export const FlowPackSchema = z.object({
       app: z.literal("SlovkoFlow"),
       version: z.literal(1),
       language: z.enum(ALL_LANGUAGES),
       entries: z.array(FlowPackEntrySchema).min(1),
     });
     export type FlowPack = z.infer<typeof FlowPackSchema>;

     export interface FlowItem {
       id: string;
       wordKey: string;
       sourceText: string;
       targetText: string;
       sourceLanguage: Language;
       targetLanguage: Language;
       /** Заповнюється для режиму tenses (потрібно для прихованої підказки при інтерлівінгу) */
       tenseId?: TenseId | string;
       form?: TenseForm;
       /** true для речень із вбудованого flow-паку (при збереженні в extra записуються як CustomWord) */
       isPackItem: boolean;
     }

     export interface FlowCardInstance {
       instanceId: string;
       item: FlowItem;
       promptText: string;
       answerText: string;
       promptLanguage: Language;
       answerLanguage: Language;
       isRetry: boolean;
     }

     /**
      * Абстракція джерела колоди (заділ під 1D: CustomJsonFlowSource / AiPromptImportSource).
      */
     export interface FlowDeckSource {
       readonly id: string;
       loadItems(): Promise<FlowItem[]>;
     }
     ```

2. **Створи офлайн-паки `src/lib/data/flow/packs/en.json` та `src/lib/data/flow/packs/uk.json`**:
   - **Формат:** відповідає `FlowPackSchema` (`app: "SlovkoFlow"`, `version: 1`, `language: "en" | "uk"`).
   - **Вимоги до контенту:**
     - Загальний набір ідентичних `id` в обох файлах (наприклад, `f01_ps_aff`, `f01_ps_neg`, `f01_ps_ques` тощо).
     - Охопити щонайменше **6 найуживаніших розмовних часів**:
       - `present_simple`
       - `present_continuous`
       - `past_simple`
       - `past_continuous`
       - `future_simple`
       - `present_perfect`
     - Для кожного з цих 6 часів додати **щонайменше 9–12 різних побутових речень** (по 3–4 на кожну форму `aff`, `neg`, `ques`, разом ~60–72+ пар речень у 2 файлах).
     - Лексика — базова, частотна (A1–A2: кава, робота, дім, друзі, книжка, фільм, магазин, погода, прогулянка, музика, телефон), короткі природні розмовні речення з чіткими часовими маркерами (*every day, right now, yesterday, tomorrow, already*), щоб користувач міг уявити ситуацію як картинку.
     - Український переклад має бути живим і природним (без кальок і без канцеляризмів), а часові відтінки (`Present Simple` vs `Present Continuous`, `Past Simple` vs `Present Perfect`) мають бути однозначно зрозумілими з контексту українського речення.
     - Файли зберегти в UTF-8 **без BOM** та з **LF** (`\n`, вимога `src/eol.test.ts`).

3. **Створи `src/lib/services/flow/flowPackLoader.ts`** (≤ 250 SLOC):
   - Використовуй **окремий вузький glob**, який не торкається `wordService.ts`:
     ```ts
     const flowPackModules = import.meta.glob<string>("../../data/flow/packs/*.json", {
       query: "?raw",
       import: "default",
     });
     ```
   - Реалізуй `loadFlowPack(language: Language): Promise<FlowPack | null>`:
     - Кешування в `Map<Language, FlowPack | null>`.
     - Видалення можливого BOM перед `JSON.parse`.
     - Валідація через `FlowPackSchema.safeParse(...)`; при помилці — `logService.warn("data", ...)` і повернення `null`.
     - Якщо для мови немає файлу (наприклад, `de`, `nl`, `pl`, `el`, `crh`) — тихо повертає `null` (не кидає виняток!).
   - Реалізуй `loadFlowPackItems(sourceLanguage, targetLanguage, tenses, forms): Promise<FlowItem[]>`:
     - Завантажує паки для `sourceLanguage` і `targetLanguage` паралельно.
     - Якщо хоча б одного паку немає — повертає `[]` (тоді `flowQueue.ts` автоматично використає наявні `p1–p3` з `gameData`, забезпечуючи роботу всіх 7 мов без порожнього екрана!).
     - Зіставляє записи за `entry.id`, фільтрує за `tenses.includes(entry.tense)` та `forms.includes(entry.form)`, формує `FlowItem[]` із `isPackItem: true`.

---

### Етап 3. Логіка черги, інтерлівінгу та повторів (`flowQueue.ts`)

**Створи `src/lib/services/flow/flowQueue.ts`** (чистий `.ts`, ≤ 250 SLOC, жодних рун і DOM):
1. `buildItemsFromGameData(gameData: GameData): FlowItem[]`:
   - Перетворює `gameData.words` на унікальні `FlowItem[]` (дедуплікація за `wordKey`), використовуючи `getTranslation` для `sourceLanguage` і `targetLanguage`.
   - Якщо `wordKey` має формат `t.{pId}.{tenseId}.{form}`, розпарсює `tenseId` та `form` із ключа.
   - `isPackItem: false`.
2. `mergeFlowItems(baseItems: FlowItem[], packItems: FlowItem[]): FlowItem[]`:
   - Об'єднує обидва масиви, видаляючи дублікати за нормалізованим текстом пари (`sourceText.toLowerCase() + "|" + targetText.toLowerCase()`).
3. `createDeckSource(baseItems: FlowItem[], packItems: FlowItem[]): FlowDeckSource`:
   - Повертає об'єкт, що реалізує `FlowDeckSource` (`id: "builtin"`, `async loadItems() { return mergeFlowItems(baseItems, packItems); }`).
4. `buildSessionQueue(items: FlowItem[], direction: FlowDirection): FlowCardInstance[]`:
   - Перемішує `items` (Fisher–Yates).
   - При `direction === "source-to-target"`: `prompt = sourceText`, `answer = targetText`.
   - При `direction === "target-to-source"`: `prompt = targetText`, `answer = sourceText`.
   - При `direction === "both"`: чергує або збалансовано розподіляє 50/50 обидва напрямки по перемішаній колоді (щоб в одній сесії рівномірно тренувалися обидва боки, як у методі).
   - Кожному екземпляру присвоює унікальний `instanceId` (лічильник або `${item.id}_${idx}_${direction}`).
5. `requeueCard(queue: FlowCardInstance[], currentIndex: number, card: FlowCardInstance, offset = 3): FlowCardInstance[]`:
   - Створює новий масив, де копія `card` (із `isRetry: true` та новим `instanceId`) вставляється на позицію `Math.min(queue.length, currentIndex + 1 + offset)`.
   - Якщо черга закінчилася і залишилися лише картки, гарантує, що картка додається в кінець черги.
6. `shouldHideGrammarHint(mode: string, selectedTenses: string[]): boolean`:
   - Повертає `true`, коли `mode === "tenses"` і `selectedTenses.length > 1` (режим інтерлівінгу: до натискання «Показати відповідь» час не показується!).

---

### Етап 4. Стейт-контролер сесії (`FlowSessionStore.svelte.ts`)

**Створи `src/lib/controllers/FlowSessionStore.svelte.ts`** (≤ 300 SLOC, виключно Svelte 5 Runes):
- **Ключ локального сховища:** `const STORAGE_KEY = "flow_settings";` через `localStorageProvider` (у браузері стане `slovko_flow_settings`). **Жодного прямого `localStorage`!**
- **Стан (`$state`):**
  - `settings: FlowSettings` (гідрація в конструкторі через `FlowSettingsSchema.safeParse`, збереження через `localStorageProvider.setJson(STORAGE_KEY, $state.snapshot(this.settings))`).
  - `items: FlowItem[]` — повний набір елементів поточної теми.
  - `queue: FlowCardInstance[]` — активна черга карток.
  - `currentIndex: number` — індекс поточної картки.
  - `isRevealed: boolean` — чи показана відповідь.
  - `isRunning: boolean` — чи йде таймер.
  - `isCompleted: boolean` — чи завершена сесія.
  - `remainingSeconds: number` — скільки секунд лишилося (при `durationMinutes === 0` не рахує вниз, а веде `elapsedSeconds`).
  - `elapsedSeconds: number` — скільки секунд реально тренувалися.
  - `stats`: `{ reviewed: number; known: number; repeated: number; }`.
  - `savedExtraIds: string[]` — масив `item.id`, уже доданих у `extra` в цій сесії (щоб підсвітити кнопку закладки).
- **Похідні (`$derived`):**
  - `currentCard`: `this.queue[this.currentIndex] ?? null`
  - `accuracy`: `reviewed > 0 ? Math.round((known / reviewed) * 100) : 100`
  - `isTimerEnabled`: `this.settings.durationMinutes > 0`
- **Методи:**
  - `startSession(items: FlowItem[])`: скидає статистику, будує чергу через `buildSessionQueue(items, this.settings.direction)`, виставляє `remainingSeconds = this.settings.durationMinutes * 60`, запускає інтервал (1 сек), при `autoSpeakPrompt` озвучує першу картку.
  - `reveal()`: виставляє `isRevealed = true`; якщо `autoSpeakAnswer` — викликає `speakText(card.answerText, card.answerLanguage)`.
  - `markKnown()`: інкрементує `reviewed` та `known`, переходить до наступної картки (якщо черга скінчилася, а час іще є — автоматично дозаповнює новим перемішаним колом `buildSessionQueue(this.items, ...)`!).
  - `markRepeat()`: інкрементує `reviewed` та `repeated`, вставляє картку назад у чергу через `requeueCard(..., 3)`, переходить до наступної картки.
  - `saveCurrentToExtra()`:
    - Якщо `card.item.isPackItem === false`: викликає `playlistStore.addWordToPlaylist("extra", card.item.wordKey)`.
    - Якщо `card.item.isPackItem === true`: зберігає як `CustomWord` (`{ id: \`flow-${card.item.id}\`, left: card.item.sourceText, right: card.item.targetText }`) у `playlistStore.addWordToPlaylist("extra", customWord)`, щоб це речення повноцінно відкривалося і в плейлістах!
    - Показує тост `notificationStore.success(...)` або маркує стан збереження.
  - `togglePause()`, `extendSession(minutes = 5)`, `finishEarly()`, `restartSession()`.
  - `setDirection(dir: FlowDirection)`: оновлює `settings`, зберігає, перебудовує решту черги під новий напрямок.
  - `setDuration(minutes: FlowDurationMinutes)`: оновлює `settings`, зберігає, перераховує таймер.
  - `toggleAutoSpeakPrompt()`, `toggleAutoSpeakAnswer()`.
  - `destroy()`: обов'язково викликає `clearInterval` і `stopSpeech()`. Викликається у cleanup-функції `$effect` в `FlowDeck.svelte`.

---

### Етап 5. UI-компоненти режиму «Потік»

Усі 4 компоненти живуть у `src/lib/components/game/flow/`.
**Обов'язкові CSS-правила для всіх нових компонентів:**
- Жодних `vh` — тільки `dvh`.
- Жодних `@media (max-width/min-width)` — тільки `container-type: inline-size` і `@container`.
- Жодних емодзі — тільки `lucide-svelte`.
- Усі кнопки з іконкою мають `aria-label={$_("...")}`.
- Для контрасту в усіх 4 темах (`dark-gray`, `light-gray`, `orange`, `green`): текст на картках використовує `--text-primary` / `--text-on-card` / `--text-secondary`, позитивна кнопка використовує `--status-success-solid` (із білим текстом, перевірений контраст 5,02:1 у всіх темах!), нейтральна кнопка — `--bg-secondary` із `--text-primary` і `--border`, акцентна — `--accent` із `white` (`--text-on-accent`).

#### 5.1. `FlowControlsBar.svelte` (≤ 250 SLOC)
- Компактна панель у верхній частині `FlowDeck`:
  - **Таймер** (`data-testid="flow-timer-display"`): показує `MM:SS` (або значок нескінченності при `0`) + кнопку Пауза/Старт (`data-testid="flow-timer-toggle-btn"`).
  - **Тривалість** (`data-testid="flow-duration-btn"`): циклічний перемикач або компактні чіпси `5 / 10 / 15 / ∞` (один клік міняє пресет або відкриває міні-поповер/ряд чіпсів). Найчистіше для 320 px — компактний циклічний перемикач або 2-й рядок налаштувань.
  - **Напрямок** (`data-testid="flow-direction-btn"`): циклічно перемикає `both` (`EN ⇄ UK`), `target-to-source` (`UK → EN`), `source-to-target` (`EN → UK`) — з реальними кодами обраних мов (`sourceLanguage.toUpperCase()`, `targetLanguage.toUpperCase()`).
  - **Авто-озвучка** (`data-testid="flow-autospeak-btn"`): перемикач `autoSpeakAnswer` (`Volume2` / `VolumeX`).
  - **Лічильник сесії** (`data-testid="flow-session-counter"`): скільки пройдено речень (`known / reviewed`).

#### 5.2. `FlowCard.svelte` (≤ 260 SLOC)
- Props: `card: FlowCardInstance`, `isRevealed: boolean`, `hideGrammarBeforeReveal: boolean`, `isSavedExtra: boolean`, колбеки `onreveal`, `onrepeat`, `onknow`, `onsaveextra`.
- **Верх картки:**
  - Мовний бейдж промпту (наприклад, `UK` / `EN`) + кнопка озвучити промпт (`data-testid="flow-speak-prompt-btn"`).
  - Граматичний бейдж (`tenses.{tenseId}` + `tenses.forms.{form}`):
    - Якщо `hideGrammarBeforeReveal && !isRevealed`: показує прихований чіп із іконкою `HelpCircle` / `EyeOff` (`$_("flow.guessTense")`), щоб користувач сам визначав час!
    - Після `isRevealed` (або коли обрано лише 1 час): показує реальний час і форму (`data-testid="flow-grammar-badge"`).
  - Якщо `card.isRetry === true`, показує компактний бейдж «Повтор» (`data-testid="flow-retry-badge"`).
- **Центр картки (клікабельна зона або окрема кнопка розкриття — уникай вкладених `<button>` усередині `<button>`!):**
  - *Важливо для `axe` (`nested-interactive`):* НЕ роби всю картку `<button>`, якщо всередині є кнопки TTS чи закладки! Використовуй `<article class="flow-card">` з окремою великою кнопкою «Показати переклад» (`data-testid="flow-reveal-btn"`) у фазі промпту.
  - Текст промпту (`data-testid="flow-prompt-text"`), адаптивний шрифт `clamp(...)`, `text-wrap: balance`.
  - До розкриття: спокійна підказка «Уявіть ситуацію й промовте вголос» (`data-testid="flow-visualize-hint"`) та головна кнопка «Показати відповідь» (`data-testid="flow-reveal-btn"`).
  - Після розкриття: розділювач + блок еталонної відповіді (`data-testid="flow-answer-text"`), кнопка повторної озвучки відповіді (`data-testid="flow-speak-answer-btn"`) і кнопка «Зберегти в Додаткове» (`data-testid="flow-save-extra-btn"`, іконка `Bookmark`, підсвічена якщо `isSavedExtra`).
- **Низ картки (у фазі `isRevealed`):**
  - Дві рівні кнопки:
    - «Повторити» (`data-testid="flow-repeat-btn"`, іконка `RotateCcw`) — повертає картку через 3–4 кроки.
    - «Знаю» (`data-testid="flow-know-btn"`, іконка `Check`, фон `--status-success-solid`) — зараховує в сесію.

#### 5.3. `FlowSessionSummary.svelte` (≤ 200 SLOC)
- Показується, коли `flowSessionStore.isCompleted === true` (`data-testid="flow-summary-card"`).
- Відображає: час тренування, всього речень, «Знаю» / «Повторити», точність %.
- Кнопки дій:
  - «+5 хв» (`data-testid="flow-extend-btn"`)
  - «Нова сесія» (`data-testid="flow-restart-btn"`)
  - «Змінити тему» (`data-testid="flow-change-topic-btn"` → `navigationState.openModal("levels")`)

#### 5.4. `FlowDeck.svelte` (≤ 250 SLOC)
- Props: `gameData?: GameData`.
- Реактивно (`$effect` + `untrack` за шаблоном `SwipeDeck.svelte`) відстежує зміну `gameData?.settings`:
  1. Будує `baseItems = buildItemsFromGameData(gameData)`.
  2. Якщо `gameData.settings.mode === "tenses"` і `gameData.settings.tenseQuantity === "many"`: асинхронно довантажує `packItems = await loadFlowPackItems(...)`.
  3. Через `createDeckSource(baseItems, packItems).loadItems()` отримує підсумковий масив і запускає `flowSessionStore.startSession(items)`.
  4. Якщо для `tenseQuantity === "many"` у поточній мовній парі немає розширеного паку (`packItems.length === 0`), показує ненав'язливий інфо-бейдж про фолбек на базові фрази (`flow.packFallbackHint`), а не помилку!
- Cleanup `$effect`: при демонтажі викликає `flowSessionStore.destroy()`.
- **Клавіатура (`<svelte:window onkeydown={handleKeydown} />`):**
  ```ts
  function handleKeydown(event: KeyboardEvent) {
    if (!acceptsShortcut(event)) return;
    if (flowSessionStore.isCompleted || !flowSessionStore.currentCard) return;

    if (event.code === "Space") {
      event.preventDefault();
      if (!flowSessionStore.isRevealed) {
        flowSessionStore.reveal();
      } else {
        speakText(
          flowSessionStore.currentCard.answerText,
          flowSessionStore.currentCard.answerLanguage,
        );
      }
    } else if (event.code === "ArrowUp" && flowSessionStore.isRevealed) {
      event.preventDefault();
      flowSessionStore.markKnown();
    } else if (event.code === "ArrowDown" && flowSessionStore.isRevealed) {
      event.preventDefault();
      flowSessionStore.markRepeat();
    }
  }
  ```
  *(Уникає конфлікту з `ArrowLeft`/`ArrowRight` у `BottomBar.svelte` та з `T`/`L`/`V`/`R` у `hotkeys.test.ts`.)*
- Стан порожньої колоди (`data-testid="game-empty-message"`): ідентично до `SwipeDeck.svelte` (показує підказку для порожнього плейліста або `levels.underConstruction`).
- Головний контейнер: `<section class="flow-board" role="main" tabindex="-1" aria-label={$_("a11y.flowBoard")} data-testid="flow-board-container">`.

---

### Етап 6. Інтеграція в існуючі компоненти (мінімальні точкові правки)

1. **`src/routes/+page.svelte`**:
   - Імпортуй `FlowDeck from "$lib/components/game/flow/FlowDeck.svelte";`.
   - У гілці рендера заміни `if/else` на 3 режими:
     ```svelte
     {#if data.gameSettings.interactionMode === "swipe"}
       <SwipeDeck gameData="{data.gameData" undefined} ||/>
     {:else if data.gameSettings.interactionMode === "flow"}
       <FlowDeck gameData="{data.gameData" undefined} ||/>
     {:else}
       <GameBoard gameData="{data.gameData" undefined} ||/>
     {/if}
     ```

2. **`src/lib/components/game/GameStats.svelte`** (**КРИТИЧНО: 0 нових SLOC! Стеля = 399**):
   Зроби рівно 4 точкові заміни рядків (без додавання нових рядків):
   - `{#if settingsStore.value.interactionMode !== "swipe"}` → `{#if settingsStore.value.interactionMode === "match"}` (блок стріку й точності)
   - `{#if settingsStore.value.interactionMode === "swipe"}` → `{#if settingsStore.value.interactionMode !== "match"}` (кнопка попередження про неврахування в загальний рейтинг)
   - `{#if settingsStore.value.interactionMode !== "swipe"}` → `{#if settingsStore.value.interactionMode === "match"}` (кнопки learningMode та hint)
   - `centered={settingsStore.value.interactionMode === "swipe"}` → `centered={settingsStore.value.interactionMode !== "match"}` (центрування меню)

3. **`src/lib/components/navigation/modes/TenseFilters.svelte`**:
   - Додай опціональний проп `allowMany?: boolean` зі значенням за замовчуванням `false`.
   - В опціях `SegmentedControl` для `many`:
     ```ts
     {
       id: "many",
       label: "tenses.qtyMany",
       testId: "tense-qty-many",
       disabled: !allowMany,
       title: allowMany ? undefined : "tenses.underConstruction",
     }
     ```

4. **`src/lib/components/navigation/LevelTopicModal.svelte`**:
   - Імпортуй `AudioLines` із `lucide-svelte` та `InteractionMode` із `$lib/types/index`.
   - Онови `interactionOptions`:
     ```ts
     const interactionOptions = [
       { id: "match", label: "interaction.match", icon: Layers, testId: "btn-match" },
       { id: "swipe", label: "interaction.swipe", icon: Gamepad2, testId: "btn-swipe" },
       { id: "flow", label: "interaction.flow", icon: AudioLines, testId: "btn-flow" },
     ];
     ```
   - Онови `visibleTabs`:
     ```ts
     const visibleTabs = $derived(
       TABS.filter((tab) => {
         const mode = settingsStore.value.interactionMode;
         if (mode === "match") return true;
         if (mode === "swipe") return tab.id === "levels" || tab.id === "topics";
         return tab.id === "tenses" || tab.id === "phrases" || tab.id === "playlists";
       }),
     );
     ```
   - Онови `setInteractionMode(mode: InteractionMode)`:
     ```ts
     function setInteractionMode(mode: InteractionMode) {
       settingsStore.setInteractionMode(mode);
       if (mode === "swipe" && ["phrases", "tenses", "playlists"].includes(activeTab)) {
         navigationState.setTab("levels");
       } else if (mode === "flow" && ["levels", "topics"].includes(activeTab)) {
         navigationState.setTab("tenses");
       }
     }
     ```
   - У розмітці `TenseFilters` передай `allowMany={settingsStore.value.interactionMode === "flow"}`.
   - У `SegmentedControl` для `interaction-toggle` заміни `onchange={(id) => setInteractionMode(id as InteractionMode)}`.
   - **Перевір `src/lib/components/ui/SegmentedControl.svelte` на 320 px:**
     - Відкрий `SegmentedControl.svelte` і перевір, як поводяться 3 елементи з іконками всередині `BaseModal` при ширині вьюпорту `320px`.
     - За потреби додай `container-type: inline-size` на обгортку і `@container (max-width: 320px)` для зменшення горизонтальних `padding`/`gap` та `font-size`, щоб `tests/e2e/reflow.spec.ts` гарантовано пройшов із `scrollWidth <= 321`.

---

### Етап 7. Локалізація (усі 7 мов із 100% паритетом)

Додай нові ключі **одночасно в усі 7 файлів** `src/lib/i18n/translations/{uk,en,crh,nl,de,el,pl}.json`.
Жоден доданий ключ не має лишитися невикористаним у коді!

Перелік ключів (на прикладі `uk.json` та `en.json`; для `pl`, `de`, `nl`, `el`, `crh` зробити точні природні переклади):

```json
{
  "a11y": {
    "flowBoard": "Тренування речень у режимі Потік",
    "flowControls": "Налаштування сесії Потік",
    "flowTimerToggle": "Пауза або продовження таймера",
    "flowDuration": "Тривалість сесії",
    "flowDirection": "Напрямок перекладу",
    "flowAutoSpeak": "Автоматичне озвучення відповіді",
    "flowSaveExtra": "Зберегти речення в додаткове вивчення"
  },
  "interaction": {
    "flow": "Потік"
  },
  "flow": {
    "visualizeHint": "Уявіть ситуацію й промовте вголос",
    "showAnswer": "Показати відповідь",
    "repeat": "Повторити",
    "know": "Знаю",
    "retryBadge": "Повтор",
    "guessTense": "Визначте час",
    "directionBoth": "Обидва боки",
    "noTimer": "Без таймера",
    "minutesShort": "{n} хв",
    "savedToExtra": "Додано в «Додаткове вивчення»",
    "packFallbackHint": "Для цієї мовної пари використовуються базові речення",
    "summaryTitle": "Сесію завершено",
    "summaryReviewed": "Опрацьовано",
    "summaryKnown": "Впевнено",
    "summaryRepeated": "На повтор",
    "summaryAccuracy": "Точність",
    "extendFiveMin": "+5 хв",
    "restart": "Нова сесія",
    "changeTopic": "Змінити тему"
  }
}
```

Англійський еталон (`en.json`):
```json
{
  "a11y": {
    "flowBoard": "Flow sentence practice board",
    "flowControls": "Flow session controls",
    "flowTimerToggle": "Pause or resume timer",
    "flowDuration": "Session duration",
    "flowDirection": "Translation direction",
    "flowAutoSpeak": "Auto-speak answer",
    "flowSaveExtra": "Save sentence to extra practice"
  },
  "interaction": {
    "flow": "Flow"
  },
  "flow": {
    "visualizeHint": "Picture the scene and say it aloud",
    "showAnswer": "Show answer",
    "repeat": "Repeat",
    "know": "Know",
    "retryBadge": "Retry",
    "guessTense": "Guess the tense",
    "directionBoth": "Both ways",
    "noTimer": "No timer",
    "minutesShort": "{n} min",
    "savedToExtra": "Added to Extra practice",
    "packFallbackHint": "Using base sentences for this language pair",
    "summaryTitle": "Session complete",
    "summaryReviewed": "Practiced",
    "summaryKnown": "Confident",
    "summaryRepeated": "Repeated",
    "summaryAccuracy": "Accuracy",
    "extendFiveMin": "+5 min",
    "restart": "New session",
    "changeTopic": "Change topic"
  }
}
```

> **Увага:** перевір у коді `FlowDeck` / `FlowCard` / `FlowControlsBar` / `FlowSessionSummary`, що КОЖЕН із перелічених ключів реально викликається через `$_("...")`. Якщо якийсь ключ не знадобився — видали його з усіх 7 словників, інакше впаде `i18n-coverage.test.ts` (`KNOWN_UNUSED_KEYS = 20`).

---

### Етап 8. Стан застосунку, чеклист бета-тестування та автотести

1. **`src/lib/config/appStates.ts`**:
   Додай новий стан у `APP_STATES` (id без підкреслень!):
   ```ts
   {
     id: "flow",
     path: "?interaction=flow&mode=tenses&tense=present_simple",
     marker: "flow-board-container",
     label: { uk: "Режим Потік", en: "Flow mode" },
   },
   ```
   *(Автоматично підхопиться в `tests/e2e/invariants.spec.ts` для перевірки унікальності `data-testid`!)*

2. **`src/lib/data/beta/checks.ts`**:
   - У вкладці `id: "game"` онови `states: ["game", "flow"]`.
   - Додай нові перевірки `game_8`, `game_9`, `game_10` (усі з `coverage: "manual"`, прямий апостроф `'`, без внутрішніх технічних слів, і обов'язково з існуючим `testid`, якщо в `uk` є слово «натисніть»):
     - `game_8` (`manual`, `testid: "btn-flow"`): у вікні вибору режиму натисніть «Потік», оберіть один або два часи та почніть тренування; відкрийте відповідь і перевірте, що вмикається озвучення й з'являються кнопки «Повторити» та «Знаю».
     - `game_9` (`manual`, `negative: true`, `testid: "flow-reveal-btn"`): оберіть одночасно два граматичні часи в режимі «Потік»; до натискання кнопки показу відповіді назва конкретного часу НЕ мусить підказуватися на картці.
     - `game_10` (`manual`, `testid: "flow-repeat-btn"`): натисніть «Повторити» на картці в режимі «Потік»; те саме речення мусить повернутися на екран через кілька карток із позначкою повтору.

3. **`tests/e2e/reflow.spec.ts`**:
   - Додай стан `flow` (`{ key: "flow", path: "?interaction=flow&mode=tenses&tense=present_simple", marker: "flow-board-container" }`) у масив `STATES`, щоб гарантувати відсутність горизонтального скролу на 320 px і в новому режимі.

4. **Нові юніт-тести (Vitest, `// @vitest-environment node`):**
   - `src/lib/services/flow/flowPackSchema.test.ts`:
     - валідує реальні `src/lib/data/flow/packs/en.json` та `uk.json` через `FlowPackSchema`;
     - перевіряє 100% збіг множини `id`, `tense` і `form` між `en.json` та `uk.json`;
     - перевіряє, що невалідний JSON відхиляється схемою (контракт для майбутнього `1D`).
   - `src/lib/services/flow/flowQueue.test.ts`:
     - перевіряє збалансований розподіл напрямків при `direction: "both"`;
     - перевіряє вставку картки через 3–4 кроки в `requeueCard(...)`;
     - перевіряє `shouldHideGrammarHint(...)` (`false` для 1 часу, `true` для 2+ часів);
     - перевіряє дедуплікацію при злитті `mergeFlowItems(...)`.

---

## 5. Обов'язкова матриця верифікації

Запусти **всі** команди послідовно та переконайся в реальному зеленому результаті кожної (не припускай, а прочитай вивід і код виходу):

```bash
npm run check
npm run lint
npm run i18n:check
npm run test:unit
npm run build
npm run check:build
npm run check:bundle
npm run test:e2e
```

### Критерії приймання (Definition of Done)
1. У вікні вибору режимів (`?modal=levels`) відображаються 3 режими: **«Стовпці»**, **«Свайп»**, **«Потік»**, які на ширині **320 px** не створюють горизонтального скролу (`reflow.spec.ts` зелений).
2. У режимі «Потік» доступні вкладки **«Часи»** (з активною опцією «Багато фраз»), **«Фрази»** та **«Плейлісти»**.
3. Картка працює у 2 фази (промпт із паузою на візуалізацію → розкриття еталона + озвучення TTS → «Повторити» / «Знаю»), а при міксі 2+ часів граматична мітка прихована до розкриття.
4. Працюють таймер 15 хв (пауза/продовження/підсумок/+5 хв), перемикач напрямків (`L1 → L2`, `L2 → L1`, `Обидва боки`), повтор складних речень через 3–4 картки та збереження в плейліст `extra`.
5. Усі 7 мов інтерфейсу проходять `npm run i18n:check` і `src/i18n-coverage.test.ts` із 0 помилок.
6. Жоден наявний файл із `OVERSIZE_CEILINGS` не перевищив свою стелю, а всі нові файли вклалися в орієнтири SLOC (`file-size.test.ts` зелений).
7. `check:build`, `check:bundle` та весь `test:e2e` (включно з `invariants`, `reflow`, `a11y`, `smoke`) проходять без помилок.