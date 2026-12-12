import { expect, test } from "bun:test";
import {
	AVATAR_REF,
	avatarId,
	checkAvatar,
	defaultRef,
	makeRef,
	parseRef,
	SHAPES,
} from "./avatar";

test("every bundled shape passes the validator", () => {
	for (const s of SHAPES) expect(checkAvatar(s).ok).toBe(true);
});

test("refs round-trip and reject junk", () => {
	const r = parseRef("g:ghost.ff7a1a.glass");
	expect(r).toEqual({
		kind: "g",
		id: "ghost",
		color: "#ff7a1a",
		material: "glass",
	});
	expect(makeRef(r!)).toBe("g:ghost.ff7a1a.glass");
	for (const bad of [
		"g:ghost",
		"u:xyz.ff7a1a",
		"g:a.ff7a1a.gold",
		"g:<x>.000000",
	])
		expect(parseRef(bad)).toBeNull();
	expect(
		AVATAR_REF.test(defaultRef("2f1e9c4a-0000-4000-8000-000000000000")),
	).toBe(true);
});

test("oversized or invalid definitions are refused before analysis", async () => {
	const huge = {
		...SHAPES[0],
		body: { path: `M10 10${" L20 20".repeat(500)} Z` },
	};
	expect(checkAvatar(huge).ok).toBe(false);
	expect(
		checkAvatar({
			version: 1,
			id: "x",
			name: "<script>",
			body: { path: "M0 0" },
		}).ok,
	).toBe(false);
	const ok = checkAvatar(SHAPES[0]);
	if (!ok.ok) throw new Error("gallery shape refused");
	expect(await avatarId(ok.json)).toMatch(/^[0-9a-f]{12}$/);
});
