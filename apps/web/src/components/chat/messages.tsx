"use client";

import { typeOf } from "@repo/shared/files";
import type { SearchOutput } from "@repo/shared/tools";
import type { EveMessage, EveToolPart } from "eve/react";
import {
	BrainIcon,
	CheckIcon,
	CopyIcon,
	GlobeIcon,
	LoaderCircleIcon,
	MessageSquareTextIcon,
	ThumbsDownIcon,
	ThumbsUpIcon,
	Volume2Icon,
	WrenchIcon,
} from "lucide-react";
import { memo, useContext, useEffect, useRef, useState } from "react";
import { Streamdown } from "streamdown";
import { BotAvatar } from "@/components/bot-avatar";
import { FileCard } from "@/components/chat/file-card";
import { isCommand } from "@/components/chat/prompt-menu";
import { type Replay, ReplayCard } from "@/components/chat/replay-card";
import { speak, stopSpeaking } from "@/components/chat/voice";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block";
import {
	Message,
	MessageContent,
	MessageFooter,
} from "@/components/ui/message";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import {
	Trace,
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceDescription,
	TraceIcon,
	TraceLine,
	TraceTitle,
} from "@/components/ui/trace";
import { ChatFace, useChatAvatarRef } from "@/lib/avatar";
import { useManualOpen } from "@/lib/chat-ui";
import {
	memberReplies,
	type StartOrder,
	type Step,
	splitTurn,
} from "./split-turn";
import { SubagentRow } from "./subagents";

const textOf = (m: EveMessage) =>
	m.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("");

