"use client";

import type { AvatarDefinition } from "@repo/shared/avatar";
import type { AvatarState } from "open-bot-avatar";
import type { MountedAvatar } from "open-bot-avatar/dom";
import { useEffect, useRef } from "react";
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

export function AvatarView({
	look,
	live = false,
	state = "idle",
	mood,
	lookAt,
	size = 20,
	className,
	label,
}: {
	look: Look;
	live?: boolean;
	state?: AvatarState;
	mood?: "happy";
	lookAt?: { x: number; y: number } | null;
	size?: number;
	className?: string;
	label?: string;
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

	useEffect(() => {
		mounted.current?.update({
			definition: look.definition,
			color: look.color,
			state,
			mood: mood ?? "neutral",
			lookAt: lookAt ?? null,
		});
	}, [look.definition, look.color, state, mood, lookAt]);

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
	if (live)
		return <div ref={host} style={box} className={cn("shrink-0", className)} />;
	return (
		// biome-ignore lint/performance/noImgElement: a data-URI SVG, no network
		<img
			src={stillUrl(look.definition, look.color, mood)}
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
	if (!look) return <span style={{ width: rest.size ?? 20 }} />;
	return <AvatarView look={look} {...rest} />;
}

function Member({ id, size }: { id: string; size: number }) {
	return <BotAvatar chatId={id} avatar={useChatAvatarRef(id)} size={size} />;
}

// A group's face: up to four member faces in a 2x2 grid.
export function GroupAvatar({
	members,
	size = 30,
}: {
	members: string[];
	size?: number;
}) {
	return (
		<span
			className="grid shrink-0 grid-cols-2 place-items-center gap-px"
			style={{ width: size, height: size }}
		>
			{members.slice(0, 4).map((id) => (
				<Member key={id} id={id} size={size / 2 - 1} />
			))}
		</span>
	);
}
