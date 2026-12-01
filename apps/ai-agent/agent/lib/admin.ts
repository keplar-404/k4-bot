// Chat agents plug-in: is this turn's chat the user's Admin chat (schema.ts chat.admin)?
// Only there do list_agents, create_agent, edit_agent and delete_agent appear. A chat's admin flag never changes,
// so one primary-key read per chat per process; instructions/chat.ts fills it too.
import { chat } from "@repo/shared/schema";
import { and, eq } from "drizzle-orm";
import { type DynamicToolEntry, defineDynamic } from "eve/tools";
import { appUserId, db } from "./db";
import { notInPlan } from "./mode";

type Auth = {
	authenticator: string;
	principalId: string;
	attributes: Record<string, unknown>;
};

const known = new Map<string, boolean>(); // `${userId}:${chatId}` -> admin
const MAX = 10_000;

export function rememberAdmin(userId: string, chatId: string, admin: boolean) {
	if (known.size >= MAX) known.delete(known.keys().next().value ?? "");
	known.set(`${userId}:${chatId}`, admin);
}

/** The user id when this session's chat is their Admin chat, else null. */
export async function adminUser(auth: Auth | null | undefined) {
	const userId = appUserId(auth);
	const chatId = auth?.attributes.chat;
	if (!userId || typeof chatId !== "string") return null;
	let admin = known.get(`${userId}:${chatId}`);
	if (admin === undefined) {
		const [row] = await db()
			.select({ admin: chat.admin })
			.from(chat)
			.where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
			.limit(1);
		admin = !!row?.admin;
		rememberAdmin(userId, chatId, admin);
	}
	return admin ? userId : null;
}

/** A tool only the Admin chat's agent gets; hidden in Plan mode and in helpers. */
export const adminOnly = <T extends DynamicToolEntry>(tool: T) =>
	defineDynamic(async (ctx) => {
		if (ctx.session.parent) return null;
		const auth = ctx.session.auth.current;
		const admin = await ctx.memo(
			["admin", String(auth?.attributes.chat)],
			async () => Boolean(await adminUser(auth)),
		);
		return admin ? notInPlan(tool)(ctx) : null;
	});
