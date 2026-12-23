import type { DocumentData, Query, QuerySnapshot } from "firebase/firestore";
import { NetworkError } from "#lib/errors/index.ts";
import { getDocs } from "./sdk";

/**
 * Відповідь без мережі, яка виглядає як «там порожньо».
 *
 * Без зв'язку SDK не кидає, а віддає порожній знімок із кешу, — тож сама лише
 * обробка винятків показувала б «друзів немає» тому, в кого зник інтернет.
 */
export const isUnknown = (
	snapshot: Pick<QuerySnapshot, "empty" | "metadata">,
) => snapshot.empty && snapshot.metadata.fromCache;

/** Прочитати документи; кидає й тоді, коли бази насправді не спитали. */
export async function readDocs(
	source: Query<DocumentData>,
): Promise<QuerySnapshot<DocumentData>> {
	const snapshot = await getDocs(source);
	if (isUnknown(snapshot)) throw new NetworkError();
	return snapshot;
}
