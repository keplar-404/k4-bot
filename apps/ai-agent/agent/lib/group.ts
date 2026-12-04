// Group chats: a group is a chat whose agent hosts its members as `agent` helpers.
import { AS_MEMBER, agentGroup, groupMember } from "@repo/shared/groups";
import { chat } from "@repo/shared/schema";
import { and, eq } from "drizzle-orm";
import { defineState } from "eve/context";
import { appUserId, db } from "./db";
import { checkHandOff, type Round } from "./group-rules";

// The fields used here; eve's session object has them all.
type Session = {
	parent?: unknown;
	auth: {
		current?: {
			authenticator: string;
			principalId: string;
			attributes: Record<string, unknown>;
		} | null;
	};
};

export type Member = {
	chatId: string;
	name: string;
	instructions: string | null;
	memory: string;
};

// Cache 10 s per group: edits show up fast, and model calls in a turn share one query.
const TTL = 10_000;
const cache = new Map<string, { at: number; members: Member[] | null }>();

export async function membersOf(chatId: string, userId: string) {
	const key = `${userId}:${chatId}`;
	const hit = cache.get(key);
	if (hit && Date.now() - hit.at < TTL) return hit.members;
	const rows = await db()
		.select({
			chatId: groupMember.chatId,
			name: chat.title,
			instructions: chat.instructions,
			memory: chat.memory,
		})
		.from(agentGroup)
		.innerJoin(groupMember, eq(groupMember.groupId, agentGroup.id))
		.innerJoin(chat, eq(chat.id, groupMember.chatId))
		.where(and(eq(agentGroup.id, chatId), eq(agentGroup.userId, userId)));
	const members = rows.length ? rows : null;
	if (cache.size > 2_000) cache.clear();
	cache.set(key, { at: Date.now(), members });
	return members;
}

export function groupChatOf(session: Session) {
	const userId = appUserId(session.auth.current);
	const chatId = session.auth.current?.attributes.chat;
	if (!userId || session.parent || typeof chatId !== "string") return undefined;
	return { userId, chatId };
}

// True only in a group chat (members cached 10 s).
export async function isGroupChat(session: Session) {
	const g = groupChatOf(session);
	return !!g && !!(await membersOf(g.chatId, g.userId));
}

// Helper calls in the current user message: in all, and per member.
const round = defineState<Round>("k4.group.round", () => ({
	turn: "",
	calls: [],
	total: 0,
	per: {},
}));
export const startRound = (turn: string) => {
	if (round.get().turn !== turn)
		round.update(() => ({ turn, calls: [], total: 0, per: {} }));
};

export async function groupGate(ctx: {
	session: Session;
	toolName: string;
	toolInput?: unknown;
	callId: string;
}) {
	if (ctx.toolName !== "agent") return undefined;
	const g = groupChatOf(ctx.session);
	const members = g && (await membersOf(g.chatId, g.userId));
	if (!members) return undefined;
	const result = checkHandOff({
		input: ctx.toolInput,
		callId: ctx.callId,
		members: members.map((m) => m.name),
		round: round.get(),
		tasks: tasks.get(),
	});
	if ("denied" in result) return denied(result.denied);
	round.update(() => result.round);
	return undefined;
}
// Member name -> its helper's taskId, set by hooks/group-tasks.ts.
const tasks = defineState<Record<string, string>>("k4.group.tasks", () => ({}));
export const memberTasks = () => tasks.get();
export function rememberTask(message: unknown, taskId: string) {
	const name = typeof message === "string" && AS_MEMBER.exec(message)?.[1];
	if (name && !tasks.get()[name])
		tasks.update((t) => ({ ...t, [name]: taskId }));
}
const denied = (reason: string) => ({ type: "denied" as const, reason });
