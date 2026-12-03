// Re-encrypt provider keys after a PROVIDER_KEY_SECRET rotation; idempotent.
import { decryptKey, encryptKey } from "@repo/shared/providers";
import { userProviderKey } from "@repo/shared/schema";
import { and, eq } from "drizzle-orm";
import { db, pool } from "../src/db";

const rows = await db.select().from(userProviderKey);
let failed = 0;
for (const r of rows) {
	try {
		const plain = decryptKey(r.userId, r.provider, r.sealed);
		await db
			.update(userProviderKey)
			.set({ sealed: encryptKey(r.userId, r.provider, plain) })
			.where(
				and(
					eq(userProviderKey.userId, r.userId),
					eq(userProviderKey.provider, r.provider),
				),
			);
	} catch {
		// Opened by neither key: the user must save it again.
		failed++;
		console.error(`can't open ${r.provider} for user ${r.userId}`);
	}
}
console.log(`${rows.length - failed} resealed, ${failed} failed`);
await pool.end();
if (failed) process.exit(1);