const ATTACHED = /\n\n\(Attached .+, file id `([^`]+)`\.\)[\s\S]*$/;

export const withCommands = (
	text: string,
	mark = "mx-0.5 rounded-md border border-primary/25 bg-primary/10 px-1 font-medium text-foreground",
) =>
	text.split(/((?<=^|\s)\/[\w-]+(?=\s|$))/).map((s, i) =>
		i % 2 && isCommand(s) ? (
			<mark
				// biome-ignore lint/suspicious/noArrayIndexKey: fixed order, text only
				key={i}
				className={mark}
			>
				{s}
			</mark>
		) : (
			s
		),
	);

export const UserMessage = memo(function UserMessage({
	message,
}: {
	message: EveMessage;
}) {
	const text = textOf(message);
	const key = ATTACHED.exec(text)?.[1];
	const part = message.parts.find((p) => p.type === "file");
	const name =
		part?.filename ?? decodeURIComponent(key?.split("/").pop() ?? "");
	const files = key
		? [{ key, name, size: part?.size, type: part?.mediaType ?? typeOf(name) }]
		: [];
	return (
		<Message align="end">
			<MessageContent className="items-end gap-2">
				{files.length > 0 && (
					<div className="flex flex-wrap justify-end gap-2">
						{files.map((f) => (
							<FileCard key={f.key} file={f} compact />
						))}
					</div>
				)}
				<Bubble align="end" variant="muted">
					<BubbleContent className="whitespace-pre-wrap">
						{withCommands(text.replace(ATTACHED, ""))}
					</BubbleContent>
				</Bubble>
			</MessageContent>
		</Message>
	);
});

const FILE_TOOLS = new Set(["share_file", "media", "video"]);

// Settled rows skip re-render: `order` is rebuilt every render but only matters while streaming.
export const AssistantMessage = memo(
	AssistantMessageView,
	(a, b) =>
		a.message === b.message &&
		a.streaming === b.streaming &&
		(!b.streaming || a.order === b.order),
);
function AssistantMessageView({
	message,
	streaming,
	order,
}: {
	message: EveMessage;
	streaming: boolean;
	order?: StartOrder;
}) {
	const turn = splitTurn(message.parts, order);
	const steps = turn.steps;
	// Group chat: members answer in their own words; the Admin's text shows only when none did.
	const members = memberReplies(steps);
	const reply = members.length ? "" : turn.reply;
	const copy = members.length
		? members.map((m) => `${m.name}: ${m.text}`).join("\n\n")
		: reply;
	const running = streaming || steps.some(isRunning);
	const files = message.parts.flatMap((p) => {
		const f = (
			p.type === "tool" && FILE_TOOLS.has(p.name) ? p.output : undefined
		) as
			| { key?: unknown; name?: unknown; size?: unknown; type?: unknown }
			| undefined;
		return typeof f?.key === "string" &&
			typeof f.name === "string" &&
			typeof f.size === "number"
			? [
					{
						key: f.key,
						name: f.name,
						size: f.size,
						type: typeof f.type === "string" ? f.type : undefined,
					},
				]
			: [];
	});
	const replays = message.parts.flatMap((p) => {
		const r = (
			p.type === "tool" && p.name === "visual_replay" ? p.output : undefined
		) as Partial<Replay> | undefined;
		return typeof r?.key === "string" && typeof r.name === "string"
			? [
					{
						key: r.key,
						name: r.name,
						title: typeof r.title === "string" ? r.title : undefined,
					},
				]
			: [];
	});
	return (
		<Message>
			<MessageContent className="gap-3">
				{(running || steps.length > 0) && (
					<Steps id={message.id} steps={steps} running={running} />
				)}
				{members.map((m) => (
					<div key={m.id} className="flex flex-col gap-1">
						<span className="text-xs font-medium text-muted-foreground">
							{m.name}
						</span>
						<Streamdown className="min-w-0 text-sm leading-relaxed">
							{m.text}
						</Streamdown>
					</div>
				))}
				{reply && (
					<Streamdown
						className="min-w-0 text-sm leading-relaxed"
						isAnimating={streaming}
					>
						{reply}
					</Streamdown>
				)}
				{files.length > 0 && (
					<div className="grid gap-2 sm:grid-cols-2">
						{files.map((f) => (
							<FileCard key={f.key} file={f} />
						))}
					</div>
				)}
				{replays.map((r) => (
					<ReplayCard key={r.key} replay={r} />
				))}
				{!streaming && copy && (
					<MessageFooter>
						<Actions text={copy} />
					</MessageFooter>
				)}
			</MessageContent>
		</Message>
	);
}

export function PendingAssistant() {
	return (
		<Message>
			<MessageContent>
				<Steps id="pending" steps={[]} running />
			</MessageContent>
		</Message>
	);
}

export const RUNNING = new Set([
	"streaming",
	"requested",
	"approval",
	"running",
	"blocked",
]);

const isRunning = (p: Step) =>
	p.type === "reasoning"
		? p.state === "streaming"
		: p.type === "tool"
			? RUNNING.has(p.state)
			: false;

// Hands the placeholder's start time to the real reply so the timer doesn't reset.
let pendingSince: number | undefined;

function useElapsed(running: boolean, pending = false) {
	const start = useRef<number>(undefined);
	const [secs, setSecs] = useState(0);
	useEffect(() => {
		if (!running) return;
		if (pending) pendingSince = Date.now();
		start.current ??= pending ? pendingSince : (pendingSince ?? Date.now());
		if (!pending) pendingSince = undefined;
		const id = setInterval(
			() => setSecs((Date.now() - (start.current ?? 0)) / 1000),
			100,
		);
		return () => clearInterval(id);
	}, [running, pending]);
	return secs;
}
const clock = (s: number) =>
	s < 60
		? `${s.toFixed(1)}s`
		: `${Math.floor(s / 60)}m ${(s % 60).toFixed(1)}s`;

// The agent itself shows what it's doing: live only while the turn runs or waits.
function StepFace({
	state,
}: {
	state: "idle" | "thinking" | "working" | "waiting" | "blocked" | "done";
}) {
	const chatId = useContext(ChatFace);
	const avatar = useChatAvatarRef(chatId);
	// Always live: it follows the cursor and acts out the turn's state.
	// ponytail: one live face per turn; the shared loop pauses off-screen ones.
	return (
		<BotAvatar
			chatId={chatId ?? "new"}
			avatar={avatar}
			size={34}
			live
			state={state}
			mood={state === "done" ? "happy" : undefined}
		/>
	);
}

// What the face acts out: the last step decides while the turn runs.
function faceState(
	steps: Step[],
	running: boolean,
	waiting: boolean,
	justDone: boolean,
) {
	if (waiting) return "waiting";
	const tools = steps.filter((p) => p.type === "tool");
	if (running) {
		const last = steps.filter((p) => p.type !== "text").at(-1);
		return last?.type === "tool" &&
			!("output" in last && last.output) &&
			!last.error
			? "working"
			: "thinking";
	}
	if (tools.some((p) => p.error)) return "blocked";
	return justDone ? "done" : "idle";
}

function Steps({
	id,
	steps,
	running,
}: {
	id: string;
	steps: Step[];
	running: boolean;
}) {
	const [manual, setManual] = useManualOpen(`steps:${id}`);
	const waiting = steps.some(
		(p) =>
			(p.type === "tool" && p.interaction?.status === "open") ||
			(p.type === "interaction" && p.status === "open"),
	);
	const open = manual ?? (running || waiting);
	const secs = useElapsed(running, id === "pending");
	const count = steps.filter((p) => p.type !== "text").length;
	// A short celebration when this turn finishes while you watch.
	const [justDone, setJustDone] = useState(false);
	const wasRunning = useRef(running);
	useEffect(() => {
		if (wasRunning.current && !running) {
			setJustDone(true);
			const t = setTimeout(() => setJustDone(false), 6000);
			wasRunning.current = running;
			return () => clearTimeout(t);
		}
		wasRunning.current = running;
	}, [running]);
	return (
		<Trace>
			<TraceCollapsible open={open} onOpenChange={setManual}>
				<TraceCollapsibleTrigger>
					<StepFace state={faceState(steps, running, waiting, justDone)} />
					<TraceLine status={running ? "running" : undefined}>
						<TraceTitle>{running ? "Deep diving" : "Steps"}</TraceTitle>
						{running ? (
							<TraceDescription className="font-mono text-xs">
								{clock(secs)}
							</TraceDescription>
						) : (
							count > 0 && (
								<TraceDescription>
									{count}
									{secs >= 1 ? ` · ${Math.round(secs)}s` : ""}
								</TraceDescription>
							)
						)}
					</TraceLine>
				</TraceCollapsibleTrigger>
				<span role="status" className="sr-only">
					{running ? "Working" : ""}
				</span>
				<TraceCollapsibleContent className="flex flex-col gap-2.5">
					{steps.map((p, i) =>
						p.type === "reasoning" ? (
							<ReasoningRow
								key={p.id ?? `r${i}`}
								k={`${id}:r:${p.id ?? i}`}
								text={p.text}
								running={p.state === "streaming"}
							/>
						) : p.type === "tool" && p.name === "agent" ? (
							<SubagentRow key={p.callId} part={p} ToolRow={ToolRow} />
						) : p.type === "tool" ? (
							<ToolRow key={p.callId} part={p} />
						) : p.type === "interaction" ? null : (
							p.text.trim() && (
								<div
									key={p.id ?? `t${i}`}
									className="flex gap-2 text-xs text-muted-foreground"
								>
									<MessageSquareTextIcon className="mt-0.5 size-3.5 shrink-0" />
									<p className="min-w-0 whitespace-pre-wrap italic">
										{p.text.trim()}
									</p>
								</div>
							)
						),
					)}
				</TraceCollapsibleContent>
			</TraceCollapsible>
		</Trace>
	);
}

function ReasoningRow({
	k,
	text,
	running,
}: {
	k: string;
	text: string;
	running: boolean;
}) {
	const [open, setOpen] = useManualOpen(k);
	return (
		<TraceCollapsible open={open ?? running} onOpenChange={setOpen}>
			<TraceCollapsibleTrigger>
				<TraceLine status={running ? "running" : undefined}>
					<TraceIcon>
						<BrainIcon className={running ? "animate-pulse" : undefined} />
					</TraceIcon>
					<TraceTitle>{running ? "Thinking" : "Thought"}</TraceTitle>
				</TraceLine>
			</TraceCollapsibleTrigger>
			<TraceCollapsibleContent>
				<FadeScroll follow={running}>{text}</FadeScroll>
			</TraceCollapsibleContent>
		</TraceCollapsible>
	);
}

function FadeScroll({
	children,
	follow,
}: {
	children: React.ReactNode;
	follow: boolean;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const pinned = useRef(true);
	const measure = () => {
		const el = ref.current;
		if (!el) return;
		const left = el.scrollHeight - el.scrollTop - el.clientHeight;
		pinned.current = left < 24;
		el.dataset.more = String(left > 4);
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the text grows
	useEffect(() => {
		const el = ref.current;
		if (el && follow && pinned.current) el.scrollTop = el.scrollHeight;
		measure();
	}, [children, follow]);
	return (
		<div
			ref={ref}
			onScroll={measure}
			data-more="false"
			className="max-h-48 overflow-y-auto whitespace-pre-wrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden data-[more=true]:[mask-image:linear-gradient(to_bottom,black_calc(100%-2.5rem),transparent)]"
		>
			{children}
		</div>
	);
}

function gist(part: EveToolPart) {
	const i = (part.input ?? {}) as Record<string, unknown>;
	const v = i.query ?? i.command ?? i.text ?? i.url;
	return typeof v === "string" ? v : undefined;
}

export function ToolRow({ part }: { part: EveToolPart }) {
	const [manual, setManual] = useManualOpen(`t:${part.callId}`);
	const running = RUNNING.has(part.state);
	const failed = part.state === "failed" || part.state === "rejected";
	const Icon =
		part.name === "web_search" || part.name === "web_fetch"
			? GlobeIcon
			: WrenchIcon;
	const g = gist(part);
	return (
		<TraceCollapsible open={manual ?? false} onOpenChange={setManual}>
			<TraceCollapsibleTrigger>
				<TraceLine status={running ? "running" : failed ? "error" : undefined}>
					<TraceIcon>
						{running ? <LoaderCircleIcon className="animate-spin" /> : <Icon />}
					</TraceIcon>
					<TraceTitle>{part.label}</TraceTitle>
					{g && <TraceDescription className="truncate">{g}</TraceDescription>}
				</TraceLine>
			</TraceCollapsibleTrigger>
			<TraceCollapsibleContent className="flex flex-col gap-2">
				{part.error && <p className="text-destructive">{part.error.message}</p>}
				<ToolInput part={part} />
				<ToolDetail part={part} />
			</TraceCollapsibleContent>
		</TraceCollapsible>
	);
}

function ToolInput({ part }: { part: EveToolPart }) {
	if (part.state === "streaming" && part.inputText)
		return <Terminal text={part.inputText} />;
	const input = part.input as Record<string, unknown> | undefined;
	if (!input || Object.keys(input).length === 0) return null;
	return <Terminal text={JSON.stringify(input, null, 2)} />;
}

function ToolDetail({ part }: { part: EveToolPart }) {
	const out = part.output;
	if (out === undefined || out === null) return null;
	if (part.name === "web_search") {
		const results = (out as SearchOutput).results ?? [];
		return (
			<ul className="flex flex-col gap-1.5">
				{results.map((r) => (
					<li key={r.url} className="min-w-0">
						<a
							href={r.url}
							target="_blank"
							rel="noreferrer"
							className="font-medium text-foreground underline-offset-2 hover:underline"
						>
							{r.title || r.url}
						</a>
						<p className="truncate text-xs">{r.snippet}</p>
					</li>
				))}
			</ul>
		);
	}
	return (
		<Terminal
			text={typeof out === "string" ? out : JSON.stringify(out, null, 2)}
		/>
	);
}

function Terminal({ text }: { text: string }) {
	return (
		<CodeBlock size="sm">
			<CodeBlockContent wrap className="max-h-64">
				{text || "(no output)"}
			</CodeBlockContent>
		</CodeBlock>
	);
}

function Actions({ text }: { text: string }) {
	const [copied, setCopied] = useState(false);
	const [vote, setVote] = useState<"up" | "down">();
	const btn = (
		label: string,
		icon: React.ReactNode,
		props: React.ComponentProps<typeof Button> = {},
	) => (
		<Tooltip>
			<TooltipTrigger
				render={
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label={label}
						{...props}
					/>
				}
			>
				{icon}
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip>
	);
	return (
		<div className="flex items-center gap-0.5">
			{btn("Copy", copied ? <CheckIcon /> : <CopyIcon />, {
				onClick: async () => {
					await navigator.clipboard.writeText(text);
					setCopied(true);
					setTimeout(() => setCopied(false), 2000);
				},
			})}
			{btn("Read aloud", <Volume2Icon />, {
				onClick: () =>
					speechSynthesis.speaking ? stopSpeaking() : speak(text),
			})}
			{btn("Good response", <ThumbsUpIcon />, {
				"aria-pressed": vote === "up",
				onClick: () => setVote(vote === "up" ? undefined : "up"),
			})}
			{btn("Bad response", <ThumbsDownIcon />, {
				"aria-pressed": vote === "down",
				onClick: () => setVote(vote === "down" ? undefined : "down"),
			})}
		</div>
	);
}
