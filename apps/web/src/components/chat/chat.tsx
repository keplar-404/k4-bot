"use client";

import {
	defaultModelId,
	type Effort,
	isImageModelId,
	mediaModels,
	models,
	visionModels,
} from "@repo/shared/models";
import { ClientError, type ClientSessionState } from "eve/client";
import { activeTurn, openInteractions } from "eve/events";
import {
	type EveToolPart,
	type UseEveAgentOptions,
	useEveAgent,
} from "eve/react";
import {
	ArrowUpIcon,
	LoaderCircleIcon,
	MicIcon,
	PaperclipIcon,
	PlusIcon,
	SquareIcon,
	XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { BotAvatar } from "@/components/bot-avatar";
import { MessagesSkeleton } from "@/components/chat/chat-skeleton";
import { ChatStats } from "@/components/chat/chat-stats";
import {
	AssistantMessage,
	PendingAssistant,
	RUNNING,
	UserMessage,
	withCommands,
} from "@/components/chat/messages";
import { OpenRequests } from "@/components/chat/open-requests";
import {
	defaultMode,
	ImagePicker,
	ModelPicker,
	ModePicker,
	VisionPicker,
} from "@/components/chat/pickers";
import { commandsIn, usePromptMenu } from "@/components/chat/prompt-menu";
import { startOrder } from "@/components/chat/split-turn";
import { useSubagents } from "@/components/chat/subagents";
import { useDictation } from "@/components/chat/voice";
import {
	Attachment,
	AttachmentAction,
	AttachmentActions,
	AttachmentContent,
	AttachmentDescription,
	AttachmentMedia,
	AttachmentTitle,
} from "@/components/ui/attachment";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@/components/ui/empty";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupTextarea,
} from "@/components/ui/input-group";
import {
	MessageScroller,
	MessageScrollerButton,
	MessageScrollerContent,
	MessageScrollerItem,
	MessageScrollerProvider,
	MessageScrollerViewport,
	useMessageScrollerScrollable,
} from "@/components/ui/message-scroller";
import { api, notifyAttention, notifyChatsChanged } from "@/lib/api";
import { getToken } from "@/lib/auth-client";
import { ChatFace, useChatAvatarRef } from "@/lib/avatar";
import {
	dropCachedChat,
	forgetChatCheck,
	putCachedChat,
	recorded,
} from "@/lib/chat-cache";
import {
	setComputerBusy,
	setComputerSession,
	setComputerSteps,
	setMemoryBusy,
} from "@/lib/chat-ui";
import { modelIn, useOwnModels } from "@/lib/providers";

const SUGGESTIONS = [
	"Search the web for this week's top AI news.",
	"What can you do?",
];

// Native method: Next patches history.replaceState and would navigate.
const setUrl = (path: string) =>
	History.prototype.replaceState.call(
		window.history,
		window.history.state,
		"",
		path,
	);

const MODES = ["ask", "plan", "full"];

function useStored(key: string, initial: string, ok: (v: string) => boolean) {
	const [value, setValue] = useState(initial);
	// biome-ignore lint/correctness/useExhaustiveDependencies: read once per key on mount (`ok` is new each render)
	useEffect(() => {
		try {
			const saved = localStorage.getItem(key);
			if (saved && ok(saved)) setValue(saved);
		} catch {}
	}, [key]);
	const set = (v: string) => {
		setValue(v);
		try {
			localStorage.setItem(key, v);
		} catch {}
	};
	return [value, set] as const;
}

const DEAD = new Set([
	"session_expired",
	"session_stranded",
	"session_not_active",
]);
function isDeadSession(error: unknown) {
	if (ClientError.is(error) && error.status === 404) return true;
	// eve dev leaves runs from its previous start dormant; sends to them fail with 500.
	if (
		process.env.NODE_ENV === "development" &&
		ClientError.is(error) &&
		error.status === 500
	)
		return true;
	const code = (error as { code?: unknown } | undefined)?.code;
	return typeof code === "string" && DEAD.has(code);
}

