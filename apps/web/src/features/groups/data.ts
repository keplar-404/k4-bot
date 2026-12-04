// Sidebar group list: zustand in memory, an IndexedDB copy per user, one refresh per 30 s at most.
// A group opens as its chat, so its messages use the normal chat cache.
import { useEffect } from "react";
import { create } from "zustand";
import { api, CHATS_CHANGED } from "@/lib/api";
import { getToken } from "@/lib/auth-client";

type ListRes = Awaited<
	ReturnType<Awaited<ReturnType<typeof api.api.groups.$get>>["json"]>
>;
export type GroupItem = ListRes["groups"][number];

const FRESH_MS = 30_000;
const KEY = "k4.groups";

// Unverified JWT decode: it only scopes the local copy, as in routines/data.ts.
async function owner() {
	const token = await getToken();
	try {
		return token
			? (JSON.parse(
					atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
				).sub as string)
			: undefined;
	} catch {
		return undefined;
	}
}
function idb<T>(
	mode: IDBTransactionMode,
	op: (s: IDBObjectStore) => IDBRequest,
) {
	return new Promise<T>((resolve, reject) => {
		const open = indexedDB.open("k4-groups", 1);
		open.onupgradeneeded = () => open.result.createObjectStore("kv");
		open.onerror = () => reject(open.error);
		open.onsuccess = () => {
			const db = open.result;
			const tx = db.transaction("kv", mode);
			tx.oncomplete = tx.onabort = tx.onerror = () => db.close();
			const req = op(tx.objectStore("kv"));
			req.onsuccess = () => resolve(req.result as T);
			req.onerror = () => reject(req.error);
		};
	});
}

const useStore = create<{ list?: GroupItem[]; at: number }>(() => ({ at: 0 }));

let loading: Promise<void> | undefined;
export function loadGroups(force = false) {
	const s = useStore.getState();
	if (loading || (!force && Date.now() - s.at < FRESH_MS)) return loading;
	if (!s.list)
		void Promise.all([
			owner(),
			idb<{ owner: string; data: GroupItem[] } | undefined>("readonly", (st) =>
				st.get(KEY),
			),
		])
			.then(([me, hit]) => {
				if (hit && me && hit.owner === me && !useStore.getState().list)
					useStore.setState({ list: hit.data });
			})
			.catch(() => {});
	loading = api.api.groups
		.$get()
		.then(async (r) => {
			if (!r.ok) return;
			const { groups } = (await r.json()) as ListRes;
			useStore.setState({ list: groups, at: Date.now() });
			const me = await owner();
			if (me)
				await idb("readwrite", (st) =>
					st.put({ owner: me, data: groups }, KEY),
				);
		})
		.catch(() => {})
		.finally(() => {
			loading = undefined;
		});
	return loading;
}

export function useGroups() {
	const list = useStore((s) => s.list);
	useEffect(() => {
		void loadGroups();
		// A deleted group chat leaves the list on the next refresh.
		const onChange = () => void loadGroups(true);
		window.addEventListener(CHATS_CHANGED, onChange);
		return () => window.removeEventListener(CHATS_CHANGED, onChange);
	}, []);
	return list;
}
