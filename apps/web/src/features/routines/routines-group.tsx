"use client";

import { ClockIcon, PlusIcon, ZapIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { when } from "@/components/chat-history";
import { cn } from "@/lib/utils";

const REPEAT_LABEL: Record<string, string> = {
	once: "Once",
	daily: "Daily",
	weekdays: "Weekdays",
	weekly: "Weekly",
	monthly: "Monthly",
};

// "Daily · 9:00 AM", "On event", or "Paused".
function schedule(r: { enabled: boolean; startAt: string; repeat: string }) {
	if (!r.enabled) return "Paused";
	if (!r.startAt) return "On event";
	const [h, m] = r.startAt.slice(11, 16).split(":").map(Number);
	const time = `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
	return `${REPEAT_LABEL[r.repeat] ?? r.repeat} · ${time}`;
}

import {
	SidebarGroup,
	SidebarGroupAction,
	SidebarGroupLabel,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarMenuSkeleton,
} from "@/components/ui/sidebar";
import { CreateRoutineDialog } from "./create-dialog";
import { useRoutines } from "./data";

export function RoutinesGroup() {
	const { data } = useRoutines();
	const pathname = usePathname();
	const [open, setOpen] = useState(false);
	return (
		<SidebarGroup>
			<SidebarGroupLabel className="text-[11px] tracking-wider uppercase">
				Routines
			</SidebarGroupLabel>
			<SidebarGroupAction title="New routine" onClick={() => setOpen(true)}>
				<PlusIcon />
				<span className="sr-only">New routine</span>
			</SidebarGroupAction>
			<SidebarMenu>
				{!data &&
					[0, 1].map((i) => (
						<SidebarMenuItem key={i}>
							<SidebarMenuSkeleton />
						</SidebarMenuItem>
					))}
				{data?.routines.map((r) => {
					const href = `/dashboard/routines/${r.id}`;
					return (
						<SidebarMenuItem key={r.id}>
							<SidebarMenuButton
								size="lg"
								className="h-14 gap-3 px-2.5 group-data-[collapsible=icon]:[&_img]:size-7! group-data-[collapsible=icon]:[&_.k4-stack]:w-7! group-data-[collapsible=icon]:[&_.k4-stack]:overflow-hidden group-data-[collapsible=icon]:[&_.k4-tile]:size-7! group-data-[collapsible=icon]:[&_svg.k4-crown]:hidden data-active:bg-linear-to-r data-active:from-primary/15 data-active:to-transparent"
								isActive={pathname.startsWith(href)}
								tooltip={r.name}
								render={<Link href={href} />}
							>
								<span
									className={cn(
										"k4-tile grid size-9 shrink-0 place-items-center rounded-xl",
										r.startAt
											? "bg-primary/15 text-primary"
											: "bg-amber-400/15 text-amber-400",
										!r.enabled && "opacity-40",
									)}
								>
									{r.startAt ? <ClockIcon /> : <ZapIcon />}
								</span>
								<span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-tight">
									<span className="flex items-baseline gap-2">
										<span className="min-w-0 flex-1 truncate font-semibold text-[15px]">
											{r.name}
										</span>
										{r.needs > 0 && (
											<span
												className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 font-semibold text-[11px] text-primary-foreground tabular-nums"
												title={`${r.needs} need you`}
											>
												{r.needs}
											</span>
										)}
										<span className="mr-[3px] shrink-0 text-[11px] text-muted-foreground">
											{when(r.lastRun ?? undefined)}
										</span>
									</span>
									<span className="truncate text-muted-foreground text-xs">
										{schedule(r)}
									</span>
								</span>
							</SidebarMenuButton>
						</SidebarMenuItem>
					);
				})}
			</SidebarMenu>
			<CreateRoutineDialog open={open} onOpenChange={setOpen} />
		</SidebarGroup>
	);
}
