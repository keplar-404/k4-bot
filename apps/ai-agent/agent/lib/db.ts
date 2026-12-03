import { neon } from "@neondatabase/serverless";
import type { Db } from "@repo/shared/db";
import * as schema from "@repo/shared/schema";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";

let client: Db | undefined;

export function db(): Db {
	if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not defined");
	client ??= drizzle(neon(process.env.DATABASE_URL), { schema });
	return client;
}

export const httpDb = () => db() as NeonHttpDatabase<typeof schema>;

export function appUserId(
	auth: { authenticator: string; principalId: string } | null | undefined,
): string | null {
	return auth?.authenticator === "neon-auth" ? auth.principalId : null;
}
