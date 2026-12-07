import { expect, test } from "bun:test";
import { followNew } from "./chat";

const opened = (sessionId: string) => ({
	type: "child.opened",
	data: { sessionId },
});
const child = (sessionId: string) => ({
	sessionId,
	depth: 1,
	name: "h",
	owner: { callId: "c" },
});

test("skips helpers of a finished chat, follows new ones", () => {
	const f = followNew([
		{ type: "turn.started" },
		opened("old"),
		{ type: "turn.settled" },
	]);
	if (typeof f !== "function") throw new Error("expected a predicate");
	expect(f(child("old"))).toBe(false);
	expect(f(child("new"))).toBe(true);
});

test("follows everything while a turn is running or with no helpers", () => {
	expect(followNew([{ type: "turn.started" }, opened("old")])).toBe(true);
	expect(followNew([])).toBe(true);
	expect(followNew()).toBe(true);
});
