import { expect, test } from "bun:test";
import { presignDownload } from "./r2";

// Signing is local: fake credentials are enough, nothing is sent.
process.env.R2_ACCOUNT_ID ??= "test";
process.env.R2_ACCESS_KEY_ID ??= "test";
process.env.R2_SECRET_ACCESS_KEY ??= "test";
process.env.R2_BUCKET ??= "test";

const expires = async (seconds: number) =>
	Number(
		new URL(await presignDownload("k", "a.txt", seconds)).searchParams.get(
			"X-Amz-Expires",
		),
	);

test("short links stay cache-stable for twice their window", async () => {
	expect(await expires(300)).toBe(600);
});

test("7-day links stay within SigV4's 7-day maximum", async () => {
	expect(await expires(7 * 24 * 60 * 60)).toBe(604800);
});
