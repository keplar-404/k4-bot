import { expect, test } from "bun:test";
import {
	defaultModelId,
	findModel,
	isImageModelId,
	pickEffort,
	pickMediaModel,
} from "./models";

test("unknown model falls back to the free default", () => {
	expect(findModel("openai/some-expensive-model").id).toBe(defaultModelId);
	expect(findModel(undefined).id).toBe(defaultModelId);
});

test("every model has a real context window", () => {
	expect(findModel(defaultModelId).contextWindow).toBe(128_000);
	expect(findModel("anthropic/claude-sonnet-5.5").contextWindow).toBe(
		1_000_000,
	);
});

test("effort must be one the model supports", () => {
	const sonnet = findModel("anthropic/claude-sonnet-5.5");
	expect(pickEffort(sonnet, "low")).toBe("low");
	expect(pickEffort(sonnet, "max")).toBe(sonnet.defaultEffort);
	expect(pickEffort(sonnet, "none")).toBe(sonnet.defaultEffort);
	expect(pickEffort(findModel(defaultModelId), "high")).toBeUndefined();
});

test("media tools only use allowlisted models, the default first", () => {
	const nanoBanana = "google/gemini-3.1-flash-image";
	expect(pickMediaModel("image").id).toBe(nanoBanana);
	expect(pickMediaModel("image", "openai/something-expensive").id).toBe(
		nanoBanana,
	);
	expect(pickMediaModel("image", "bytedance-seed/seedream-5-5").id).toBe(
		"bytedance-seed/seedream-5-5",
	);
});

test("image model ids: OpenRouter's shape only", () => {
	expect(isImageModelId("google/gemini-3.1-flash-image")).toBe(true);
	expect(isImageModelId("recraft/recraft-v4.1-flash-v2:free")).toBe(true);
	expect(isImageModelId("gemini")).toBe(false);
	expect(isImageModelId("a/b/c")).toBe(false);
	expect(isImageModelId('google/x"}')).toBe(false);
	expect(isImageModelId(42)).toBe(false);
});
