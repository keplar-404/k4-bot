// A one-store IndexedDB per feature, with entries scoped to the signed-in user.
import { getToken } from "@/lib/auth-client";

// Unverified JWT decode: fine here, it only scopes the local cache.
export async function owner() {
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

export function idb<T>(
	name: string,
	mode: IDBTransactionMode,
	op: (s: IDBObjectStore) => IDBRequest,
) {
	return new Promise<T>((resolve, reject) => {
		const open = indexedDB.open(name, 1);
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
