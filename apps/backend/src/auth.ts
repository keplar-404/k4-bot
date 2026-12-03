import { type AppUser, userFromBearer } from "@repo/shared/auth";
import { overLimit, overLimitInMemory } from "@repo/shared/rate-limit";
import { createMiddleware } from "hono/factory";
import { db } from "./db";

export const webUrl = process.env.WEB_URL ?? "http://localhost:3000";
export const isDev = process.env.NODE_ENV !== "production";
export const allowedOrigin = (o: string) =>
	o === webUrl ||
	(isDev && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o));

export type Env = { Variables: { user: AppUser } };

// Neon Auth signs users in; we only verify the Bearer token.
export const requireUser = createMiddleware<Env>(async (c, next) => {
	const user = await userFromBearer(c.req.header("authorization"));
	if (!user) return c.json({ error: "Unauthorized" }, 401);
	// Per-user counter: reads in memory, writes to the shared Neon counter.
	const read = c.req.method === "GET" || c.req.method === "HEAD";
	const limited = read
		? overLimitInMemory(`api:${user.id}`, 240, 60_000)
		: await overLimit(db, `api-write:${user.id}`, 60, 60_000);
	if (limited) {
		return c.json({ error: "Too many requests" }, 429);
	}
	c.set("user", user);
	await next();
});
