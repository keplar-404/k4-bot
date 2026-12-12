"use client";

import type { AvatarDefinition } from "@repo/shared/avatar";
import type { AvatarState } from "open-bot-avatar";
import type { MountedAvatar } from "open-bot-avatar/dom";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { stillUrl, useAvatar, useChatAvatarRef } from "@/lib/avatar";
import { cn } from "@/lib/utils";

type Look = {
	definition: AvatarDefinition;
	color: string;
	material: "flat" | "fluffy" | "glass";
};

// Loaded on first live avatar; fluffy and glass only when one uses them.
const dom = () => import("open-bot-avatar/dom");
const materials = {
	fluffy: () =>
		import("open-bot-avatar/materials/fluffy").then((m) => m.fluffy),
	glass: () => import("open-bot-avatar/materials/glass").then((m) => m.glass),
};

const FRONT = { x: 0, y: 0 };

// One listener for every face: is the cursor outside this window?
let cursorAway = true;
const awayListeners = new Set<() => void>();
if (typeof window !== "undefined") {
	const set = (v: boolean) => {
		if (cursorAway === v) return;
		cursorAway = v;
		for (const f of awayListeners) f();
	};
	document.addEventListener("pointermove", () => set(false), { passive: true });
	document.documentElement.addEventListener("pointerleave", () => set(true));
	window.addEventListener("blur", () => set(true));
}
const useCursorAway = () =>
	useSyncExternalStore(
		(f) => {
			awayListeners.add(f);
			return () => awayListeners.delete(f);
		},
		() => cursorAway,
		() => true,
	);

export function AvatarView({
	look,
	live = false,
	state = "idle",
	mood,
	lookAt,
	size = 20,
	className,
	label,
	asleep = false,
}: {
	look: Look;
	live?: boolean;
	state?: AvatarState;
	mood?: "happy";
	lookAt?: { x: number; y: number } | null;
	size?: number;
	className?: string;
	label?: string;
	/** Still, with closed eyes. */
	asleep?: boolean;
}) {
	const host = useRef<HTMLDivElement>(null);
	const mounted = useRef<MountedAvatar | null>(null);
	const latest = useRef({ look, state, mood, lookAt });
	latest.current = { look, state, mood, lookAt };

	useEffect(() => {
		if (!live || !host.current) return;
		let gone = false;
		const el = host.current;
		void dom().then(({ mountAvatar }) => {
			if (gone) return;
			const l = latest.current;
			mounted.current = mountAvatar(el, {
				definition: l.look.definition,
				color: l.look.color,
				state: l.state,
				mood: l.mood ?? "neutral",
				lookAt: l.lookAt ?? null,
				followPointer: true,
				label: label ?? "",
			});
		});
		return () => {
			gone = true;
			mounted.current?.destroy();
			mounted.current = null;
		};
	}, [live, label]);

	// Follow the cursor; when it leaves the window, look straight out instead of at the last edge.
	const away = useCursorAway();
	const gaze = lookAt !== undefined ? lookAt : away ? FRONT : null;

	useEffect(() => {
		mounted.current?.update({
			definition: look.definition,
			color: look.color,
			state,
			mood: mood ?? "neutral",
			lookAt: gaze,
		});
	}, [look.definition, look.color, state, mood, gaze]);

	useEffect(() => {
		if (!live) return;
		const m = look.material;
		if (m === "flat") return void mounted.current?.update({ material: "flat" });
		let gone = false;
		void materials[m]().then((material) => {
			if (!gone) mounted.current?.update({ material });
		});
		return () => {
			gone = true;
		};
	}, [live, look.material]);

	const box = { width: size, height: size };
	if (live && !asleep)
		return <div ref={host} style={box} className={cn("shrink-0", className)} />;
	return (
		// biome-ignore lint/performance/noImgElement: a data-URI SVG, no network
		<img
			src={stillUrl(look.definition, look.color, mood, asleep)}
			alt={label ?? ""}
			width={size}
			height={size}
			draggable={false}
			className={cn("shrink-0 select-none", className)}
		/>
	);
}

// One agent's face by chat id; `avatar` is the stored ref (null = the default for this id).
export function BotAvatar({
	chatId,
	avatar,
	...rest
}: { chatId: string; avatar?: string | null } & Omit<
	React.ComponentProps<typeof AvatarView>,
	"look"
>) {
	const look = useAvatar(avatar, chatId);
	if (!look)
		return <span style={{ width: rest.size ?? 20, height: rest.size ?? 20 }} />;
	return <AvatarView look={look} {...rest} />;
}

function Member({ id, size }: { id: string; size: number }) {
	return <BotAvatar chatId={id} avatar={useChatAvatarRef(id)} size={size} />;
}

// The Admin's crown: gold, three points with round tips.
export function Crown({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 24 16"
			className={`k4-crown ${className ?? ""}`}
			aria-hidden
		>
			<defs>
				<linearGradient id="k4-crown" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="#ffd75e" />
					<stop offset="1" stopColor="#f5a524" />
				</linearGradient>
			</defs>
			<path
				d="M2.5 5.5 7 9.5 12 2.5l5 7 4.5-4L20 14H4z"
				fill="url(#k4-crown)"
				stroke="#c9801a"
				strokeWidth="0.8"
				strokeLinejoin="round"
			/>
			<circle cx="2.5" cy="5" r="1.6" fill="#ffd75e" />
			<circle cx="12" cy="2" r="1.6" fill="#ffd75e" />
			<circle cx="21.5" cy="5" r="1.6" fill="#ffd75e" />
			<rect x="4" y="12.6" width="16" height="2.4" rx="1" fill="#e8951f" />
		</svg>
	);
}

// A group's face: up to three member faces, overlapping side by side.
export function GroupStack({
	members,
	size = 30,
}: {
	members: string[];
	size?: number;
}) {
	const shown = members.slice(0, 3);
	return (
		<span
			className="k4-stack flex shrink-0 items-end"
			// Room for three faces: names line up whatever the member count.
			style={{ height: size + 4, width: size * 2.24 }}
		>
			{shown.map((id, i) => (
				<span
					key={id}
					className="rounded-full"
					style={{ marginLeft: i ? -size * 0.38 : 0, zIndex: shown.length - i }}
				>
					<Member id={id} size={size} />
				</span>
			))}
		</span>
	);
}
