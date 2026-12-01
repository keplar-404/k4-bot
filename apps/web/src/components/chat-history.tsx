"use client";

import {
	LoaderCircleIcon,
	MessageSquareIcon,
	ShieldCheckIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
	SidebarGroup,
	SidebarGroupLabel,
	SidebarMenu,
	SidebarMenuAction,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarMenuSkeleton,
} from "@/components/ui/sidebar";
import { EditAgentAction } from "@/features/agents/edit-agent";
import { api, CHATS_CHANGED } from "@/lib/api";
import {
	dropCachedChat,
	forgetChatCheck,
	getCachedList,
	putCachedList,
} from "@/lib/chat-cache";

type Chat = { id: string; title: string; admin?: boolean };

// The signed-in user's chats (the backend filters by user), newest first.
export function ChatHistory() {
	const [chats, setChats] = useState<Chat[]>([]);
	const [loading, setLoading] = useState(true);
	// A set, so starting a second delete keeps the first one's spinner.
	const [deleting, setDeleting] = useState<ReadonlySet<string>>(new Set());
	const pathname = usePathname();
	const router = useRouter();

	useEffect(() => {
		// This browser's saved list shows at once; the API's answer replaces it.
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
		// A chat made here comes with the event: add it, no reload.
		const changed = (e: Event) => {
			const created = (e as CustomEvent<Chat | undefined>).detail;
			if (!created) return void load();
			setChats((c) => [created, ...c.filter((x) => x.id !== created.id)]);
		};
		window.addEventListener(CHATS_CHANGED, changed);
		return () => window.removeEventListener(CHATS_CHANGED, changed);
	}, []);

	// Save every change (load, create, delete) for the next page load.
	useEffect(() => {
		if (!loading)
			void putCachedList(
				chats.map(({ id, title, admin }) => ({ id, title, admin })),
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

	const row = (chat: Chat) => (
		<SidebarMenuItem key={chat.id}>
			<SidebarMenuButton
				isActive={pathname === `/dashboard/chat/${chat.id}`}
				tooltip={chat.title}
				render={<Link href={`/dashboard/chat/${chat.id}`} />}
			>
				{/* Collapsed sidebar: one icon per chat, its title in the tooltip. */}
				{chat.admin ? (
					<ShieldCheckIcon />
				) : (
					<MessageSquareIcon className="hidden group-data-[collapsible=icon]:block" />
				)}
				<span className={deleting.has(chat.id) ? "shimmer" : undefined}>
					{chat.title}
				</span>
			</SidebarMenuButton>
			{deleting.has(chat.id) ? (
				<SidebarMenuAction aria-label="Deleting">
					<LoaderCircleIcon className="animate-spin" />
				</SidebarMenuAction>
			) : (
				<EditAgentAction
					chat={chat}
					onRenamed={(title) =>
						setChats((c) =>
							c.map((x) => (x.id === chat.id ? { ...x, title } : x)),
						)
					}
					// The Admin chat can be renamed and changed, never deleted.
					onDelete={chat.admin ? undefined : () => void remove(chat)}
				/>
			)}
		</SidebarMenuItem>
	);
	const admin = chats.filter((c) => c.admin);

	return (
		<>
			{/* Pinned above Recent: the chat that manages the other chat agents. */}
			{admin.length > 0 && (
				<SidebarGroup>
					<SidebarGroupLabel className="text-[11px] tracking-wider uppercase">
						Admin
					</SidebarGroupLabel>
					<SidebarMenu>{admin.map(row)}</SidebarMenu>
				</SidebarGroup>
			)}
			<SidebarGroup>
				<SidebarGroupLabel className="text-[11px] tracking-wider uppercase">
					Recent
				</SidebarGroupLabel>
				<SidebarMenu>
					{loading &&
						[0, 1, 2, 3, 4].map((i) => (
							<SidebarMenuItem key={i}>
								<SidebarMenuSkeleton />
							</SidebarMenuItem>
						))}
					{chats.filter((c) => !c.admin).map(row)}
				</SidebarMenu>
			</SidebarGroup>
		</>
	);
}
