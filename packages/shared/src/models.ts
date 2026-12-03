// shortcut: static list, fetch the OpenRouter catalog if it must stay live.

export type Effort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

export type ModelOption = {
	id: string;
	name: string;
	description: string;
	provider: string;
	via: string;
	efforts: Effort[];
	defaultEffort?: Effort;
	contextWindow: number;
	vision?: false;
	pdf?: false;
	flagship?: true;
};

export const models: ModelOption[] = [
	{
		id: "openrouter/free",
		// Routes to smaller models too: stay conservative.
		contextWindow: 128_000,
		name: "Free router",
		description: "Picks a free model for each message",
		provider: "OpenRouter",
		via: "OpenRouter",
		efforts: [],
	},
	{
		id: "anthropic/claude-sonnet-5.5",
		contextWindow: 1_000_000,
		name: "Claude Sonnet 5.5",
		description: "Strong all-rounder for agents and code",
		provider: "Anthropic",
		via: "OpenRouter",
		efforts: ["low", "medium", "high", "xhigh"],
		defaultEffort: "high",
		flagship: true,
	},
	{
		id: "anthropic/claude-haiku-5.5",
		contextWindow: 1_000_000,
		name: "Claude Haiku 5.5",
		description: "Quick and light, good for everyday tasks",
		provider: "Anthropic",
		via: "OpenRouter",
		efforts: ["none", "low", "medium", "high", "xhigh"],
		defaultEffort: "medium",
	},
	{
		id: "openai/gpt-6.1-sol",
		contextWindow: 1_050_000,
		name: "GPT-6.1 Sol",
		description: "Deep reasoning for hard problems",
		provider: "OpenAI",
		via: "OpenRouter",
		efforts: ["low", "medium", "high", "xhigh"],
		defaultEffort: "medium",
	},
	{
		id: "openai/gpt-6-luna",
		contextWindow: 1_050_000,
		name: "GPT-6 Luna",
		description: "Fast, focused answers",
		provider: "OpenAI",
		via: "OpenRouter",
		efforts: ["none", "low", "medium", "high", "xhigh"],
		defaultEffort: "medium",
	},
	{
		id: "google/gemini-3.8-flash",
		contextWindow: 1_048_576,
		name: "Gemini 3.8 Flash",
		description: "Fast with a huge context window",
		provider: "Google",
		via: "OpenRouter",
		efforts: ["low", "medium", "high"],
		defaultEffort: "medium",
	},
	{
		id: "z-ai/glm-5.3-prime",
		contextWindow: 1_000_000,
		name: "GLM 5.3 Prime",
		description: "Text-only reasoning model",
		provider: "Z.ai",
		via: "OpenRouter",
		efforts: ["low", "high"],
		defaultEffort: "high",
		vision: false,
	},
	{
		id: "deepseek/deepseek-v4.1-flash",
		contextWindow: 1_048_576,
		name: "DeepSeek V4.1 Flash",
		description: "Low-cost reasoning and code",
		provider: "DeepSeek",
		via: "OpenRouter",
		efforts: ["none", "low", "high"],
		defaultEffort: "high",
	},
];

export const defaultModelId = models[0].id;

export const visionModels = [
	{ id: "nvidia/nemotron-3.5-super-vl:free", name: "Nemotron 3.5 VL (free)" },
	{ id: "google/gemma-4-31b-it:free", name: "Gemma 4 31B (free)" },
	{ id: "openai/gpt-6-luna", name: "GPT-6 Luna" },
	{ id: "google/gemini-3.8-flash", name: "Gemini 3.8 Flash" },
];
export const findVisionModel = (id: unknown) =>
	visionModels.find((m) => m.id === id) ?? visionModels[0];

export function findModel(id: unknown): ModelOption {
	return models.find((m) => m.id === id) ?? models[0];
}

export function pickEffort(
	model: ModelOption,
	effort: unknown,
): Effort | undefined {
	return model.efforts.find((e) => e === effort) ?? model.defaultEffort;
}

export const mediaModels = {
	image: [
		// Nano Banana 2
		{ id: "google/gemini-3.1-flash-image" },
		{ id: "bytedance-seed/seedream-5-5" },
	],
	// The free HeyGen voice returns raw PCM, which browsers can't play.
	speech: [
		{
			id: "mistralai/voxtral-mini-tts-3-0",
			voice: "en_paul_neutral",
		},
	],
	transcribe: [{ id: "nvidia/nemotron-3.5-transcribe" }],
	video: [
		{ id: "alibaba/wan-3.0" },
		{ id: "bytedance/seedance-2.0-mini" },
		{ id: "google/veo-3.1-lite" },
		{ id: "x-ai/grok-imagine-video-1.5-lite" },
	],
	music: [
		{ id: "google/lyria-3-clip-preview" },
		{ id: "google/lyria-3-pro-preview" },
	],
};

export const isImageModelId = (v: unknown): v is string =>
	typeof v === "string" && /^[a-z0-9-]+\/[a-z0-9.:-]{1,100}$/i.test(v);

export function pickMediaModel<K extends keyof typeof mediaModels>(
	kind: K,
	id?: string,
): (typeof mediaModels)[K][number] {
	const list: readonly (typeof mediaModels)[K][number][] = mediaModels[kind];
	return list.find((m) => m.id === id) ?? list[0];
}
