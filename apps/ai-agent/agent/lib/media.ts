import { DAY_MS, overLimit } from "@repo/shared/rate-limit";
import { db } from "./db";

export async function openrouter(
	path: string,
	body?: unknown,
	timeoutMs = 60_000,
) {
	for (let attempt = 1; ; attempt++) {
		const res = await fetch(`https://openrouter.ai/api/v1/${path}`, {
			method: body === undefined ? "GET" : "POST",
			headers: {
				authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
				"content-type": "application/json",
			},
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: AbortSignal.timeout(timeoutMs),
		});
		if (res.ok || attempt === 3 || (res.status !== 429 && res.status < 500))
			return res;
		await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
	}
}

const QUOTA = {
	image: 20,
	video: 3,
	music: 10,
	speech: 30 * 60,
	transcribe: 60 * 60,
	visual: 20,
};

export const overQuota = (
	userId: string,
	kind: keyof typeof QUOTA,
	amount: number,
) => overLimit(db(), `media:${kind}:${userId}`, QUOTA[kind], DAY_MS, amount);

// shortcut: per instance, like the web picker's daily copy.
let editors: { at: number; ids: Promise<Set<string> | null> } | undefined;
async function imageEditors() {
	if (!editors || Date.now() - editors.at > DAY_MS)
		editors = {
			at: Date.now(),
			ids: openrouter("images/models", undefined, 20_000)
				.then(async (res) => {
					if (!res.ok) throw new Error(String(res.status));
					const { data } = (await res.json()) as {
						data: {
							id: string;
							architecture?: { input_modalities?: string[] };
						}[];
					};
					return new Set(
						data
							.filter((m) =>
								m.architecture?.input_modalities?.includes("image"),
							)
							.map((m) => m.id),
					);
				})
				.catch(() => {
					editors = undefined;
					return null;
				}),
		};
	return editors.ids;
}

export async function canEditImages(model: string) {
	const ids = await imageEditors();
	// List unavailable: let OpenRouter decide.
	return !ids || ids.has(model);
}
