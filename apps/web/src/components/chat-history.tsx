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
		window.addEventListener(CHATS_CHANGED, changed);
		return () => window.removeEventListener(CHATS_CHANGED, changed);
	}, []);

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
					onDelete={chat.admin ? undefined : () => void remove(chat)}
				/>
			)}
		</SidebarMenuItem>
	);
	const admin = chats.filter((c) => c.admin);

	return (
		<>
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