async function saveSession(id: string, eveSessionId: string) {
	for (let i = 0; i < 3; i++) {
		try {
			const res = await api.api.chats[":id"].$patch({
				param: { id },
				json: { eveSessionId },
			});
			if (res.ok) return true;
		} catch {}
		await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
	}
	return false;
}

// Loading a finished chat replays every helper's stream (hundreds of renders in a group):
// follow only helpers opened after load, unless a turn was still running.
// shortcut: an old helper continued later (same task) shows no live steps until its reply lands.
export function followNew(events?: unknown[]) {
	const list = (events ?? []) as {
		type: string;
		data?: { sessionId?: string };
	}[];
	const count = (t: string) => list.filter((e) => e.type === t).length;
	if (count("turn.started") > count("turn.settled")) return true;
	const old = new Set(
		list.flatMap((e) =>
			e.type === "child.opened" && e.data?.sessionId ? [e.data.sessionId] : [],
		),
	);
	return old.size
		? ({ sessionId }: { sessionId: string }) => !old.has(sessionId)
		: true;
}

const PAGE = 20;
function OlderMessages({
	hidden,
	onMore,
}: {
	hidden: number;
	onMore: () => void;
}) {
	const { start } = useMessageScrollerScrollable();
	// biome-ignore lint/correctness/useExhaustiveDependencies: load when the top is reached
	useEffect(() => {
		if (hidden > 0 && !start) onMore();
	}, [hidden, start]);
	if (hidden === 0) return null;
	return (
		<Button
			variant="outline"
			size="xs"
			className="absolute top-2 left-1/2 z-10 -translate-x-1/2"
			onClick={onMore}
		>
			Show {Math.min(hidden, PAGE)} earlier messages
		</Button>
	);
}

