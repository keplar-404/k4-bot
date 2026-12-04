import { expect, test } from "bun:test";
import { MAX_ADMIN_HELPERS, MAX_HELPERS, takeSlot } from "../agent/lib/helpers";

const take = (now: string[], id: string, max: number) => {
	const r = takeSlot(now, id, max);
	if ("denied" in r) throw new Error(r.denied);
	return r.working;
};

test("a normal chat runs 1 helper at a time", () => {
	const now = take([], "a", MAX_HELPERS);
	expect(takeSlot(now, "b", MAX_HELPERS)).toEqual({
		denied: expect.stringContaining("1 helper is already working"),
	});
	expect(take(now, "a", MAX_HELPERS)).toEqual(["a"]); // recheck passes
	expect(take([], "b", MAX_HELPERS)).toEqual(["b"]); // after "a" is done
});

test("the Admin and groups run 10 at a time", () => {
	let now: string[] = [];
	for (let i = 0; i < MAX_ADMIN_HELPERS; i++)
		now = take(now, `x${i}`, MAX_ADMIN_HELPERS);
	expect(takeSlot(now, "x10", MAX_ADMIN_HELPERS)).toEqual({
		denied: expect.stringContaining("10 helpers are already working"),
	});
});
