"use client";

import { PlusIcon, SquarePenIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { GroupAvatar } from "@/components/bot-avatar";
import { when } from "@/components/chat-history";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
	SidebarGroup,
	SidebarGroupAction,
	SidebarGroupLabel,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarMenuSkeleton,
} from "@/components/ui/sidebar";
import { CreateGroupDialog } from "./create-dialog";
import { type GroupItem, useGroups } from "./data";

export function GroupsNav() {
	const list = useGroups();
	const pathname = usePathname();
	const [open, setOpen] = useState(false);
	const [editing, setEditing] = useState<GroupItem>();
	return (
		<SidebarGroup>
			<SidebarGroupLabel className="text-[11px] tracking-wider uppercase">
				Groups
			</SidebarGroupLabel>
			<SidebarGroupAction title="New group" onClick={() => setOpen(true)}>
				<PlusIcon />
				<span className="sr-only">New group</span>
			</SidebarGroupAction>
			<SidebarMenu>
				{!list && (
					<SidebarMenuItem>
						<SidebarMenuSkeleton />
					</SidebarMenuItem>
				)}
				{list?.map((g) => {
					const href = `/dashboard/chat/${g.id}`;
					return (
						<SidebarMenuItem key={g.id}>
							<ContextMenu>
								<ContextMenuTrigger className="contents">
									<SidebarMenuButton
										size="lg"
										isActive={pathname === href}
										tooltip={g.name}
										render={<Link href={href} />}
										className="h-12 gap-2.5 px-2 data-active:bg-linear-to-r data-active:from-primary/15 data-active:to-transparent"
									>
										<GroupAvatar members={g.members} />
										<span className="min-w-0 flex-1 truncate font-semibold">
											{g.name}
										</span>
										<span className="shrink-0 text-[11px] text-muted-foreground">
											{when(g.updatedAt ?? undefined)}
										</span>
									</SidebarMenuButton>
								</ContextMenuTrigger>
								<ContextMenuContent className="min-w-44">
									<ContextMenuItem onClick={() => setEditing(g)}>
										<SquarePenIcon />
										Edit group
									</ContextMenuItem>
								</ContextMenuContent>
							</ContextMenu>
						</SidebarMenuItem>
					);
				})}
			</SidebarMenu>
			<CreateGroupDialog open={open} onOpenChange={setOpen} />
			<CreateGroupDialog
				open={!!editing}
				onOpenChange={(o) => !o && setEditing(undefined)}
				group={editing}
			/>
		</SidebarGroup>
	);
}
