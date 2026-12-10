"use client";

import { SquarePenIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { SidebarMenuAction } from "@/components/ui/sidebar";
import { api } from "@/lib/api";
import { type AgentFields, AgentForm } from "./agent-form";

// agent_event.line is int4: a bigger number makes Postgres fail.
const NO_EVENTS = "2147483647";

export function EditAgentAction({
	chat,
	onRenamed,
	onDelete,
}: {
	chat: { id: string; title: string };
	onRenamed: (title: string) => void;
	onDelete?: () => void;
}) {
	const [open, setOpen] = useState(false);
	const [editing, setEditing] = useState<AgentFields>();
	const [loading, setLoading] = useState(false);

	async function change() {
		setLoading(true);
		const res = await api.api.chats[":id"]
			.$get({ param: { id: chat.id }, query: { after: NO_EVENTS } })
			.catch(() => undefined);
		setLoading(false);
		const body = res?.ok ? await res.json() : undefined;
		if (!body || !("chat" in body))
			return void toast.error("Could not load this chat.");
		setEditing({
			title: body.chat.title,
			instructions: body.chat.instructions ?? "",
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
		onRenamed(fields.title);
		setOpen(false);
	}

	return (
		<>
			<SidebarMenuAction
				showOnHover
				aria-label={`Edit ${chat.title}`}
				onClick={() => {
					setEditing(undefined);
					setOpen(true);
				}}
			>
				<SquarePenIcon />
			</SidebarMenuAction>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader className="min-w-0">
						<DialogTitle className="min-w-0 truncate pr-8" title={chat.title}>
							{editing ? "Change agent" : chat.title}
						</DialogTitle>
						<DialogDescription>
							{editing
								? "Its new name and instructions apply from the next message."
								: onDelete
									? "Change this chat's agent, or delete the chat."
									: "Change this chat's agent. It can't be deleted."}
						</DialogDescription>
					</DialogHeader>
					{editing ? (
						<AgentForm
							initial={editing}
							submitLabel="Save"
							onCancel={() => setOpen(false)}
							onSubmit={save}
						/>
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
