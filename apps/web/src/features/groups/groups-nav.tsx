"use client";

import { PlusIcon, SquarePenIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { GroupStack } from "@/components/bot-avatar";
import { StatusLine, when } from "@/components/chat-history";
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
										className="h-14 gap-3 px-2.5 group-data-[collapsible=icon]:[&_img]:size-7! group-data-[collapsible=icon]:[&_.k4-stack]:w-7! group-data-[collapsible=icon]:[&_.k4-stack]:overflow-hidden group-data-[collapsible=icon]:[&_.k4-stack>*:not(:first-child)]:hidden group-data-[collapsible=icon]:[&_.k4-tile]:size-7! group-data-[collapsible=icon]:[&_svg.k4-crown]:hidden data-active:bg-linear-to-r data-active:from-primary/15 data-active:to-transparent"
									>
										<GroupStack members={g.members} />
										<span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-tight">
											<span className="flex items-baseline gap-2">
												<span className="min-w-0 flex-1 truncate font-semibold text-[15px]">
													{g.name}
												</span>
												<span className="mr-[3px] shrink-0 text-[11px] text-muted-foreground">
													{when(g.updatedAt ?? undefined)}
												</span>
											</span>
											<StatusLine attention={g.attention} status={g.status} />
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
