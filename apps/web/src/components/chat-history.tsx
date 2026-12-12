"use client";

import { LoaderCircleIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BotAvatar } from "@/components/bot-avatar";
import {
	SidebarGroup,
	SidebarGroupLabel,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarMenuSkeleton,
} from "@/components/ui/sidebar";
import { AgentMenu } from "@/features/agents/edit-agent";
import { api, CHAT_ATTENTION, CHATS_CHANGED } from "@/lib/api";
import { setChatAvatars } from "@/lib/avatar";
import {
	dropCachedChat,
	forgetChatCheck,
	getCachedList,
	putCachedList,
} from "@/lib/chat-cache";
import { cn } from "@/lib/utils";

type Chat = {
	id: string;
	title: string;
	admin?: boolean;
	avatar?: string | null;
	updatedAt?: string;
	blurb?: string | null;
	attention?: number;
};

// "3:10 AM" today, "Yesterday", a weekday this week, else a short date.
export function when(iso?: string) {
	if (!iso) return "";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "";
	const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
	if (d.toDateString() === new Date().toDateString())
		return d.toLocaleTimeString("en-US", {
			hour: "numeric",
			minute: "2-digit",
			hour12: true,
		});
	if (days < 2) return "Yesterday";
	if (days < 7) return d.toLocaleDateString([], { weekday: "long" });
	return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function ChatHistory() {
	const [chats, setChats] = useState<Chat[]>([]);
	const [loading, setLoading] = useState(true);
	const [deleting, setDeleting] = useState<ReadonlySet<string>>(new Set());
	const pathname = usePathname();
	const router = useRouter();

	useEffect(() => {
		let fresh = false;
		void getCachedList().then((list) => {
			if (list && !fresh) {
				setChats(list);
				setLoading(false);
			}
		});
		const load = async () => {
			const res = await api.api.chats.$get().catch(() => undefined);
			if (res?.ok) {
				fresh = true;
				setChats((await res.json()).chats);
			}
			setLoading(false);
		};
		void load();
		const changed = (e: Event) => {
			const created = (e as CustomEvent<Chat | undefined>).detail;
			if (!created) return void load();
			setChats((c) => [created, ...c.filter((x) => x.id !== created.id)]);
		};
		const attention = (e: Event) => {
			const { id, n } = (e as CustomEvent<{ id: string; n: number }>).detail;
			setChats((c) => c.map((x) => (x.id === id ? { ...x, attention: n } : x)));
		};
		window.addEventListener(CHATS_CHANGED, changed);
		window.addEventListener(CHAT_ATTENTION, attention);
		return () => {
			window.removeEventListener(CHATS_CHANGED, changed);
			window.removeEventListener(CHAT_ATTENTION, attention);
		};
	}, []);

	useEffect(() => {
		setChatAvatars(chats);
		if (!loading)
			void putCachedList(
				chats.map(
					({ id, title, admin, avatar, updatedAt, blurb, attention }) => ({
						id,
						title,
						admin,
						avatar,
						updatedAt,
						blurb,
						attention,
					}),
				),
			);
	}, [chats, loading]);

	async function remove(chat: Chat) {
		setDeleting((s) => new Set(s).add(chat.id));
		const res = await api.api.chats[":id"]
			.$delete({ param: { id: chat.id } })
			.catch(() => undefined);
		setDeleting((s) => {
			const next = new Set(s);
			next.delete(chat.id);
			return next;
		});
		if (!res?.ok) return;
		void dropCachedChat(chat.id);
		forgetChatCheck(chat.id);
		setChats((c) => c.filter((x) => x.id !== chat.id));
		if (pathname === `/dashboard/chat/${chat.id}`)
			router.push("/dashboard/chat");
	}

	const row = (chat: Chat) => {
		// The Admin row shows only its name.
		const blurb = chat.admin ? "" : chat.blurb?.trim();
		return (
			<SidebarMenuItem key={chat.id}>
				<AgentMenu
					chat={chat}
					onRenamed={(change) =>
						setChats((c) =>
							c.map((x) => (x.id === chat.id ? { ...x, ...change } : x)),
						)
					}
					onDelete={chat.admin ? undefined : () => void remove(chat)}
				>
					<SidebarMenuButton
						size="lg"
						isActive={pathname === `/dashboard/chat/${chat.id}`}
						tooltip={chat.title}
						render={<Link href={`/dashboard/chat/${chat.id}`} />}
						className="h-11 gap-2.5 px-2 data-active:bg-linear-to-r data-active:from-primary/15 data-active:to-transparent"
					>
						<BotAvatar chatId={chat.id} avatar={chat.avatar} size={30} />
						<span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-tight">
							<span className="flex items-baseline gap-2">
								<span
									className={cn(
										"min-w-0 flex-1 truncate font-semibold",
										deleting.has(chat.id) && "shimmer",
									)}
								>
									{/* At most 11 characters; the tooltip has the full name. */}
									{chat.title.length > 11
										? `${chat.title.slice(0, 11).trimEnd()}…`
										: chat.title}
								</span>
								{!!chat.attention && (
									<span
										className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 font-semibold text-[11px] text-primary-foreground tabular-nums"
										title={`${chat.attention} waiting for you`}
									>
										{chat.attention}
									</span>
								)}
								<span className="mr-[3px] shrink-0 text-[11px] text-muted-foreground">
									{when(chat.updatedAt)}
								</span>
							</span>
							{blurb && (
								<span className="truncate text-muted-foreground text-xs">
									{blurb}
								</span>
							)}
						</span>
						{deleting.has(chat.id) && (
							<LoaderCircleIcon className="animate-spin text-muted-foreground" />
						)}
					</SidebarMenuButton>
				</AgentMenu>
			</SidebarMenuItem>
		);
	};
	return (
		<SidebarGroup>
			<SidebarGroupLabel className="text-[11px] tracking-wider uppercase">
				Agents
			</SidebarGroupLabel>
			<SidebarMenu>
				{loading &&
					[0, 1, 2, 3, 4].map((i) => (
						<SidebarMenuItem key={i}>
							<SidebarMenuSkeleton />
						</SidebarMenuItem>
					))}
				{/* The Admin is a card like the others, pinned first. */}
				{chats.filter((c) => c.admin).map(row)}
				{chats.filter((c) => !c.admin).map(row)}
			</SidebarMenu>
		</SidebarGroup>
	);
}
