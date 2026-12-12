"use client";

import { BotIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import type * as React from "react";
import { ChatHistory } from "@/components/chat-history";
import { NavUser } from "@/components/nav-user";
import { Glide } from "@/components/ui/glide";
import { Kbd } from "@/components/ui/kbd";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarHeader,
	SidebarInput,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarRail,
	SidebarSeparator,
	useSidebar,
} from "@/components/ui/sidebar";
import { NewAgentButton } from "@/features/agents/new-agent";
import { GroupsNav } from "@/features/groups/groups-nav";
import { RoutinesGroup } from "@/features/routines/routines-group";

const MENU_ITEMS =
	"[data-sidebar=menu-button],[data-slot=sidebar-menu-sub-button]";

export function AppSidebar({
	user,
	...props
}: React.ComponentProps<typeof Sidebar> & {
	user: { name: string; email: string; image?: string | null };
}) {
	const { setOpen } = useSidebar();
	return (
		<Sidebar collapsible="icon" {...props}>
			<SidebarHeader>
				<Glide items={MENU_ITEMS} className="bg-sidebar-accent" />
				<SidebarMenu>
					<SidebarMenuItem>
						<SidebarMenuButton
							size="lg"
							tooltip="K4"
							render={<Link href="/dashboard/chat" />}
						>
							<div className="flex aspect-square size-7 items-center justify-center rounded-lg bg-linear-to-br from-primary to-amber-400 text-primary-foreground shadow-sm">
								<BotIcon className="size-3.5" />
							</div>
							<span className="flex-1 truncate font-bold text-base tracking-tight">
								K4
							</span>
						</SidebarMenuButton>
					</SidebarMenuItem>
					<NewAgentButton />
					<SidebarMenuItem className="hidden group-data-[collapsible=icon]:block">
						<SidebarMenuButton
							tooltip="Search"
							onClick={() => {
								setOpen(true);
								setTimeout(
									() => document.getElementById("chat-search")?.focus(),
									250,
								);
							}}
						>
							<SearchIcon />
							<span>Search</span>
						</SidebarMenuButton>
					</SidebarMenuItem>
				</SidebarMenu>
				<div className="relative group-data-[collapsible=icon]:hidden">
					<SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground" />
					<SidebarInput
						id="chat-search"
						placeholder="Search chats, agents…"
						aria-label="Search chats"
						className="px-8"
					/>
					<Kbd className="absolute top-1/2 right-1.5 -translate-y-1/2 font-mono">
						/
					</Kbd>
				</div>
			</SidebarHeader>
			<SidebarSeparator className="hidden group-data-[collapsible=icon]:block" />
			<SidebarContent className="px-1">
				<Glide items={MENU_ITEMS} className="bg-sidebar-accent" />
				<GroupsNav />
				<SidebarSeparator className="hidden group-data-[collapsible=icon]:block" />
				<RoutinesGroup />
				<ChatHistory />
			</SidebarContent>
			<SidebarFooter className="border-t border-sidebar-border">
				<NavUser user={user} />
			</SidebarFooter>
			<SidebarRail />
		</Sidebar>
	);
}
