import { expect, test } from "bun:test";
import { checkHandOff, type Round } from "../agent/lib/group-rules";

const members = ["Writer", "Researcher"];
const fresh = (): Round => ({ turn: "t", calls: [], total: 0 });
const msg = (name: string, taskId?: string) => ({
	message: `You are the chat agent "${name}". Do x.`,
	...(taskId ? { taskId } : {}),
});
const run = (round: Round, input: unknown, callId: string, tasks = {}) =>
	checkHandOff({ input, callId, members, round, tasks });

test("refuses unnamed and non-member hand-offs", () => {
	expect(run(fresh(), { message: "do x" }, "c1")).toHaveProperty("denied");
	expect(run(fresh(), msg("Ghost"), "c1")).toHaveProperty("denied");
});

test("never two hand-offs in a row to the same member", () => {
	const first = run(fresh(), msg("Writer"), "c1");
	if (!("round" in first)) throw new Error("refused");
	expect(run(first.round, msg("Writer"), "c2")).toHaveProperty("denied");
	// A relay back after another member is fine.
	const other = run(first.round, msg("Researcher"), "c2");
	if (!("round" in other)) throw new Error("refused");
	expect(run(other.round, msg("Writer"), "c3")).toHaveProperty("round");
});

test("caps the Admin at 15 hand-offs in all", () => {
	let r = fresh();
	for (let i = 0; i < 15; i++) {
		const out = run(r, msg(i % 2 ? "Writer" : "Researcher"), `c${i}`);
		if (!("round" in out)) throw new Error(`call ${i} refused`);
		r = out.round;
	}
	const sixteenth = run(r, msg("Researcher"), "c15");
	expect("denied" in sixteenth && sixteenth.denied).toContain("15");
});

test("a rechecked call is not counted twice", () => {
	const first = run(fresh(), msg("Writer"), "c1");
	if (!("round" in first)) throw new Error("refused");
	const again = run(first.round, msg("Writer"), "c1");
	expect("round" in again && again.round.total).toBe(1);
});

test("a member with a task must be continued with its taskId", () => {
	const tasks = { Writer: "task-1" };
	expect(run(fresh(), msg("Writer"), "c1", tasks)).toHaveProperty("denied");
	expect(run(fresh(), msg("Writer", "task-2"), "c1", tasks)).toHaveProperty(
		"denied",
	);
	expect(run(fresh(), msg("Writer", "task-1"), "c1", tasks)).toHaveProperty(
		"round",
	);
});