export function Chat({
	chatId: savedChatId,
	sessionId,
	session,
	events,
}: {
	chatId?: string;
	sessionId?: string | null;
	session?: ClientSessionState;
	events?: unknown[];
}) {
	const chatIdRef = useRef(savedChatId);
	const avatarRef = useChatAvatarRef(savedChatId);
	const savedSessionRef = useRef(sessionId ?? undefined);
	const [followAgents] = useState(() => followNew(events));
	const agent = useEveAgent({
		auth: { bearer: async () => (await getToken()) ?? "" },
		followAgents,
		...(sessionId
			? {
					initialSession: session ?? { sessionId, streamIndex: 0 },
					initialEvents: events as UseEveAgentOptions["initialEvents"],
				}
			: {}),
		followWhile: (view) =>
			activeTurn(view) !== undefined || openInteractions(view).length > 0,
		onSessionChange: (session) => {
			const id = chatIdRef.current;
			const sid = session?.sessionId;
			if (!id || !sid || sid === savedSessionRef.current) return;
			savedSessionRef.current = sid;
			void saveSession(id, sid).then((ok) => {
				if (ok) return;
				savedSessionRef.current = undefined;
				toast.error(
					"Could not save this chat. It may be missing from history.",
				);
			});
		},
	});
	useSubagents(agent);
	const [input, setInput] = useState("");
	const [model, setModel] = useStored(
		"k4.model",
		defaultModelId,
		(v) => v.startsWith("byok:") || models.some((m) => m.id === v),
	);
	const own = useOwnModels();
	const [effort, setEffort] = useState<Effort>();
	const [vision, setVision] = useStored("k4.vision", visionModels[0].id, (v) =>
		visionModels.some((m) => m.id === v),
	);
	const [image, setImage] = useStored(
		"k4.image",
		mediaModels.image[0].id,
		isImageModelId,
	);
	const current = modelIn(own, model);
	const textOnly = current.vision === false;
	const [mode, setMode] = useStored("k4.mode", defaultMode, (v) =>
		MODES.includes(v),
	);
	const formRef = useRef<HTMLFormElement>(null);
	const fileRef = useRef<HTMLInputElement>(null);
	const madeAgents = useRef(new Set<string>());
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const marksRef = useRef<HTMLDivElement>(null);
	const [sweep, setSweep] = useState(0);
	const [upload, setUpload] = useState<{
		name: string;
		type?: string;
		key?: string;
		read?: string;
		state: "uploading" | "done" | "error";
	}>();

	async function attach(file: File) {
		const chatId = chatIdRef.current;
		if (!chatId) return;
		const type = file.type || "application/octet-stream";
		setUpload({ name: file.name, state: "uploading" });
		try {
			const res = await api.api.files.upload.$post({
				json: { chatId, name: file.name, type, size: file.size },
			});
			if (!res.ok) throw new Error(String(res.status));
			const { key, name, put, read } = await res.json();
			const sent = await fetch(put, {
				method: "PUT",
				headers: { "content-type": type },
				body: file,
			});
			if (!sent.ok) throw new Error(String(sent.status));
			setUpload({ name, type, key, read, state: "done" });
		} catch {
			setUpload({ name: file.name, state: "error" });
		}
	}

	const dead = isDeadSession(agent.error);
	const resuming = agent.status === "resuming" && !dead;

	// Resume only a running turn; a paused question shows at once from saved events.
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, on open
	useEffect(() => {
		if (
			sessionId &&
			(!events?.length ||
				(activeTurn(agent.view) && openInteractions(agent.view).length === 0))
		)
			void agent.resume().catch(() => {});
	}, []);
	const order = startOrder(agent.events);
	const [past, setPast] = useState<{
		messages: typeof agent.messages;
		order: typeof order;
	}>({ messages: [], order: new Map() });
	const live = past.messages.length
		? agent.messages.filter((m) => !m.metadata?.imported)
		: agent.messages;
	const empty = past.messages.length === 0 && live.length === 0;
	const [shown, setShown] = useState(PAGE);
	// Earlier sessions are over: their rows never stream.
	const rows = [
		...past.messages.map(
			(m, i) => [m, past.order, `p${i}:${m.id}`, true] as const,
		),
		...live.map((m) => [m, order, m.id, false] as const),
	];
	const hidden = Math.max(0, rows.length - shown);
	// A turn paused on a question isn't running: no timer, normal Send.
	const open = openInteractions(agent.view).length;
	const waiting = open > 0;
	useEffect(() => {
		if (chatIdRef.current) notifyAttention(chatIdRef.current, open);
	}, [open]);
	const running = activeTurn(agent.view) !== undefined && !waiting;
	const busy = agent.status === "busy" || running;
	const voice = useDictation((text) =>
		setInput((v) => (v.trim() ? `${v.trimEnd()} ${text}` : text)),
	);
	const menu = usePromptMenu({
		draft: input,
		setDraft: setInput,
		focus: () => inputRef.current?.focus(),
		// Upload needs only the chat row, not a live eve session.
		attach:
			savedChatId || agent.session ? () => fileRef.current?.click() : undefined,
		setMode,
	});
	let savingMemory = false;
	let usingComputer = false;
	let usedComputer = false;
	let asking = false;
	const computerSteps: EveToolPart[] = [];
	for (const m of agent.messages)
		for (const p of m.parts) {
			if (p.type !== "tool") continue;
			const computer =
				p.name.startsWith("computer_") ||
				p.name === "browser" ||
				p.name === "app";
			if (computer) {
				usedComputer = true;
				computerSteps.push(p);
			}
			if (p.name === "create_agent" || p.name === "edit_agent") {
				const out = p.output as { id?: string; name?: string } | undefined;
				if (RUNNING.has(p.state)) madeAgents.current.add(p.callId);
				else if (out?.id && out.name && madeAgents.current.delete(p.callId))
					queueMicrotask(() =>
						notifyChatsChanged({
							id: out.id as string,
							title: out.name as string,
						}),
					);
			}
			if (p.name === "delete_agent") {
				const out = p.output as { deleted?: { id: string }[] } | undefined;
				if (RUNNING.has(p.state)) madeAgents.current.add(p.callId);
				else if (out?.deleted?.length && madeAgents.current.delete(p.callId)) {
					const gone = out.deleted.map((d) => d.id);
					queueMicrotask(() => {
						for (const id of gone) {
							void dropCachedChat(id);
							forgetChatCheck(id);
						}
						notifyChatsChanged();
					});
				}
			}
			if (!RUNNING.has(p.state)) continue;
			if (p.name.startsWith("profile__")) savingMemory = true;
			if (computer) usingComputer = true;
			if (p.name === "ask_question") asking = true;
		}
	if (asking && usedComputer) usingComputer = true;
	useEffect(() => {
		setMemoryBusy(savingMemory);
		return () => setMemoryBusy(false);
	}, [savingMemory]);
	useEffect(() => {
		setComputerBusy(usingComputer);
		return () => setComputerBusy(false);
	}, [usingComputer]);
	const stepsKey = computerSteps.map((p) => p.callId + p.state).join();
	// biome-ignore lint/correctness/useExhaustiveDependencies: stepsKey stands for computerSteps
	useEffect(() => {
		setComputerSteps(computerSteps);
		return () => setComputerSteps([]);
	}, [stepsKey]);
	const eveSession = agent.session?.sessionId;
	useEffect(() => {
		setComputerSession(eveSession, chatIdRef.current);
		return () => setComputerSession(undefined);
	}, [eveSession]);

	useEffect(() => {
		const id = chatIdRef.current;
		if (!id || !agent.session || agent.status !== "idle") return;
		void putCachedChat(id, {
			session: agent.session,
			events: recorded(agent.events),
		});
	}, [agent.status, agent.session, agent.events]);

	// One send at a time: a ref, since state lags a fast double Enter.
	const sending = useRef(false);
	const [pending, setPending] = useState<string>();
	async function send(text: string) {
		if (!text.trim() || resuming || sending.current) return;
		const names = commandsIn(text).map((c) => c.name);
		sending.current = true;
		setPending(
			names.includes("/clear")
				? "Clearing this chat…"
				: names.includes("/compact")
					? "Compacting this chat…"
					: "Sending…",
		);
		try {
			await sendNow(text);
		} finally {
			sending.current = false;
			setPending(undefined);
		}
	}

	async function sendNow(
		text: string,
		dead_ = dead,
		picked?: string[],
		pickedChats?: string[],
	) {
		if (commandsIn(text).some((c) => c.name === "/compact")) {
			setInput("");
			if (!agent.session || dead_)
				return void toast.info("Nothing to compact yet.");
			return void (await agent.compact().then(
				() => toast.success("Compacting this chat to free its context."),
				() => toast.error("Could not compact this chat."),
			));
		}
		if (commandsIn(text).some((c) => c.name === "/clear")) {
			const id = chatIdRef.current;
			setInput("");
			if (!id || empty) return void toast.info("Nothing to clear yet.");
			const res = await api.api.chats[":id"].clear
				.$post({ param: { id } })
				.catch(() => undefined);
			if (!res?.ok) return void toast.error("Could not clear this chat.");
			void dropCachedChat(id);
			forgetChatCheck(id);
			savedSessionRef.current = undefined;
			setPast({ messages: [], order: new Map() });
			agent.newSession();
			return void toast.success("Chat cleared.");
		}
		const t = menu.compose(text.trim());
		const mcp = picked ?? menu.pickedMcp();
		const chats = pickedChats ?? menu.pickedChats();
		menu.clearChips();
		setInput("");
		const reseed = dead_ && chatIdRef.current;
		if (reseed) {
			setPast({ messages: [...past.messages, ...live], order });
			agent.newSession();
		}
		if (!chatIdRef.current) {
			const res = await api.api.chats
				.$post({ json: { title: t.slice(0, 80) } })
				.catch(() => undefined);
			if (!res?.ok) return setInput(t);
			const { id } = await res.json();
			chatIdRef.current = id;
			setUrl(`/dashboard/chat/${encodeURIComponent(id)}`);
			notifyChatsChanged({ id, title: t.slice(0, 80).trim() });
		}
		try {
			const file = upload?.state === "done" ? upload : undefined;
			const inline =
				!textOnly &&
				!(file?.type === "application/pdf" && current.pdf === false);
			const message =
				file?.read && file.type && inline
					? [
							{
								type: "text" as const,
								text: `${t}\n\n(Attached ${file.name}, file id \`${file.key}\`.)`,
							},
							{
								type: "file" as const,
								data: file.read,
								mediaType: file.type,
								filename: file.name,
							},
						]
					: file && !inline
						? `${t}\n\n(Attached ${file.name}, file id \`${file.key}\`.)`
						: t;
			await agent.send(message, {
				clientContext: {
					model,
					reasoning: effort ?? null,
					mode,
					vision,
					image,
					tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
					...(mcp.length ? { mcp } : {}),
					...(chats.length ? { chats } : {}),
					...(reseed ? { reseed } : {}),
					chat: chatIdRef.current,
				},
			});
			if (file) setUpload(undefined);
		} catch (error) {
			// Session gone (other PC or restart): retry once in a new seeded session.
			if (!reseed && isDeadSession(error)) return sendNow(t, true, mcp, chats);
			setInput(t);
		}
	}

	return (
		<ChatFace value={chatIdRef.current}>
			<MessageScrollerProvider autoScroll>
				<div className="flex h-[calc(100dvh-4rem)] min-h-0 w-full flex-col gap-2 px-3 pb-1.5 *:mx-auto *:w-full *:max-w-4xl sm:px-6">
					<div className="min-h-0 flex-1 max-w-none!">
						{resuming && empty ? (
							<MessagesSkeleton />
						) : empty ? (
							<Empty className="h-full">
								<EmptyHeader>
									<EmptyMedia>
										<BotAvatar
											chatId={chatIdRef.current ?? "new"}
											avatar={avatarRef}
											size={88}
											live
											label="Your agent"
										/>
									</EmptyMedia>
									<EmptyTitle>What should we do?</EmptyTitle>
									<EmptyDescription>
										Pick a suggestion below or type your own message.
									</EmptyDescription>
								</EmptyHeader>
							</Empty>
						) : (
							<MessageScroller>
								<MessageScrollerViewport className="scrollbar-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
									<MessageScrollerContent
										aria-busy={busy}
										className="mx-auto max-w-4xl gap-6 pb-8"
									>
										{rows.slice(hidden).map(([m, o, key, ended]) => (
											<MessageScrollerItem key={key} messageId={key}>
												{m.role === "user" ? (
													<UserMessage message={m} />
												) : (
													<AssistantMessage
														message={m}
														streaming={
															!ended &&
															!waiting &&
															m.metadata?.status === "streaming"
														}
														order={o}
													/>
												)}
											</MessageScrollerItem>
										))}
										{busy && live.at(-1)?.role === "user" && (
											<MessageScrollerItem messageId="pending">
												<PendingAssistant />
											</MessageScrollerItem>
										)}
									</MessageScrollerContent>
								</MessageScrollerViewport>
								<OlderMessages
									hidden={hidden}
									onMore={() => setShown((n) => n + PAGE)}
								/>
								<MessageScrollerButton />
							</MessageScroller>
						)}
					</div>

					{!busy && !resuming && empty && (
						<div className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap">
							{SUGGESTIONS.map((s) => (
								<Button
									key={s}
									variant="outline"
									size="sm"
									className="shrink-0"
									onClick={() => void send(s)}
								>
									{s}
								</Button>
							))}
						</div>
					)}

					{agent.error && !busy && !dead && (
						<p role="alert" className="text-sm text-destructive">
							{agent.error.message}
						</p>
					)}

					{!resuming && !dead && (
						<OpenRequests
							view={agent.view}
							onAnswer={(answers) =>
								agent.respond(answers).catch((error: unknown) => {
									if (isDeadSession(error))
										return void toast.info(
											"This session is no longer running (it was on another computer, or the agent restarted). Send a message to continue the chat.",
										);
									if (!/resuming/.test(String((error as Error)?.message)))
										toast.error("Could not send your answer. Try again.");
									throw error;
								})
							}
						/>
					)}

					<form
						ref={formRef}
						className="relative"
						onSubmit={(e) => {
							e.preventDefault();
							void send(input);
						}}
					>
						{menu.menu}
						<InputGroup className="isolate overflow-hidden rounded-xl bg-card shadow-md transition-[border-color,box-shadow] has-[[data-slot=input-group-control]:focus-visible]:ring-2 dark:bg-card">
							{sweep > 0 && (
								<span
									key={sweep}
									data-sweep
									aria-hidden
									className="pointer-events-none absolute inset-0 -z-10 animate-[sweep_900ms_cubic-bezier(0.16,1,0.3,1)_both] bg-[linear-gradient(90deg,transparent,oklch(0.72_0.19_25/0.6),oklch(0.8_0.17_85/0.6),oklch(0.75_0.18_150/0.6),oklch(0.7_0.15_240/0.6),oklch(0.65_0.2_300/0.6),transparent)]"
								/>
							)}
							{(upload || menu.chipList) && (
								<InputGroupAddon
									align="block-start"
									className="flex-wrap gap-1.5"
								>
									{menu.chipList}
									{upload && (
										<Attachment
											size="xs"
											state={upload.state}
											className="max-w-56 animate-[pop-in_200ms_cubic-bezier(0.23,1,0.32,1)_both]"
										>
											{upload.read && upload.type?.startsWith("image/") ? (
												<AttachmentMedia variant="image">
													<Dialog>
														<DialogTrigger
															aria-label={`Preview ${upload.name}`}
															className="size-full cursor-zoom-in"
														>
															<img
																src={upload.read}
																alt=""
																className="size-full object-cover"
															/>
														</DialogTrigger>
														<DialogContent
															showCloseButton={false}
															className="w-auto max-w-[90vw] bg-transparent p-0 ring-0 sm:max-w-[90vw]"
														>
															<img
																src={upload.read}
																alt={upload.name}
																className="max-h-[90vh] max-w-[90vw] rounded-xl object-contain"
															/>
														</DialogContent>
													</Dialog>
												</AttachmentMedia>
											) : (
												<AttachmentMedia>
													<PaperclipIcon />
												</AttachmentMedia>
											)}
											<AttachmentContent>
												<AttachmentTitle>{upload.name}</AttachmentTitle>
												{upload.state === "error" && (
													<AttachmentDescription>
														Upload failed
													</AttachmentDescription>
												)}
											</AttachmentContent>
											<AttachmentActions>
												<AttachmentAction
													aria-label="Remove file"
													onClick={() => setUpload(undefined)}
												>
													<XIcon />
												</AttachmentAction>
											</AttachmentActions>
										</Attachment>
									)}
								</InputGroupAddon>
							)}
							<div className="relative w-full">
								<div
									ref={marksRef}
									aria-hidden
									className="pointer-events-none absolute inset-0 overflow-hidden px-2.5 py-2 text-base break-words whitespace-pre-wrap text-transparent md:text-sm"
								>
									{withCommands(
										`${input}
`,
										// -mx cancels px so the box widens without moving the text under it.
										"-mx-1 rounded-md bg-primary/20 px-1 py-0.5 text-transparent ring-1 ring-primary/50",
									)}
								</div>
								<InputGroupTextarea
									ref={inputRef}
									value={input}
									onChange={(e) => {
										setInput(e.target.value);
										menu.onType();
									}}
									placeholder={
										voice.state === "recording"
											? "Listening…"
											: running
												? "Steer the assistant…"
												: "Ask anything. @ for files and apps, / for commands"
									}
									aria-label="Message"
									aria-expanded={menu.open}
									disabled={resuming}
									className="relative max-h-40 min-h-14 text-base md:text-sm"
									onScroll={(e) => {
										if (marksRef.current)
											marksRef.current.scrollTop = e.currentTarget.scrollTop;
									}}
									onKeyDown={(e) => {
										if (menu.onKeyDown(e)) return e.preventDefault();
										if (
											e.key === "Enter" &&
											!e.shiftKey &&
											!e.nativeEvent.isComposing
										) {
											e.preventDefault();
											formRef.current?.requestSubmit();
										}
									}}
								/>
							</div>
							<InputGroupAddon align="block-end" className="pt-1">
								<input
									ref={fileRef}
									type="file"
									hidden
									onChange={(e) => {
										const f = e.target.files?.[0];
										e.target.value = "";
										if (f) void attach(f);
									}}
								/>
								<InputGroupButton
									type="button"
									size="icon-sm"
									variant={menu.plus ? "secondary" : "ghost"}
									aria-label="Add files, web search and apps"
									aria-expanded={menu.plus}
									disabled={upload?.state === "uploading"}
									className="rounded-lg transition-transform active:scale-95"
									onClick={menu.togglePlus}
								>
									<PlusIcon
										className={
											menu.plus
												? "rotate-45 transition-transform"
												: "transition-transform"
										}
									/>
								</InputGroupButton>
								{voice.supported && (
									<InputGroupButton
										type="button"
										size="icon-sm"
										variant={voice.state === "recording" ? "default" : "ghost"}
										aria-pressed={voice.state === "recording"}
										disabled={voice.state === "working"}
										aria-label={
											voice.state === "recording"
												? "Stop and type what I said"
												: "Voice typing"
										}
										title={
											voice.state === "recording"
												? "Stop and type what I said"
												: "Voice typing"
										}
										onClick={voice.toggle}
									>
										{voice.state === "working" ? (
											<LoaderCircleIcon className="animate-spin" />
										) : voice.state === "recording" ? (
											<span
												aria-hidden
												className="flex h-3.5 items-center gap-0.5"
											>
												{[0, 150, 300].map((d) => (
													<span
														key={d}
														className="h-full w-0.5 animate-[eq-bounce_900ms_ease-in-out_infinite] rounded-full bg-current"
														style={{ animationDelay: `${d}ms` }}
													/>
												))}
											</span>
										) : (
											<MicIcon />
										)}
									</InputGroupButton>
								)}
								<ModelPicker
									model={model}
									effort={effort}
									onModel={(m) => {
										if (m !== model && modelIn(own, m).flagship)
											setSweep((s) => s + 1);
										setModel(m);
										setEffort(undefined);
									}}
									onEffort={setEffort}
								/>
								{textOnly && (
									<VisionPicker value={vision} onChange={setVision} />
								)}
								<ImagePicker value={image} onChange={setImage} />
								<ModePicker value={mode} onChange={setMode} />
								{running && !input.trim() ? (
									<InputGroupButton
										type="button"
										size="icon-sm"
										variant="default"
										className="ml-auto rounded-lg transition-transform active:scale-95"
										onClick={() => void agent.cancel()}
									>
										<SquareIcon />
										<span className="sr-only">Stop</span>
									</InputGroupButton>
								) : (
									<InputGroupButton
										type="submit"
										size="icon-sm"
										variant="default"
										className="ml-auto rounded-lg transition-transform enabled:active:scale-95"
										disabled={!input.trim() || resuming || !!pending}
									>
										{pending ? (
											<LoaderCircleIcon className="animate-spin" />
										) : (
											<ArrowUpIcon />
										)}
										<span className="sr-only">{pending ?? "Send"}</span>
									</InputGroupButton>
								)}
							</InputGroupAddon>
						</InputGroup>
					</form>
					<div
						aria-live="polite"
						className="flex h-5 shrink-0 items-center justify-center"
					>
						{pending ? (
							<p className="flex items-center gap-1.5 text-xs text-muted-foreground">
								<LoaderCircleIcon aria-hidden className="size-3 animate-spin" />
								{pending}
							</p>
						) : (
							<ChatStats
								view={agent.view}
								contextWindow={current.contextWindow}
							/>
						)}
					</div>
				</div>
			</MessageScrollerProvider>
		</ChatFace>
	);
}
