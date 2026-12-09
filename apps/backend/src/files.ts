// Key prefix `u/<user>/c/<chat>/` is the owner check; no file table.
import { zValidator } from "@hono/zod-validator";
import { runOnComputer } from "@repo/shared/computer";
import {
	ALLOWED_FILE_TYPES,
	chatPrefix,
	cleanFileName,
	fileKey,
	MAX_FILE_BYTES,
	ownsKey,
} from "@repo/shared/files";
import {
	deleteFile,
	listFiles,
	presignDownload,
	presignUpload,
} from "@repo/shared/r2";
import { overLimitInMemory } from "@repo/shared/rate-limit";
import { isReplay } from "@repo/shared/replay";
import { chat } from "@repo/shared/schema";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { type Env, requireUser } from "./auth";
import { db } from "./db";

const SESSION_SECONDS = 7 * 24 * 60 * 60;

const last = (key: string) => decodeURIComponent(key.split("/").pop() ?? "");
const nameOf = (key: string) => cleanFileName(last(key)) ?? "file";
// Path via stdin to block shell injection; runs as the chat's agent.
const REMOVE =
	'read -r p; case "$p" in /*) ;; *) p="$HOME/Uploads/$p";; esac; rm -f -- "$p"';

export const files = new Hono<Env>()
	.use(requireUser)
	.post(
		"/upload",
		zValidator(
			"json",
			z.object({
				chatId: z.uuid(),
				name: z.string().min(1).max(255),
				type: z.string().refine((t) => ALLOWED_FILE_TYPES.has(t)),
				size: z.number().int().min(1).max(MAX_FILE_BYTES),
			}),
		),
		async (c) => {
			const { chatId, type, size } = c.req.valid("json");
			const userId = c.get("user").id;
			const [own] = !/^[\w-]{36}$/.test(chatId ?? "")
				? []
				: await db
						.select({ id: chat.id })
						.from(chat)
						.where(and(eq(chat.id, chatId), eq(chat.userId, userId)));
			if (!own) return c.json({ error: "Not found" }, 404);
			const name = cleanFileName(c.req.valid("json").name) ?? "file";
			const key = fileKey(userId, chatId, name);
			const [put, read] = await Promise.all([
				// Signed for this exact size and type, so nothing else can be sent.
				presignUpload(key, { name, type, size }),
				presignDownload(key, name, SESSION_SECONDS),
			]);
			return c.json({ key, name, put, read }, 200);
		},
	)
	.get(
		"/",
		zValidator(
			"query",
			z.object({
				key: z.string().min(1).max(1024),
				inline: z.literal("1").optional(),
			}),
		),
		async (c) => {
			const { key, inline } = c.req.valid("query");
			if (!ownsKey(c.get("user").id, key))
				return c.json({ error: "Not found" }, 404);
			const name = nameOf(key);
			// HTML is never served inline: opened straight from R2 it would run unsandboxed.
			const url = await presignDownload(
				key,
				name,
				undefined,
				!!inline && !isReplay(name),
			);
			return c.json({ url }, 200);
		},
	)
	// Prefix comes from the token's user id: owner check.
	.get(
		"/list",
		zValidator("query", z.object({ chatId: z.uuid() })),
		async (c) => {
			const userId = c.get("user").id;
			// Each list is a paid R2 call; counted in memory.
			if (overLimitInMemory(`files-list:${userId}`, 20, 60_000))
				return c.json({ error: "Too many requests" }, 429);
			const prefix = chatPrefix(userId, c.req.valid("query").chatId);
			const files = (await listFiles(prefix)).map((f) => ({
				...f,
				name: nameOf(f.key),
			}));
			return c.json({ files }, 200);
		},
	)
	.delete(
		"/",
		zValidator("query", z.object({ key: z.string().min(1).max(1024) })),
		async (c) => {
			const { key } = c.req.valid("query");
			if (!ownsKey(c.get("user").id, key))
				return c.json({ error: "Not found" }, 404);
			await deleteFile(key);
			const [, , , chatId] = key.split("/");
			const [own] = !/^[\w-]{36}$/.test(chatId ?? "")
				? []
				: await db
						.select({ session: chat.eveSessionId })
						.from(chat)
						.where(and(eq(chat.id, chatId), eq(chat.userId, c.get("user").id)));
			if (own?.session)
				// Not awaited: waking a paused computer takes seconds; the R2 delete is done.
				void runOnComputer(db, c.get("user").id, own.session, REMOVE, {
					stdin: last(key),
				}).catch((error) => console.error("computer delete failed", error));
			return c.json({ ok: true }, 200);
		},
	);
