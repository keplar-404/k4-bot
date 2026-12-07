// Sidebar group list: zustand in memory, an IndexedDB copy per user, one refresh per 30 s at most.
// A group opens as its chat, so its messages use the normal chat cache.
import { useEffect } from "react";
import { create } from "zustand";
import { api, CHATS_CHANGED } from "@/lib/api";
import { idb as openIdb, owner } from "@/lib/idb";

type ListRes = Awaited<
	ReturnType<Awaited<ReturnType<typeof api.api.groups.$get>>["json"]>
>;
export type GroupItem = ListRes["groups"][number];

const FRESH_MS = 30_000;
const KEY = "k4.groups";

const idb = <T>(
	mode: IDBTransactionMode,
	op: (s: IDBObjectStore) => IDBRequest,
) => openIdb<T>("k4-groups", mode, op);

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
