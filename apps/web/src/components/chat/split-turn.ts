import { AS_MEMBER } from "@repo/shared/groups-input";
import type { EveMessagePart, UseEveAgentReturn } from "eve/react";

export type Step = Exclude<EveMessagePart, { type: "file" }>;

export type StartOrder = ReadonlyMap<string, number>;

// eve records thinking when it ends; the stream knows the real order.
export function startOrder(events: UseEveAgentReturn["events"]): StartOrder {
	const order = new Map<string, number>();
	for (const e of events) {
		const d = e.data as { partId?: unknown; callId?: unknown } | undefined;
		const id =
			e.type === "content.delta" || e.type === "content.completed"
				? d?.partId
				: e.type === "call.input" || e.type === "call.requested"
					? d?.callId
					: undefined;
		if (typeof id === "string" && !order.has(id)) order.set(id, order.size);
	}
	return order;
}

// Fallback without stream info: thinking, narration, then calls.
const RANK = { reasoning: 0, text: 1, tool: 2, interaction: 2 } as const;

const idOf = (p: Step) =>
	p.type === "tool" ? p.callId : p.type === "interaction" ? undefined : p.id;

export function splitTurn(
	parts: readonly EveMessagePart[],
	order: StartOrder = new Map(),
) {
	let step = 0;
	const rows = parts
		.filter(
			(p): p is Step =>
				p.type !== "file" &&
				!(p.type === "tool" && p.hidden) &&
				// Providers emit empty (redacted) reasoning parts around tool calls.
				!(p.type === "reasoning" && !p.text.trim()),
		)
		.map((p) => {
			step = ("stepIndex" in p ? p.stepIndex : undefined) ?? step;
			const id = idOf(p);
			return { p, step, at: id === undefined ? undefined : order.get(id) };
		});
	// Real order only if every part has one; mixing is inconsistent.
	const known = new Map<number, boolean>();
	for (const r of rows)
		known.set(r.step, (known.get(r.step) ?? true) && r.at !== undefined);
	const visible = rows
		.sort(
			(a, b) =>
				a.step - b.step ||
				(known.get(a.step)
					? (a.at ?? 0) - (b.at ?? 0)
					: RANK[a.p.type] - RANK[b.p.type]),
		)
		.map((r) => r.p);
	// Text after the last non-text part is the final reply.
	const last = visible.findLastIndex((p) => p.type !== "text");
	return {
		steps: visible.slice(0, last + 1),
		reply: visible
			.slice(last + 1)
			.flatMap((p) => (p.type === "text" ? [p.text] : []))
			.join(""),
	};
}

// Group chats: each finished member hand-off, in order. Shown as the member's own words.
export function memberReplies(steps: readonly Step[]) {
	return steps.flatMap((p) => {
		if (p.type !== "tool" || p.name !== "agent" || typeof p.output !== "string")
			return [];
		const message = (p.input as { message?: unknown } | undefined)?.message;
		const name = typeof message === "string" && AS_MEMBER.exec(message)?.[1];
		return name ? [{ id: p.callId, name, text: p.output }] : [];
	});
}
