// Pure group hand-off rules, so they can be tested without a session.
import { AS_MEMBER, CAP_ADMIN } from "@repo/shared/groups";

export type Round = {
	turn: string;
	calls: string[];
	total: number;
	// The member of the last hand-off: no two in a row to the same one.
	last?: string;
};

// A denial reason, or the round with this call counted.
export function checkHandOff(o: {
	input: unknown;
	callId: string;
	members: string[];
	round: Round;
	tasks: Record<string, string>;
}): { denied: string } | { round: Round } {
	const input = (o.input ?? {}) as { message?: unknown; taskId?: unknown };
	const name =
		typeof input.message === "string" && AS_MEMBER.exec(input.message)?.[1];
	// Every hand-off, follow-ups too, names its member: the UI labels it and the caps count it.
	if (!name)
		return {
			denied:
				'In a group, start every agent message (follow-ups too) with: You are the chat agent "<name>".',
		};
	if (!o.members.includes(name))
		return {
			denied: `"${name}" isn't in this group. Members: ${o.members.join(", ")}.`,
		};
	const r = o.round;
	// The policy can recheck a call: one already counted passes again.
	if (r.calls.includes(o.callId)) return { round: r };
	// One helper per member keeps its memory of the group: always continue it.
	const known = o.tasks[name];
	if (known && input.taskId !== known)
		return {
			denied: `${name} already has a task in this group. Call agent again with taskId "${known}" so it keeps its memory.`,
		};
	if (r.total >= CAP_ADMIN)
		return {
			denied: `The Admin already made ${CAP_ADMIN} hand-offs for this message. Answer the user with what you have.`,
		};
	if (r.last === name)
		return {
			denied: `${name} just got the last hand-off. Wait for its reply, then answer the user or hand off to another member.`,
		};
	return {
		round: {
			...r,
			calls: [...r.calls, o.callId],
			total: r.total + 1,
			last: name,
		},
	};
}
