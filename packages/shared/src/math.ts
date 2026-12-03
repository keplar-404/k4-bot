// Locked down per mathjs's security guide.
import type { MathJsInstance } from "mathjs";

let instance:
	| Promise<{ math: MathJsInstance; evaluate: MathJsInstance["evaluate"] }>
	| undefined;

function load() {
	instance ??= import("mathjs").then(({ create, all }) => {
		const math = create(all, { number: "number", precision: 64 });
		const evaluate = math.evaluate;
		const blocked = (name: string) => () => {
			throw new Error(`${name} is not available`);
		};
		math.import(
			Object.fromEntries(
				["import", "createUnit", "reviver", "evaluate"].map((n) => [
					n,
					blocked(n),
				]),
			),
			{ override: true },
		);
		return { math, evaluate };
	});
	return instance;
}

export const MAX_EXPRESSION = 2000;

export async function evaluateMath(expression: string) {
	if (expression.length > MAX_EXPRESSION)
		throw new Error("Expression too long");
	const { math, evaluate } = await load();
	const result = evaluate(expression);
	const last =
		result && typeof result === "object" && "entries" in result
			? (result.entries as unknown[]).at(-1)
			: result;
	if (typeof last === "function")
		throw new Error("That defines a function; call it too.");
	return math.format(last, { precision: 14 });
}
