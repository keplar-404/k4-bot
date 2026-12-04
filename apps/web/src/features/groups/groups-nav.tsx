"use client";

import { PlusIcon, SquarePenIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
	SidebarGroup,
	SidebarGroupAction,
	SidebarGroupLabel,
	SidebarMenu,
	SidebarMenuAction,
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
							<SidebarMenuButton
								isActive={pathname === href}
								tooltip={g.name}
								render={<Link href={href} />}
							>
								<UsersIcon />
								<span>{g.name}</span>
							</SidebarMenuButton>
							<SidebarMenuAction
								showOnHover
								aria-label={`Edit ${g.name}`}
								onClick={() => setEditing(g)}
							>
								<SquarePenIcon />
							</SidebarMenuAction>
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
