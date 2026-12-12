"use client";

import {
	LoaderCircleIcon,
	MaximizeIcon,
	MousePointerClickIcon,
	PowerIcon,
	XIcon,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { BotAvatar } from "@/components/bot-avatar";
import { ToolRow } from "@/components/chat/messages";
import { useMemberScreens } from "@/components/chat/subagents";
import { Button } from "@/components/ui/button";
import { editAgent } from "@/features/agents/edit-agent";
import { api } from "@/lib/api";
import { useChatAvatarRef } from "@/lib/avatar";
import {
	useComputerBusy,
	useComputerSession,
	useComputerSteps,
} from "@/lib/chat-ui";

export function ComputerPanel() {
	const chatId = usePathname().match(/^\/dashboard\/chat\/([^/]+)/)?.[1];
	const avatarRef = useChatAvatarRef(chatId);
	// One live view per screen seen, kept connected so switching is instant.
	// ponytail: hidden screens keep streaming (max 5); drop the oldest if bandwidth matters.
	const [views, setViews] = useState<
		Record<string, { url: string; desktop: string; startedAt: string }>
	>({});
	const screens = useMemberScreens();
	const [pick, setPick] = useState<string>();
	const own = useComputerSession();
	// ponytail: no auto-follow; add when users miss a member starting work.
	const session = (pick && screens.get(pick)) || own;
	const key = session ?? "";
	const view = views[key];
	const busy = useComputerBusy();
	const steps = useComputerSteps();
	const [error, setError] = useState(false);
	const [control, setControl] = useState(false);
	const [attempt, setAttempt] = useState(0);
	// Off until we know it's on: opening the tab must not start (and bill) the computer.
	const [paused, setPaused] = useState(true);
	const [expanded, setExpanded] = useState(false);
	const turnOn = () => {
		setPaused(false);
		setAttempt((a) => a + 1);
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: once per mount
	useEffect(() => {
		api.api.me.computer.status
			.$get()
			.then((r) => (r.ok ? r.json() : null))
			.then((d) => d?.on && turnOn())
			.catch(() => {});
	}, []);
	useEffect(() => {
		if (!expanded) return;
		const onKey = (e: KeyboardEvent) =>
			e.key === "Escape" && setExpanded(false);
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [expanded]);
	const retries = useRef(0);

	// biome-ignore lint/correctness/useExhaustiveDependencies: reset when the screen changes
	useEffect(() => {
		retries.current = 0;
	}, [session]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` and `busy` are triggers
	useEffect(() => {
		// Paused: fetching a view would resume it. An agent starting resumes it anyway.
		if (paused && !busy) return;
		if (paused) setPaused(false);
		if (view?.desktop === "agent" || (view && !session)) return;
		let live = true;
		let timer: ReturnType<typeof setTimeout> | undefined;
		setError(false);
		api.api.me.computer
			.$get({ query: session ? { session } : {} })
			.then(async (res) => {
				if (!res.ok) throw new Error(String(res.status));
				const next = await res.json();
				if (!live) return;
				setViews((vs) =>
					vs[key]?.desktop === next.desktop ? vs : { ...vs, [key]: next },
				);
				if (
					next.desktop === "yours" &&
					session &&
					(busy || retries.current > 0) &&
					retries.current < 15
				) {
					retries.current++;
					timer = setTimeout(() => setAttempt((a) => a + 1), 2000);
				}
			})
			.catch(() => live && setError(true));
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [attempt, session, busy]);

	async function pause() {
		// Drop the stream first: E2B resumes a paused computer when traffic reaches it.
		setPaused(true);
		setControl(false);
		setViews({});
		const res = await api.api.me.computer.pause.$post().catch(() => undefined);
		if (!res?.ok) toast.error("Could not stop the computer. Try again.");
	}

	const url = view?.url;
	const srcOf = (k: string, u: string) =>
		control && k === key ? u : `${u}&view_only=true`;
	const uptime = useUptime(url ? view?.startedAt : undefined);

	// What the peeking bot shows: it mirrors the computer.
	const mood: {
		state: "idle" | "thinking" | "working" | "blocked" | "done";
		label: string;
		tone: string;
		halo: string;
	} = paused
		? {
				state: "idle",
				label: "Napping",
				tone: "text-muted-foreground",
				halo: "opacity-0",
			}
		: error
			? {
					state: "blocked",
					label: "Can't start",
					tone: "text-destructive",
					halo: "bg-destructive/40 opacity-100",
				}
			: !url
				? {
						state: "thinking",
						label: "Booting up…",
						tone: "text-amber-400",
						halo: "bg-amber-400/40 animate-pulse opacity-100",
					}
				: busy
					? {
							state: "working",
							label: "Working…",
							tone: "text-primary",
							halo: "bg-primary/50 animate-pulse opacity-100",
						}
					: {
							state: "done",
							label: "Ready",
							tone: "text-emerald-400",
							halo: "bg-emerald-400/30 opacity-100",
						};
	return (
		<div className="flex h-full min-h-0 flex-col gap-3 p-3">
			{screens.size > 0 && (
				<fieldset
					className="m-0 flex min-w-0 shrink-0 flex-wrap gap-1 border-0 p-0"
					aria-label="Screens"
				>
					{[undefined, ...screens.keys()].map((n) => (
						<Button
							key={n ?? ""}
							size="sm"
							variant={pick === n ? "secondary" : "ghost"}
							aria-pressed={pick === n}
							onClick={() => setPick(n)}
						>
							{n ?? "Admin"}
						</Button>
					))}
				</fieldset>
			)}
			{/* Restyled, not moved: moving remounts the iframe and its stream. */}
			<div
				aria-hidden
				onClick={() => setExpanded(false)}
				className={expanded ? "fixed inset-0 z-40 bg-black/60" : "hidden"}
			/>
			{!expanded && chatId && (
				// The agent peeks over its computer.
				<div className="relative mt-7 h-0" aria-hidden>
					<span className="pointer-events-none absolute right-5 -bottom-7 z-10 flex items-end gap-1.5">
						{!paused && (
							<span
								className={`mb-6 rounded-full border bg-card px-2 py-0.5 font-medium text-[11px] shadow-sm transition-colors ${mood.tone}`}
							>
								{mood.label}
							</span>
						)}
						<span className="relative">
							{/* A soft halo that breathes while the agent drives the computer. */}
							<span
								className={`absolute inset-0 rounded-full blur-md transition-opacity ${mood.halo}`}
							/>
							{paused && (
								<span className="absolute -top-3 -right-1 animate-bounce font-bold text-muted-foreground text-xs [animation-duration:2.4s]">
									z<span className="text-[9px]">z</span>
								</span>
							)}
							<BotAvatar
								chatId={chatId}
								avatar={avatarRef}
								size={44}
								live={!paused}
								// Asleep: a still face with closed eyes, no cursor following.
								asleep={paused}
								state={mood.state}
								mood={mood.state === "done" ? "happy" : undefined}
							/>
						</span>
					</span>
				</div>
			)}
			<section
				aria-label="Your computer"
				className={`flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm ${expanded ? "fixed inset-4 z-50 shadow-2xl" : "shrink-0"}`}
			>
				<div className="flex h-11 shrink-0 items-center gap-2 px-3 text-xs">
					<span
						className={`size-2 rounded-full ${url ? "bg-emerald-500 shadow-[0_0_8px] shadow-emerald-500/60" : "bg-muted-foreground"}`}
						aria-hidden
					/>
					<span className="font-semibold text-sm">Cloud Computer</span>
					<span className="truncate text-muted-foreground">
						{url ? "Live" : paused ? "Off" : "Starting"}
						{view?.desktop === "agent" ? " · agent's desktop" : ""}
					</span>
					<span className="ml-auto font-mono text-muted-foreground tabular-nums">
						{uptime}
					</span>
					<div className="-mr-1 flex [&>button]:size-6">
						<Button
							size="icon-sm"
							variant={control ? "default" : "ghost"}
							disabled={!url}
							aria-pressed={control}
							aria-label={control ? "Give control back" : "Take control"}
							title={control ? "Give control back" : "Take control"}
							onClick={() => setControl((c) => !c)}
						>
							<MousePointerClickIcon />
						</Button>
						<Button
							size="icon-sm"
							variant="ghost"
							aria-label={paused ? "Turn on" : "Turn off"}
							title={paused ? "Turn on" : "Turn off"}
							onClick={paused ? turnOn : () => void pause()}
						>
							<PowerIcon />
						</Button>
						<Button
							size="icon-sm"
							variant="ghost"
							aria-label={expanded ? "Close full view" : "Open full view"}
							title={expanded ? "Close full view" : "Open full view"}
							onClick={() => setExpanded((e) => !e)}
						>
							{expanded ? <XIcon /> : <MaximizeIcon />}
						</Button>
					</div>
				</div>
				<div
					className={`relative overflow-hidden bg-muted/40 ${expanded ? "min-h-0 flex-1" : "mx-3 mb-3 aspect-[16/10] rounded-xl"}`}
				>
					{!paused &&
						Object.entries(views).map(([k, v]) => (
							<iframe
								key={srcOf(k, v.url)}
								src={srcOf(k, v.url)}
								title="Your computer, live"
								className={`absolute inset-0 size-full border-0 ${k === key ? "" : "invisible"}`}
								allow="clipboard-read; clipboard-write"
							/>
						))}
					{paused ? (
						<div className="flex h-full flex-col items-center justify-center p-6 text-center text-sm text-muted-foreground">
							Your computer is off. Nothing is billed; files are kept.
						</div>
					) : url ? (
						!control && (
							<Button
								size="sm"
								variant="outline"
								onClick={() => setControl(true)}
								className="absolute right-2 bottom-2 border-primary/70 bg-background/80 text-primary backdrop-blur hover:bg-background"
							>
								Take control
							</Button>
						)
					) : error ? (
						<div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm">
							<p>Couldn't start your computer.</p>
							<Button size="sm" variant="outline" onClick={turnOn}>
								Try again
							</Button>
						</div>
					) : (
						<div
							role="status"
							className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground"
						>
							<LoaderCircleIcon className="size-4 animate-spin" aria-hidden />
							Starting your computer…
						</div>
					)}
				</div>
			</section>
			<div className="flex min-h-0 shrink flex-col gap-2.5 overflow-y-auto rounded-2xl border bg-card p-4 text-sm shadow-sm">
				<p className="font-semibold text-sm">Computer steps</p>
				<p className="text-muted-foreground text-xs">Activity</p>
				{steps.length === 0 ? (
					<p className="text-xs text-muted-foreground">
						No computer steps yet.
					</p>
				) : (
					<div className="ml-1 flex flex-col gap-2.5 border-border border-l border-dashed pl-4 [&>*]:relative [&>*]:before:absolute [&>*]:before:top-2 [&>*]:before:-left-[19.5px] [&>*]:before:size-1.5 [&>*]:before:rounded-full [&>*]:before:bg-muted-foreground">
						{steps.map((p) => (
							<ToolRow key={p.callId} part={p} />
						))}
					</div>
				)}
			</div>
			<MemoryCard />
		</div>
	);
}

// The open agent's memory, read on chat change. Edit it via right-click → Edit agent.
function MemoryCard() {
	const id = usePathname().match(/^\/dashboard\/chat\/([^/]+)/)?.[1];
	const [memory, setMemory] = useState<string>();
	useEffect(() => {
		setMemory(undefined);
		if (!id) return;
		let live = true;
		void api.api.chats[":id"]
			.$get({ param: { id }, query: { after: "2147483647" } })
			.then((r) => (r.ok ? r.json() : undefined))
			.then((b) => live && setMemory(b?.chat.memory ?? ""))
			.catch(() => {});
		return () => {
			live = false;
		};
	}, [id]);
	if (!id || memory === undefined) return null;
	return (
		<div className="shrink-0 rounded-2xl border bg-card p-4 text-sm shadow-sm">
			<div className="mb-1.5 flex items-center justify-between">
				<p className="font-semibold text-sm">Memory</p>
				<button
					type="button"
					onClick={() => editAgent(id)}
					className="font-medium text-primary text-xs hover:underline"
				>
					Edit
				</button>
			</div>
			<p className="line-clamp-3 whitespace-pre-line text-muted-foreground text-xs">
				{memory || "Nothing saved yet."}
			</p>
		</div>
	);
}

// shortcut: wraps after 24 h, add days if computers run that long.
function useUptime(startedAt: string | undefined) {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const id = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(id);
	}, []);
	if (!startedAt) return "";
	return new Date(Math.max(0, now - Date.parse(startedAt)))
		.toISOString()
		.slice(11, 19);
}
