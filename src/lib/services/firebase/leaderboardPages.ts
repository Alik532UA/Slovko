import type {
	DocumentData,
	Query,
	QueryDocumentSnapshot,
} from "firebase/firestore";
import { limit, query, startAfter } from "./sdk";
import { readDocs } from "./serverReads";

/** Межа одного запиту: `request.query.limit <= 50` у правилі `profiles`. */
export const PROFILES_PAGE = 50;
/** Скільки сторінок гортати щонайбільше: кожна — це п'ятдесят читань. */
const MAX_PAGES = 5;

/**
 * Читати впорядковані профілі, доки не набереться `wanted` придатних.
 *
 * Однієї сторінки мало там, де поріг стоїть не на тому полі, за яким сортують:
 * точність 100 % має кожен, хто відповів один раз, і п'ятдесят таких новачків
 * витісняли всіх, хто пройшов поріг за спробами. Таблиця лишалася порожньою.
 */
export async function readRankedProfiles(
	ranked: Query<DocumentData>,
	wanted: number,
	qualifies: (profile: DocumentData) => boolean,
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
	const found: QueryDocumentSnapshot<DocumentData>[] = [];
	let qualified = 0;
	for (let page = 0; page < MAX_PAGES; page++) {
		const last = found.at(-1);
		const { docs } = await readDocs(
			query(ranked, ...(last ? [startAfter(last)] : []), limit(PROFILES_PAGE)),
		);
		found.push(...docs);
		qualified += docs.filter((entry) => qualifies(entry.data())).length;
		if (qualified >= wanted || docs.length < PROFILES_PAGE) break;
	}
	return found;
}
