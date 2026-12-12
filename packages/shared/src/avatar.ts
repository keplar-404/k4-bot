// Agent avatars (open-bot-avatar). A chat stores only a short ref; custom shapes live once per user in user_avatar.
import {
	type AvatarDefinition,
	examples,
	validateAvatar,
} from "open-bot-avatar";
import { gallery } from "./avatar-gallery";

export type { AvatarDefinition };
export const MATERIALS = ["flat", "fluffy", "glass"] as const;
export type Material = (typeof MATERIALS)[number];

// Gallery shapes ship with the app, so they cost no request and no row.
export const SHAPES: AvatarDefinition[] = [...examples, ...gallery];
const BY_ID = new Map(SHAPES.map((s) => [s.id, s]));
export const galleryShape = (id: string) => BY_ID.get(id);

export const COLORS = [
	"#ff7a1a",
	"#f5b83d",
	"#3dd9a4",
	"#4cb3ff",
	"#8b7cf6",
	"#ff6b8a",
	"#e5e5e5",
];

// g:<gallery id> or u:<12-hex custom id>, then .rrggbb, then an optional material.
export const AVATAR_REF =
	/^(g:[a-z0-9-]{1,40}|u:[0-9a-f]{12})\.[0-9a-f]{6}(\.(fluffy|glass))?$/;
export type AvatarRef = {
	kind: "g" | "u";
	id: string;
	color: string;
	material: Material;
};

export function parseRef(ref: string | null | undefined): AvatarRef | null {
	if (!ref || !AVATAR_REF.test(ref)) return null;
	const [shape, hex, material = "flat"] = ref.split(".");
	const [kind, id] = shape.split(":") as ["g" | "u", string];
	return { kind, id, color: `#${hex}`, material: material as Material };
}

export const makeRef = (r: AvatarRef) =>
	`${r.kind}:${r.id}.${r.color.slice(1).toLowerCase()}${r.material === "flat" ? "" : `.${r.material}`}`;

// No stored avatar: pick one from the chat id, so every agent has a face for free.
export function defaultRef(chatId: string): string {
	let h = 0;
	for (const ch of chatId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
	const shape = SHAPES[h % SHAPES.length].id;
	return `g:${shape}.${COLORS[(h >>> 8) % COLORS.length].slice(1)}`;
}

export const MAX_AVATAR_BYTES = 2048;
export const MAX_USER_AVATARS = 30;

// Size first: the validator's outline analysis is costly on huge paths.
export function checkAvatar(
	input: unknown,
):
	| { ok: true; value: AvatarDefinition; json: string }
	| { ok: false; errors: string[] } {
	let json: string;
	try {
		json = JSON.stringify(input);
	} catch {
		return { ok: false, errors: ["Not valid JSON."] };
	}
	if (!json || new TextEncoder().encode(json).length > MAX_AVATAR_BYTES)
		return { ok: false, errors: [`Keep it under ${MAX_AVATAR_BYTES} bytes.`] };
	const r = validateAvatar(input);
	if (!r.ok) return { ok: false, errors: r.errors.slice(0, 5) };
	return { ok: true, value: r.value, json: JSON.stringify(r.value) };
}

// Content id: the same shape is stored once and its URL can be cached forever.
export async function avatarId(json: string) {
	const d = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(json),
	);
	return [...new Uint8Array(d)]
		.slice(0, 6)
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}
