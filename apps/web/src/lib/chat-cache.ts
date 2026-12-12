import type { ClientSessionState, SessionStreamEvent } from "eve/client";
import { api } from "@/lib/api";

export type CachedChat = {
	session: ClientSessionState;
	events: SessionStreamEvent[];
};

const OWNER = "__owner";

function request<T>(
	mode: IDBTransactionMode,
	op: (s: IDBObjectStore) => IDBRequest,
): Promise<T> {
	return new Promise((resolve, reject) => {
		const open = indexedDB.open("k4-chats", 1);
		open.onupgradeneeded = () => open.result.createObjectStore("chats");
		open.onerror = () => reject(open.error);
		open.onsuccess = () => {
			const db = open.result;
			const tx = db.transaction("chats", mode);
			tx.oncomplete = tx.onabort = tx.onerror = () => db.close();
			const req = op(tx.objectStore("chats"));
			req.onsuccess = () => resolve(req.result as T);
			req.onerror = () => reject(req.error);
		};
	});
}

// Gate: no cache read before another user's chats are wiped.
let claimed: Promise<unknown> | undefined;

async function run<T>(
	mode: IDBTransactionMode,
	op: (s: IDBObjectStore) => IDBRequest,
): Promise<T | undefined> {
	try {
		await claimed;
		return await request<T>(mode, op);
	} catch {
		return undefined;
	}
}

export const getCachedChat = (id: string) =>
	run<CachedChat>("readonly", (s) => s.get(id));

export const putCachedChat = (id: string, chat: CachedChat) =>
	run("readwrite", (s) => s.put(chat, id));

export const dropCachedChat = (id: string) =>
	run("readwrite", (s) => s.delete(id));

export const clearChatCache = () => run("readwrite", (s) => s.clear());

const LIST = "__list";
export type CachedListItem = {
	id: string;
	title: string;
	admin?: boolean;
	avatar?: string | null;
	updatedAt?: string;
	blurb?: string | null;
	status?: string | null;
	attention?: number;
};
export const getCachedList = () =>
	run<CachedListItem[]>("readonly", (s) => s.get(LIST));
export const putCachedList = (list: CachedListItem[]) =>
	run("readwrite", (s) => s.put(list, LIST));

// Custom avatar shapes: content ids never change, so a copy is good forever.
export const getCachedAvatar = (id: string) =>
	run<unknown>("readonly", (s) => s.get(`avatar:${id}`));
export const putCachedAvatar = (id: string, definition: unknown) =>
	run("readwrite", (s) => s.put(definition, `avatar:${id}`));

export function claimChatCache(userId: string) {
	const previous = claimed;
	claimed = (async () => {
		await previous;
		if ((await request<string>("readonly", (s) => s.get(OWNER))) === userId)
			return;
		await request("readwrite", (s) => s.clear());
		await request("readwrite", (s) => s.put(userId, OWNER));
	})().catch(() => undefined);
	return claimed;
}

export const lastLine = (events: SessionStreamEvent[]) =>
	events.reduce((max, e) => Math.max(max, e.meta.position.line), -1);

// Deltas are skipped: eve rebuilds them from completed events.
const PROGRESS = new Set(["content.delta", "call.input", "call.progress"]);
export const recorded = (events: readonly SessionStreamEvent[]) =>
	events.filter((e) => !PROGRESS.has(e.type));

// One backend check per chat per 5 minutes.
// shortcut: a chat changed on another device shows its new turns up to 5 minutes late.
const RECHECK_MS = 5 * 60_000;
const checks = new Map<string, { at: number; res: Promise<ChatResponse> }>();
type ChatResponse = Awaited<
	ReturnType<(typeof api.api.chats)[":id"]["$get"]>
>["json"] extends () => Promise<infer B>
	? { status: number; body: B }
	: never;

export const forgetChatCheck = (id: string) => {
	for (const k of checks.keys()) if (k.startsWith(`${id}:`)) checks.delete(k);
};

export function checkChat(id: string, after?: number): Promise<ChatResponse> {
	const key = `${id}:${after ?? "all"}`;
	const now = Date.now();
	for (const [k, c] of checks) if (now - c.at > RECHECK_MS) checks.delete(k);
	const hit = checks.get(key);
	if (hit) return hit.res;
	const res = api.api.chats[":id"]
		.$get({
			param: { id },
			query: after === undefined ? {} : { after: String(after) },
		})
		.then(
			async (r) => ({ status: r.status, body: await r.json() }) as ChatResponse,
		);
	checks.set(key, { at: now, res });
	res.catch(() => checks.delete(key));
	return res;
}

export const clearChatChecks = () => checks.clear();
