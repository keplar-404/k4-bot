"use client";

import {
	type AvatarDefinition,
	defaultRef,
	galleryShape,
	parseRef,
} from "@repo/shared/avatar";
import { renderAvatarSvg } from "open-bot-avatar";
import { createContext, useEffect } from "react";
import { create } from "zustand";
import { api } from "@/lib/api";
import { getCachedAvatar, putCachedAvatar } from "@/lib/chat-cache";

// Custom shapes by content id: memory first, then IndexedDB, then one batched request.
const useShapes = create<Record<string, AvatarDefinition>>(() => ({}));
const asked = new Set<string>();
const batch: string[] = [];
let scheduled = false;

export const rememberShape = (id: string, def: AvatarDefinition) => {
	useShapes.setState({ [id]: def });
	void putCachedAvatar(id, def);
};

function fetchBatch() {
	const ids = batch.splice(0, 30);
	scheduled = false;
	if (!ids.length) return;
	void api.api.me.avatars["by-id"]
		.$get({ query: { ids: ids.join(",") } })
		.then((r) => (r.ok ? r.json() : null))
		.then((b) => {
			for (const a of b?.avatars ?? []) rememberShape(a.id, a.definition);
		})
		.catch(() => {});
}

async function want(id: string) {
	if (asked.has(id)) return;
	asked.add(id);
	const cached = (await getCachedAvatar(id)) as AvatarDefinition | undefined;
	if (cached) return void useShapes.setState({ [id]: cached });
	batch.push(id);
	// One request for every avatar the first render asks for.
	if (!scheduled) {
		scheduled = true;
		setTimeout(fetchBatch, 30);
	}
}

export type ResolvedAvatar = {
	ref: string;
	definition: AvatarDefinition;
	color: string;
	material: "flat" | "fluffy" | "glass";
};

// A missing or deleted custom shape falls back to the agent's default face.
export function useAvatar(ref: string | null | undefined, chatId: string) {
	const parsed = parseRef(ref) ?? parseRef(defaultRef(chatId));
	const custom = useShapes((s) =>
		parsed?.kind === "u" ? s[parsed.id] : undefined,
	);
	useEffect(() => {
		if (parsed?.kind === "u") void want(parsed.id);
	}, [parsed?.kind, parsed?.id]);
	const fallback = parseRef(defaultRef(chatId));
	const r =
		parsed && (parsed.kind === "g" ? galleryShape(parsed.id) : custom)
			? parsed
			: fallback;
	if (!r) return null;
	const definition =
		(r.kind === "g" ? galleryShape(r.id) : custom) ?? galleryShape("mug");
	if (!definition) return null;
	return {
		ref: ref ?? defaultRef(chatId),
		definition,
		color: r.color,
		material: r.material,
	} satisfies ResolvedAvatar;
}

// Still frames, drawn once per shape and color. Shown as <img>, so the SVG can never run script.
const stills = new Map<string, string>();
// Closed eyes: each eye rect (ink fill) flattened into a short line near its bottom.
const EYE =
	/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)" rx="[\d.-]+" fill="#151515"\/>/g;
const closeEyes = (svg: string) =>
	svg.replace(
		EYE,
		(_, x, y, w, h) =>
			`<rect x="${x}" y="${+y + +h * 0.62}" width="${w}" height="2.6" rx="1.3" fill="#151515"/>`,
	);

export function stillUrl(
	def: AvatarDefinition,
	color: string,
	mood?: "happy",
	asleep = false,
) {
	const key = `${def.id}:${def.body.path.length}:${color}:${mood ?? ""}:${asleep}`;
	let url = stills.get(key);
	if (!url) {
		// Facing front at rest: no idle turn or eye wander in a still.
		const raw = renderAvatarSvg(def, {
			color,
			depth: 6,
			mood,
			gaze: { x: 0, y: 0 },
			reducedMotion: true,
		});
		const svg = asleep ? closeEyes(raw) : raw;
		url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
		if (stills.size > 300) stills.clear();
		stills.set(key, url);
	}
	return url;
}

// Avatars by chat id, filled from the sidebar list so the chat and its messages show the same face.
const useByChat = create<Record<string, string | null | undefined>>(() => ({}));
export const setChatAvatars = (
	list: { id: string; title?: string; avatar?: string | null }[],
) => {
	useByChat.setState(
		Object.fromEntries(list.map((c) => [c.id, c.avatar ?? null])),
	);
};
export const useChatAvatarRef = (chatId: string | undefined) =>
	useByChat((s) => (chatId ? s[chatId] : undefined));

// Which chat's agent a message list belongs to.
export const ChatFace = createContext<string | undefined>(undefined);
