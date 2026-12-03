// Bun has a global WebSocket, so no `ws` constructor needed.
import { Pool } from "@neondatabase/serverless";
import * as schema from "@repo/shared/schema";
import { drizzle } from "drizzle-orm/neon-serverless";

if (!process.env.DATABASE_URL) {
	throw new Error("DATABASE_URL is not defined");
}

// Neon drops idle sockets after 5 min: close idle clients first.
export const pool = new Pool({
	connectionString: process.env.DATABASE_URL,
	idleTimeoutMillis: 5_000,
	connectionTimeoutMillis: 5_000,
});
pool.on("error", (error: Error) =>
	console.error("idle database client", error.message),
);
export const db = drizzle(pool, { schema });
