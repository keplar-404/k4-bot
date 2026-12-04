import { expect, test } from "bun:test";
import { AS_MEMBER } from "./groups";
import { newGroup } from "./groups-input";

test("AS_MEMBER reads the member name from a helper prompt", () => {
	expect(AS_MEMBER.exec('You are the chat agent "Writer". Task: x')?.[1]).toBe(
		"Writer",
	);
	expect(AS_MEMBER.exec('Please: You are the chat agent "Writer"')).toBeNull();
});

test("newGroup trims and limits input", () => {
	const id = "0b6f3a3e-6c1b-4a51-9a3d-2f1d7b9e4c10";
	expect(newGroup.parse({ name: "  Team ", members: [id] }).name).toBe("Team");
	expect(newGroup.safeParse({ name: "", members: [id] }).success).toBe(false);
	expect(newGroup.safeParse({ name: "x", members: [] }).success).toBe(false);
	expect(newGroup.safeParse({ name: "x", members: ["nope"] }).success).toBe(
		false,
	);
});
