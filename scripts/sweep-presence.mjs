/**
 * Періодичне прибирання застарілих вузлів RTDB (`discovery` і `signals`).
 *
 * За замовчуванням працює в режимі dry-run: лише звітує кількість застарілих
 * записів. Передайте `--apply`, щоб видалити знайдені записи через RTDB REST.
 *
 * Запуск:
 *   node scripts/sweep-presence.mjs --help
 *   GOOGLE_APPLICATION_CREDENTIALS=… node scripts/sweep-presence.mjs [--apply]
 */
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";

const CONFIG_SOURCE = "src/lib/services/firebase/config.ts";
const args = process.argv.slice(2);

if (args.includes("--help") || args.includes("-h")) {
	console.log(
		"Використання: node scripts/sweep-presence.mjs [--apply] [--discovery-ttl-ms=7200000] [--signals-ttl-ms=604800000]",
	);
	process.exit(0);
}

const apply = args.includes("--apply");
const readMsArg = (prefix, fallback) => {
	const raw = args.find((a) => a.startsWith(prefix))?.slice(prefix.length);
	const parsed = raw ? Number(raw) : Number.NaN;
	return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const DISCOVERY_TTL_MS = readMsArg("--discovery-ttl-ms=", 2 * 60 * 60 * 1000);
const SIGNALS_TTL_MS = readMsArg("--signals-ttl-ms=", 7 * 24 * 60 * 60 * 1000);
const KEY_FILE = process.env.GOOGLE_APPLICATION_CREDENTIALS;

if (!KEY_FILE) {
	console.error("Потрібен GOOGLE_APPLICATION_CREDENTIALS.");
	process.exit(2);
}

const configSource = readFileSync(CONFIG_SOURCE, "utf8");
const databaseUrl = /databaseURL:\s*["']([^"']+)["']/.exec(configSource)?.[1];
if (!databaseUrl) {
	console.error(`У ${CONFIG_SOURCE} немає databaseURL.`);
	process.exit(2);
}

const key = JSON.parse(readFileSync(KEY_FILE, "utf8"));
const base64url = (s) =>
	Buffer.from(s)
		.toString("base64")
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");

async function fetchAccessToken() {
	const now = Math.floor(Date.now() / 1000);
	const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
	const claims = base64url(
		JSON.stringify({
			iss: key.client_email,
			scope:
				"https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email",
			aud: "https://oauth2.googleapis.com/token",
			iat: now,
			exp: now + 3600,
		}),
	);
	const sign = createSign("RSA-SHA256");
	sign.update(`${header}.${claims}`);
	const res = await fetch("https://oauth2.googleapis.com/token", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
			assertion: `${header}.${claims}.${sign.sign(key.private_key, "base64url")}`,
		}),
	});
	const body = await res.json();
	if (!res.ok) throw new Error(`auth failed: ${res.status}`);
	return body.access_token;
}

const accessToken = await fetchAccessToken();
const rtdbFetch = async (path, init = {}) => {
	const res = await fetch(`${databaseUrl}/${path}.json`, {
		...init,
		headers: {
			Authorization: `Bearer ${accessToken}`,
			...(init.headers ?? {}),
		},
	});
	if (!res.ok) throw new Error(`RTDB ${path} -> ${res.status}`);
	return res.json();
};

const now = Date.now();
const stalePaths = [];

const discovery = (await rtdbFetch("discovery")) ?? {};
for (const [uid, entry] of Object.entries(discovery)) {
	const ts = Number(entry?.timestamp ?? 0);
	if (!ts || now - ts > DISCOVERY_TTL_MS) stalePaths.push(`discovery/${uid}`);
}

const signals = (await rtdbFetch("signals")) ?? {};
for (const [targetUid, inbox] of Object.entries(signals)) {
	if (!inbox || typeof inbox !== "object") continue;
	for (const [senderUid, entry] of Object.entries(inbox)) {
		const ts = Number(entry?.timestamp ?? 0);
		if (!ts || now - ts > SIGNALS_TTL_MS)
			stalePaths.push(`signals/${targetUid}/${senderUid}`);
	}
}

console.log(
	`Знайдено застарілих RTDB-записів: ${stalePaths.length} (dry-run=${!apply})`,
);
if (apply) {
	for (const path of stalePaths) {
		await rtdbFetch(path, { method: "DELETE" });
	}
	console.log(`Видалено: ${stalePaths.length}`);
}
