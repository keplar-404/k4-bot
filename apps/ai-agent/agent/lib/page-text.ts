const cap = (text: string, max: number) =>
	text.length > max ? `${text.slice(0, max)}… (trimmed)` : text;

const MAX_STORED = 20_000;

export function withoutPageText(data: unknown): unknown {
	const slim = slimOutput(data);
	const output = (slim as { output?: unknown } | null)?.output;
	if (output === undefined) return slim;
	const json = JSON.stringify(output) ?? "";
	return json.length > MAX_STORED
		? {
				...(slim as object),
				output: { trimmed: true, preview: `${json.slice(0, 2000)}…` },
			}
		: slim;
}

function slimOutput(data: unknown): unknown {
	const output = (data as { output?: Record<string, unknown> } | null)?.output;
	if (!output || typeof output !== "object") return data;
	const slim = { ...output };
	if (Array.isArray(slim.results))
		slim.results = slim.results.map(({ markdown: _, ...r }) => ({
			...r,
			...(typeof r.snippet === "string"
				? { snippet: cap(r.snippet, 500) }
				: {}),
		}));
	if (typeof slim.content === "string") slim.content = cap(slim.content, 2000);
	if (typeof slim.stdout === "string") slim.stdout = cap(slim.stdout, 2000);
	if (typeof slim.stderr === "string") slim.stderr = cap(slim.stderr, 1000);
	return { ...(data as object), output: slim };
}
