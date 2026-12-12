"use client";

import { SquarePenIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { type AgentFields, AgentForm } from "./agent-form";

// agent_event.line is int4: a bigger number makes Postgres fail.
const NO_EVENTS = "2147483647";

// Opens one agent's editor from elsewhere (the right panel's Memory card).
export const EDIT_AGENT = "k4:edit-agent";
export const editAgent = (id: string) =>
	window.dispatchEvent(new CustomEvent(EDIT_AGENT, { detail: id }));

// Right-click (or long-press) a row: edit or delete its agent.
export function AgentMenu({
	children,
	chat,
	onRenamed,
	onDelete,
}: {
	chat: { id: string; title: string; avatar?: string | null };
	onRenamed: (change: {
		title: string;
		avatar?: string | null;
		blurb?: string;
	}) => void;
	onDelete?: () => void;
	children: React.ReactNode;
}) {
	const [open, setOpen] = useState(false);
	const [editing, setEditing] = useState<AgentFields>();
	const [loading, setLoading] = useState(false);
	// Opened from "Edit agent": show the loading form, not the Change/Delete choice.
	const [wantEdit, setWantEdit] = useState(false);

	// Fetched when the menu opens, so the form is usually ready by the click.
	const pending = useRef<Promise<unknown>>(undefined);
	const load = () =>
		(pending.current ??= api.api.chats[":id"]
			.$get({ param: { id: chat.id }, query: { after: NO_EVENTS } })
			.then((r) => (r.ok ? r.json() : undefined))
			.catch(() => undefined)
			.finally(() => {
				// Next open fetches fresh data.
				setTimeout(() => {
					pending.current = undefined;
				}, 30_000);
			}));

	const startEdit = () => {
		setEditing(undefined);
		setWantEdit(true);
		setOpen(true);
		void change();
	};
	useEffect(() => {
		const on = (e: Event) =>
			(e as CustomEvent<string>).detail === chat.id && startEdit();
		window.addEventListener(EDIT_AGENT, on);
		return () => window.removeEventListener(EDIT_AGENT, on);
	});

	async function change() {
		setLoading(true);
		const body = (await load()) as
			| Awaited<
					ReturnType<
						Awaited<ReturnType<(typeof api.api.chats)[":id"]["$get"]>>["json"]
					>
			  >
			| undefined;
		setLoading(false);
		if (!body || !("chat" in body)) {
			setWantEdit(false);
			return void toast.error("Could not load this chat.");
		}
		setEditing({
			title: body.chat.title,
			instructions: body.chat.instructions ?? "",
			avatar: body.chat.avatar ?? undefined,
			memory: body.chat.memory ?? "",
		});
	}

	async function save({ memory, ...fields }: AgentFields) {
		const was = editing?.memory;
		// Memory only when changed, with what it was, so a newer agent save isn't overwritten.
		const json =
			memory !== undefined && was !== undefined && memory !== was
				? { ...fields, memory, memoryWas: was }
				: fields;
		const res = await api.api.chats[":id"]
			.$patch({ param: { id: chat.id }, json })
			.catch(() => undefined);
		if (res?.status === 409) {
			toast.error(
				"The agent changed its memory meanwhile. Reopen and try again.",
			);
			return false;
		}
		if (!res?.ok) {
			toast.error("Could not save the changes.");
			return false;
		}
		pending.current = undefined;
		onRenamed({
			title: fields.title,
			avatar: fields.avatar ?? chat.avatar,
			blurb: fields.instructions.slice(0, 80),
		});
		setOpen(false);
	}

	return (
		<>
			<ContextMenu onOpenChange={(o) => o && void load()}>
				<ContextMenuTrigger className="contents">{children}</ContextMenuTrigger>
				<ContextMenuContent className="min-w-44">
					<ContextMenuItem onClick={startEdit}>
						<SquarePenIcon />
						Edit agent
					</ContextMenuItem>
					{onDelete && (
						<ContextMenuItem
							variant="destructive"
							onClick={() => {
								setEditing(undefined);
								setWantEdit(false);
								setOpen(true);
							}}
						>
							<Trash2Icon />
							Delete…
						</ContextMenuItem>
					)}
				</ContextMenuContent>
			</ContextMenu>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent
					className={cn(
						"max-h-[calc(100dvh-2rem)] overflow-y-auto",
						editing || wantEdit ? "sm:max-w-2xl" : "sm:max-w-lg",
					)}
				>
					<DialogHeader className="min-w-0">
						<DialogTitle className="min-w-0 truncate pr-8" title={chat.title}>
							{editing || wantEdit ? "Change agent" : chat.title}
						</DialogTitle>
						<DialogDescription>
							{editing || wantEdit
								? "Its new name and instructions apply from the next message."
								: onDelete
									? "Change this chat's agent, or delete the chat."
									: "Change this chat's agent. It can't be deleted."}
						</DialogDescription>
					</DialogHeader>
					{editing ? (
						<AgentForm
							initial={editing}
							seed={chat.id}
							submitLabel="Save"
							onCancel={() => setOpen(false)}
							onSubmit={save}
						/>
					) : wantEdit ? (
						<p className="py-6 text-center text-sm text-muted-foreground">
							Loading…
						</p>
					) : (
						<DialogFooter>
							<Button variant="outline" disabled={loading} onClick={change}>
								<SquarePenIcon data-icon="inline-start" />
								{loading ? "Loading…" : "Change"}
							</Button>
							{onDelete && (
								<Button
									variant="destructive"
									onClick={() => {
										setOpen(false);
										onDelete();
									}}
								>
									<Trash2Icon data-icon="inline-start" />
									Delete
								</Button>
							)}
						</DialogFooter>
					)}
				</DialogContent>
			</Dialog>
		</>
	);
}
