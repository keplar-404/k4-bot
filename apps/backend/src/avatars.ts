import { zValidator } from "@hono/zod-validator";
import {
	avatarId,
	checkAvatar,
	MAX_USER_AVATARS,
	parseRef,
} from "@repo/shared/avatar";
import { DAY_MS, overLimit } from "@repo/shared/rate-limit";
import { chat, userAvatar } from "@repo/shared/schema";
import { and, count, eq, inArray, like, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { type Env, requireUser } from "./auth";
import { AVATAR_PROMPT } from "./avatar-prompt";
import { db } from "./db";

const ID = z.string().regex(/^[0-9a-f]{12}$/);
const GEN_MODEL = "google/gemini-3.8-flash";

// A chat may point only at gallery shapes or at this user's own custom shapes.
export async function ownsAvatar(userId: string, ref: string | null) {
	const r = parseRef(ref);
	if (!ref) return true;
	if (!r) return false;
	if (r.kind === "g") return true;
	const [row] = await db
		.select({ id: userAvatar.id })
		.from(userAvatar)
		.where(and(eq(userAvatar.userId, userId), eq(userAvatar.id, r.id)));
	return !!row;
}

async function save(userId: string, input: unknown) {
	const checked = checkAvatar(input);
	if (!checked.ok) return { errors: checked.errors } as const;
	const id = await avatarId(checked.json);
	// One query: how many, and whether this one is already saved (then it's a no-op, even at the cap).
	const [{ n, have }] = await db
		.select({
			n: count(),
			have: sql<boolean>`bool_or(${userAvatar.id} = ${id})`,
		})
		.from(userAvatar)
		.where(eq(userAvatar.userId, userId));
	if (have) return { id, definition: checked.value } as const;
	if (n >= MAX_USER_AVATARS)
		return {
			errors: [
				`You can keep ${MAX_USER_AVATARS} custom avatars. Delete one first.`,
			],
		} as const;
	// Same content, same id: saving it again is a no-op.
	await db
		.insert(userAvatar)
		.values({ userId, id, definition: checked.value })
		.onConflictDoNothing();
	return { id, definition: checked.value } as const;
}

export const avatars = new Hono<Env>()
	.use(requireUser)
	.get("/", async (c) => {
		const rows = await db
			.select({ id: userAvatar.id, definition: userAvatar.definition })
			.from(userAvatar)
			.where(eq(userAvatar.userId, c.get("user").id));
		return c.json({ avatars: rows }, 200);
	})
	// Content ids never change, so the browser may keep these forever.
	.get(
		"/by-id",
		zValidator(
			"query",
			z.object({
				ids: z
					.string()
					.transform((s) => [...new Set(s.split(","))])
					.pipe(z.array(ID).min(1).max(MAX_USER_AVATARS)),
			}),
		),
		async (c) => {
			const rows = await db
				.select({ id: userAvatar.id, definition: userAvatar.definition })
				.from(userAvatar)
				.where(
					and(
						eq(userAvatar.userId, c.get("user").id),
						inArray(userAvatar.id, c.req.valid("query").ids),
					),
				);
			c.header("cache-control", "private, max-age=31536000, immutable");
			return c.json({ avatars: rows }, 200);
		},
	)
	.post(
		"/",
		zValidator("json", z.object({ definition: z.unknown() })),
		async (c) => {
			const userId = c.get("user").id;
			if (await overLimit(db, `avatar-save:${userId}`, 60, DAY_MS))
				return c.json({ error: "Too many avatars today." }, 429);
			const r = await save(userId, c.req.valid("json").definition);
			if ("errors" in r)
				return c.json({ error: (r.errors ?? []).join(" ") }, 400);
			return c.json(r, 201);
		},
	)
	.post(
		"/generate",
		zValidator("json", z.object({ prompt: z.string().trim().min(2).max(300) })),
		async (c) => {
			const userId = c.get("user").id;
			if (await overLimit(db, `avatar-gen:${userId}`, 10, DAY_MS))
				return c.json(
					{ error: "You've generated 10 avatars today. Try again tomorrow." },
					429,
				);
			const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
				method: "POST",
				signal: AbortSignal.timeout(60_000),
				headers: {
					authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
					"content-type": "application/json",
				},
				body: JSON.stringify({
					model: GEN_MODEL,
					max_tokens: 1500,
					messages: [
						{ role: "system", content: AVATAR_PROMPT },
						{ role: "user", content: c.req.valid("json").prompt },
					],
				}),
			}).catch(() => null);
			const body = (await res?.json().catch(() => null)) as {
				choices?: { message?: { content?: string } }[];
			} | null;
			const text = body?.choices?.[0]?.message?.content ?? "";
			// The model's reply is data only: it must parse and pass the validator.
			let parsed: unknown;
			try {
				parsed = JSON.parse(
					text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1),
				);
			} catch {
				return c.json(
					{ error: "The model didn't return an avatar. Try again." },
					502,
				);
			}
			const r = await save(userId, parsed);
			if ("errors" in r)
				return c.json(
					{ error: "That one came out broken. Try again or reword it." },
					502,
				);
			return c.json(r, 201);
		},
	)
	.delete("/:id", zValidator("param", z.object({ id: ID })), async (c) => {
		const userId = c.get("user").id;
		const id = c.req.valid("param").id;
		await db.transaction(async (tx) => {
			await tx
				.delete(userAvatar)
				.where(and(eq(userAvatar.userId, userId), eq(userAvatar.id, id)));
			// Chats that used it go back to their default face (null).
			await tx
				.update(chat)
				.set({ avatar: null })
				.where(and(eq(chat.userId, userId), like(chat.avatar, `u:${id}.%`)));
		});
		return c.json({ ok: true }, 200);
	});
