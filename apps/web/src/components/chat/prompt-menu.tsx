"use client";

import {
	ArchiveIcon,
	AudioLinesIcon,
	BlocksIcon,
	BrushCleaningIcon,
	ChartNoAxesCombinedIcon,
	GlobeIcon,
	ImageIcon,
	LanguagesIcon,
	LightbulbIcon,
	ListChecksIcon,
	ListCollapseIcon,
	MessageCircleQuestionIcon,
	MessageSquareIcon,
	MusicIcon,
	PaperclipIcon,
	PenLineIcon,
	SearchIcon,
	SparklesIcon,
	VideoIcon,
	XIcon,
	ZapIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { type CachedListItem, getCachedList } from "@/lib/chat-cache";
import { cn } from "@/lib/utils";

type App = { slug: string; name: string; logo?: string; connected: boolean };
type Chip = { key: string; label: string; icon: React.ReactNode; text: string };
type Row = {
	key: string;
	name: string;
	desc: string;
	icon: React.ReactNode;
	run: () => void;
	section: string;
	app?: App;
};

const COMMON: App[] = [
	["gmail", "Gmail"],
	["googlecalendar", "Google Calendar"],
	["googledrive", "Google Drive"],
	["googlesheets", "Google Sheets"],
	["googledocs", "Google Docs"],
	["slack", "Slack"],
	["notion", "Notion"],
	["github", "GitHub"],
	["linear", "Linear"],
	["outlook", "Outlook"],
].map(([slug, name]) => ({
	slug,
	name,
	logo: `https://logos.composio.dev/api/${slug}`,
	connected: false,
}));

type AppsQuery = { q?: string; cursor?: number; status?: "all" | "connected" };
type AppsPage = { connected: App[]; apps: App[]; cursor: number | null };
const pages = new Map<string, Promise<AppsPage>>();
export const clearApps = () => pages.clear();
export function getApps(
	{ q, cursor, status }: AppsQuery = {},
	refresh = false,
): Promise<AppsPage> {
	const key = JSON.stringify([
		q?.trim().toLowerCase() ?? "",
		cursor ?? 0,
		status ?? "all",
	]);
	if (refresh) pages.clear();
	let page = pages.get(key);
	if (!page) {
		page = api.api.me.apps.all
			.$get({
				query: {
					...(q?.trim() ? { q: q.trim() } : {}),
					...(cursor ? { cursor: String(cursor) } : {}),
					...(status ? { status } : {}),
					...(refresh ? { refresh: "1" as const } : {}),
				},
			})
			.then(async (r) => {
				if (!r.ok) throw new Error(String(r.status));
				return (await r.json()) as AppsPage;
			});
		pages.set(key, page);
		page.catch(() => pages.delete(key));
	}
	return page;
}

type Skill = { name: string; description: string };
let skillList: Promise<Skill[]> | undefined;
export const clearSkills = () => {
	skillList = undefined;
};
const skillNames = new Set<string>();
const getSkills = () => {
	skillList ??= api.api.me.skills
		.$get()
		.then(async (r) => (r.ok ? (await r.json()).skills : []))
		.then((list: Skill[]) => {
			for (const k of list) skillNames.add(`/${k.name}`.toLowerCase());
			return list;
		})
		.catch(() => []);
	return skillList;
};

export type McpServer = {
	name: string;
	host: string;
	auth: "none" | "key" | "oauth";
	connected: boolean;
};
let mcpList: Promise<McpServer[]> | undefined;
export const clearMcp = () => {
	mcpList = undefined;
};
export const getMcp = () => {
	mcpList ??= api.api.me.mcp
		.$get()
		.then(async (r) => (r.ok ? (await r.json()).servers : []))
		.catch(() => []);
	return mcpList;
};

const loadConnected = () =>
	getApps()
		.then((p) => p.connected)
		.catch(() => [] as App[]);

const searchApps = (q: string, cursor?: number) =>
	getApps({ q, cursor }).then(({ apps, cursor: next }) => ({
		apps,
		cursor: next,
	}));

const appIcon = (a: Pick<App, "logo">) =>
	a.logo ? (
		// biome-ignore lint/performance/noImgElement: tiny remote app logo
		<img src={a.logo} alt="" loading="lazy" className="size-4 rounded-sm" />
	) : (
		<BlocksIcon />
	);

type Command = {
	name: string;
	desc: string;
	icon: React.ReactNode;
	solo?: boolean;
};
const COMMANDS: Command[] = [
	{ name: "/search", desc: "Search the web", icon: <SearchIcon /> },
	{ name: "/image", desc: "Make an image", icon: <ImageIcon /> },
	{ name: "/video", desc: "Make a short video (paid)", icon: <VideoIcon /> },
	{ name: "/music", desc: "Make a song or clip", icon: <MusicIcon /> },
	{
		name: "/speech",
		desc: "Read text aloud as audio",
		icon: <AudioLinesIcon />,
	},
	{ name: "/translate", desc: "Translate text", icon: <LanguagesIcon /> },
	{ name: "/explain", desc: "Explain simply", icon: <LightbulbIcon /> },
	{
		name: "/visual-replay",
		desc: "Visual report of this chat, or an @chat",
		icon: <ChartNoAxesCombinedIcon />,
	},
	{ name: "/rewrite", desc: "Rewrite or polish text", icon: <PenLineIcon /> },
	{
		name: "/summarize",
		desc: "Summarize this chat, or what you add",
		icon: <ListCollapseIcon />,
		solo: true,
	},
	{
		name: "/compact",
		desc: "Shrink this chat's memory to free context",
		icon: <ArchiveIcon />,
		solo: true,
	},
	{
		name: "/clear",
		desc: "Delete this chat's history and start fresh",
		icon: <BrushCleaningIcon />,
		solo: true,
	},
];

export const isCommand = (word: string) => {
	const w = word.toLowerCase();
	return COMMANDS.some((c) => c.name === w) || skillNames.has(w);
};

export const commandsIn = (text: string) =>
	[...text.matchAll(/(?:^|\s)(\/[\w-]+)(?=\s|$)/g)]
		.map((m) => COMMANDS.find((c) => c.name === m[1].toLowerCase()))
		.filter((c): c is Command => !!c);

function tokenOf(draft: string) {
	const m = /(^|\s)([@/])([\w-]*)$/.exec(draft);
	return m
		? {
				kind: m[2] === "@" ? ("at" as const) : ("slash" as const),
				query: m[3].toLowerCase(),
				start: m.index + m[1].length,
			}
		: null;
}

export function usePromptMenu({
	draft,
	setDraft,
	focus,
	attach,
	setMode,
}: {
	draft: string;
	setDraft: (v: string) => void;
	focus: () => void;
	attach?: () => void;
	setMode: (m: string) => void;
}) {
	const [plus, setPlus] = useState(false);
	const [dismissed, setDismissed] = useState(false);
	const nav = useRef<(e: React.KeyboardEvent) => boolean>(() => false);
	const [search, setSearch] = useState("");
	const [connected, setConnected] = useState<App[]>([]);
	const [found, setFound] = useState<{
		q: string;
		apps: App[];
		cursor: number | null;
		loading: boolean;
	}>({ q: "", apps: [], cursor: null, loading: false });
	const [chips, setChips] = useState<Chip[]>([]);
	const [skills, setSkills] = useState<Skill[]>([]);
	const [servers, setServers] = useState<McpServer[]>([]);
	const [chatList, setChatList] = useState<CachedListItem[]>([]);
	const token = dismissed ? null : tokenOf(draft);
	const kind = plus ? "at" : token?.kind;
	const query = (plus ? search : (token?.query ?? "")).trim().toLowerCase();

	useEffect(() => {
		if (kind === "at") {
			void loadConnected().then(setConnected);
			void getMcp().then(setServers);
			void getCachedList().then((l) => setChatList(l ?? []));
		}
		if (kind === "slash") void getSkills().then(setSkills);
	}, [kind]);

	useEffect(() => {
		if (kind !== "at" || !query) return;
		setFound({ q: query, apps: [], cursor: null, loading: true });
		const t = setTimeout(() => {
			searchApps(query)
				.then((r) =>
					setFound((f) =>
						f.q === query ? { q: query, ...r, loading: false } : f,
					),
				)
				.catch(() => setFound((f) => ({ ...f, loading: false })));
		}, 200);
		return () => clearTimeout(t);
	}, [kind, query]);
	const asked = useRef("");
	const more = () => {
		if (found.loading || found.cursor === null) return;
		const { q, cursor } = found;
		if (asked.current === `${q}:${cursor}`) return;
		asked.current = `${q}:${cursor}`;
		setFound((f) => ({ ...f, loading: true }));
		searchApps(q, cursor)
			.then((r) =>
				setFound((f) =>
					f.q === q
						? {
								q,
								apps: [
									...f.apps,
									...r.apps.filter(
										(a) => !f.apps.some((x) => x.slug === a.slug),
									),
								],
								cursor: r.cursor,
								loading: false,
							}
						: f,
				),
			)
			.catch(() => setFound((f) => ({ ...f, loading: false })));
	};

	const done = () => {
		if (token) setDraft(draft.slice(0, token.start));
		setPlus(false);
		setSearch("");
		focus();
	};
	const chip = (c: Chip) => () => {
		setChips((cs) => [...cs.filter((x) => x.key !== c.key), c]);
		done();
	};
	const mode = (m: string) => () => {
		setMode(m);
		done();
	};
	const appRow = (a: App): Row => ({
		key: a.slug,
		name: a.name,
		desc: a.connected ? "" : "Not connected yet",
		icon: appIcon(a),
		section: "Apps",
		app: a,
		run: chip({
			key: `@${a.slug}`,
			label: a.name,
			icon: appIcon(a),
			text: `@${a.name} `,
		}),
	});

	const mcpRow = (m: McpServer): Row => ({
		key: `mcp:${m.name}`,
		name: m.name,
		desc: m.host,
		icon: appIcon({}),
		section: "Your servers",
		run: chip({
			key: `@mcp:${m.name}`,
			label: m.name,
			icon: appIcon({}),
			text: `@${m.name} `,
		}),
	});

	const chatRow = (c: CachedListItem): Row => ({
		key: `chat:${c.id}`,
		name: c.title,
		desc: "Ask this chat's agent",
		icon: <MessageSquareIcon />,
		section: "Chats",
		run: chip({
			key: `@chat:${c.id}`,
			label: c.title,
			icon: <MessageSquareIcon />,
			text: `@${c.title} `,
		}),
	});
	const chatRows = chatList
		.filter(
			(c) =>
				!location.pathname.endsWith(c.id) &&
				c.title.toLowerCase().includes(query),
		)
		.slice(0, 5)
		.map(chatRow);

	const on = new Set(connected.map((a) => a.slug));
	const apps = query
		? found.q === query
			? found.apps
			: []
		: [...connected, ...COMMON.filter((a) => !on.has(a.slug))];
	const write = (name: string) => {
		setDraft(`${draft.slice(0, token?.start ?? draft.length)}${name} `);
		setPlus(false);
		setSearch("");
		focus();
	};
	const tools: Row[] = [
		{
			key: "attach",
			name: "Add photos & files",
			desc: attach ? "Upload from your device" : "Send a message first",
			icon: <PaperclipIcon />,
			section: "Tools",
			run: () => {
				done();
				attach?.();
			},
		},
		{
			key: "web",
			name: "Web search",
			desc: "Look things up on the web",
			icon: <GlobeIcon />,
			section: "Tools",
			run: () => write("/search"),
		},
	];
	const skillRow = (k: Skill): Row => ({
		key: `skill:${k.name}`,
		name: `/${k.name}`,
		desc: k.description,
		icon: <SparklesIcon />,
		section: "Skills",
		run: () => write(`/${k.name}`),
	});
	const slash = (
		key: string,
		desc: string,
		icon: React.ReactNode,
		section: string,
		run: () => void,
	): Row => ({ key, name: key, desc, icon, section, run });
	const used = commandsIn(draft.slice(0, token?.start ?? draft.length));
	const solo = used.some((c) => c.solo);
	const commandRow = (c: Command): Row => ({
		key: c.name,
		name: c.name,
		desc: c.desc,
		icon: c.icon,
		section: c.solo ? "Actions" : "Commands",
		run: () => write(c.name),
	});
	const rows: Row[] =
		kind === "at"
			? [
					...tools.filter((r) => r.name.toLowerCase().includes(query)),
					...chatRows,
					...servers.filter((m) => m.name.includes(query)).map(mcpRow),
					...apps.map(appRow),
				]
			: kind === "slash" && !solo
				? [
						slash(
							"/ask",
							"Ask before changing anything",
							<MessageCircleQuestionIcon />,
							"Modes",
							mode("ask"),
						),
						slash(
							"/plan",
							"Only plan, web reading only",
							<ListChecksIcon />,
							"Modes",
							mode("plan"),
						),
						slash(
							"/full",
							"Act without asking",
							<ZapIcon />,
							"Modes",
							mode("full"),
						),
						...COMMANDS.filter((c) => !c.solo || !used.length).map(commandRow),
						...skills.map(skillRow),
					].filter((r) => r.name.slice(1).toLowerCase().startsWith(query))
				: [];

	const close = () => {
		setPlus(false);
		setSearch("");
		setDismissed(true);
	};
	const removeChip = (key: string) => {
		setChips((cs) => cs.filter((c) => c.key !== key));
		focus();
	};

	function onKeyDown(e: React.KeyboardEvent) {
		if (
			e.key === "Backspace" &&
			!draft &&
			!(plus && search) &&
			chips.length &&
			e.target instanceof HTMLTextAreaElement
		) {
			setChips((cs) => cs.slice(0, -1));
			return true;
		}
		if (!kind) return false;
		if (e.key === "Escape") {
			close();
			return true;
		}
		return rows.length > 0 && nav.current(e);
	}

	const onSearch = (v: string) => {
		if (plus || !token) setSearch(v);
		else setDraft(`${draft.slice(0, token.start)}@${v.replace(/\s+/g, "-")}`);
	};

	return {
		open: !!kind,
		plus,
		chips,
		togglePlus: () => {
			setDismissed(false);
			setSearch("");
			setPlus((p) => {
				if (p) focus();
				return !p;
			});
		},
		onType: () => {
			setDismissed(false);
			setPlus(false);
		},
		onKeyDown,
		compose: (text: string) => chips.map((c) => c.text).join("") + text,
		pickedMcp: () =>
			chips
				.filter((c) => c.key.startsWith("@mcp:"))
				.map((c) => c.key.slice("@mcp:".length)),
		pickedChats: () =>
			chips
				.filter((c) => c.key.startsWith("@chat:"))
				.map((c) => c.key.slice("@chat:".length)),
		clearChips: () => setChips([]),
		chipList: chips.length ? (
			<ul aria-label="Added to this message" className="flex flex-wrap gap-1.5">
				{chips.map((c) => (
					<li
						key={c.key}
						className="flex h-6 animate-[pop-in_180ms_cubic-bezier(0.23,1,0.32,1)_both] items-center gap-1.5 rounded-md border border-primary/25 bg-primary/10 pr-0.5 pl-1.5 text-xs font-medium text-foreground [&_svg]:size-3.5 [&_svg]:text-primary"
					>
						{c.icon}
						{c.label}
						<button
							type="button"
							data-slot="chip-remove"
							aria-label={`Remove ${c.label}`}
							onClick={() => removeChip(c.key)}
							className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-primary/15 hover:text-foreground [&_svg]:size-3!"
						>
							<XIcon />
						</button>
					</li>
				))}
			</ul>
		) : null,
		menu: kind ? (
			<MenuList
				rows={rows}
				nav={nav}
				reset={`${kind}:${query}`}
				search={
					kind === "at" ? (
						<label className="relative mx-1 mb-1 flex items-center">
							<SearchIcon className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
							<input
								value={plus ? search : (token?.query ?? "")}
								onChange={(e) => onSearch(e.target.value)}
								onKeyDown={(e) => {
									if (onKeyDown(e)) e.preventDefault();
								}}
								onMouseDown={(e) => e.stopPropagation()}
								// biome-ignore lint/a11y/noAutofocus: the menu was just opened for this
								autoFocus={plus}
								placeholder="Search 1,800+ apps"
								aria-label="Search apps"
								className="h-8 w-full rounded-md border bg-transparent pr-2 pl-7 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
							/>
						</label>
					) : null
				}
				status={
					kind === "at" && query
						? found.loading
							? "Searching…"
							: found.q === query && !found.apps.length
								? `No apps match “${query}”`
								: undefined
						: undefined
				}
				onEnd={more}
				footer={
					kind === "at"
						? "Connected apps first. Search to find any other app"
						: "Type to search commands"
				}
				query={query}
			/>
		) : null,
	};
}

function MenuList({
	rows,
	nav,
	reset,
	search,
	status,
	onEnd,
	footer,
	query,
}: {
	rows: Row[];
	nav: React.RefObject<(e: React.KeyboardEvent) => boolean>;
	reset: string;
	search: React.ReactNode;
	status?: string;
	onEnd: () => void;
	footer: string;
	query: string;
}) {
	const refs = useRef<(HTMLButtonElement | null)[]>([]);
	const list = useRef<HTMLDivElement>(null);
	const glide = useRef<HTMLSpanElement>(null);
	const [active, setActive] = useState(0);
	const hovered = useRef<number>(undefined);
	const glideTo = (el?: HTMLElement | null) => {
		const g = glide.current;
		if (!g) return;
		g.style.opacity = el ? "1" : "0";
		if (el) {
			g.style.height = `${el.offsetHeight}px`;
			g.style.transform = `translateY(${el.offsetTop}px)`;
		}
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: back to the first row when the list changes
	useEffect(() => setActive(0), [reset]);
	useLayoutEffect(() => {
		nav.current = (e) => {
			const mouse = list.current?.dataset.input === "mouse";
			const at = mouse ? (hovered.current ?? active) : active;
			if (e.key === "ArrowDown" || e.key === "ArrowUp") {
				delete list.current?.dataset.input;
				hovered.current = undefined;
				setActive(
					(at + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length,
				);
				return true;
			}
			if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
				rows[at]?.run();
				return true;
			}
			return false;
		};
	});

	// biome-ignore lint/correctness/useExhaustiveDependencies: re-place when the rows change (apps load in)
	useLayoutEffect(() => {
		const el = refs.current[active];
		(active === 0 ? el?.parentElement : el)?.scrollIntoView({
			block: "nearest",
		});
		if (list.current?.dataset.input !== "mouse") glideTo(el);
	}, [active, rows.length]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: onEnd is new each render
	useEffect(() => {
		if (active >= rows.length - 3 && rows.length > 0) onEnd();
	}, [active, rows.length]);
	const [connecting, setConnecting] = useState<string>();

	async function connect(slug: string) {
		setConnecting(slug);
		const res = await api.api.me.apps[":slug"].connect
			.$post({ param: { slug }, json: { returnTo: window.location.pathname } })
			.catch(() => undefined);
		const url = res?.ok ? (await res.json()).url : null;
		if (url) window.location.href = url;
		else setConnecting(undefined);
	}

	return (
		<div
			ref={list}
			role="listbox"
			aria-label="Suggestions"
			data-slot="prompt-menu"
			onPointerLeave={() => {
				delete list.current?.dataset.input;
				hovered.current = undefined;
				glideTo(refs.current[active]);
			}}
			onScroll={(e) => {
				const el = e.currentTarget;
				if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) onEnd();
			}}
			className="absolute inset-x-0 bottom-full z-20 mb-2 max-h-96 animate-[pop-in_180ms_cubic-bezier(0.23,1,0.32,1)_both] origin-bottom overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
		>
			{rows.map((r, i) => {
				const heading = r.section !== rows[i - 1]?.section;
				return (
					<div key={r.key}>
						{heading && (
							<div className={cn(i > 0 && "mt-1 border-t pt-1")}>
								<p className="px-2 pt-1 pb-1.5 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
									{r.section}
								</p>
								{r.section === "Apps" && search}
							</div>
						)}
						<button
							type="button"
							role="option"
							data-slot="prompt-menu-item"
							aria-selected={i === active}
							ref={(el) => {
								refs.current[i] = el;
							}}
							// Keep the textarea focused.
							onMouseDown={(e) => e.preventDefault()}
							onPointerMove={(e) => {
								if (hovered.current === i) return;
								hovered.current = i;
								if (list.current) list.current.dataset.input = "mouse";
								glideTo(e.currentTarget);
							}}
							onClick={r.run}
							className="relative z-10 flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left [&_svg]:size-4"
						>
							<span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
								{r.icon}
							</span>
							<span className="shrink-0 text-sm font-medium">{r.name}</span>
							<span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
								{r.desc}
							</span>
							{r.app &&
								(r.app.connected ? (
									<span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
										<span className="size-1.5 rounded-full bg-current" />
										Connected
									</span>
								) : (
									// biome-ignore lint/a11y/useSemanticElements: a <button> can't sit inside the row's <button>
									<span
										role="button"
										tabIndex={-1}
										onClick={(e) => {
											e.stopPropagation();
											if (r.app) void connect(r.app.slug);
										}}
										onKeyDown={() => {}}
										className={cn(
											"shrink-0 text-xs font-medium text-primary hover:underline",
											connecting === r.app.slug && "opacity-50",
										)}
									>
										{connecting === r.app.slug ? "Connecting…" : "Connect"}
									</span>
								))}
						</button>
					</div>
				);
			})}
			<span
				ref={glide}
				aria-hidden
				className="pointer-events-none absolute inset-x-1 top-0 rounded-md bg-accent opacity-0 transition-[transform,height,opacity] duration-[220ms,220ms,150ms] ease-[cubic-bezier(0.23,1,0.32,1)] will-change-transform"
			/>
			{search && !rows.some((r) => r.section === "Apps") && (
				<div className={cn(rows.length > 0 && "mt-1 border-t pt-1")}>
					<p className="px-2 pt-1 pb-1.5 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
						Apps
					</p>
					{search}
				</div>
			)}
			{status && (
				<p
					className={cn(
						"flex h-9 items-center px-2 text-xs text-muted-foreground",
						status === "Searching…" && "shimmer",
					)}
				>
					{status}
				</p>
			)}
			{!search && rows.length === 0 && (
				<p className="flex h-9 items-center px-2 text-xs text-muted-foreground">
					No matches for “{query}”
				</p>
			)}
			<p className="mt-1 border-t px-2 pt-1.5 pb-1 text-[11px] text-muted-foreground">
				{footer}
			</p>
		</div>
	);
}
