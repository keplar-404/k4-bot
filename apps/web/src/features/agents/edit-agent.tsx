"use client";

// Chat agents plug-in: a chat's edit button in the sidebar. Opens a popup with Change
// (the chat's name and instructions) and Delete.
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

// GET /api/chats/:id with `after` past every line: the chat row, no events.
// agent_event.line is a 32-bit int, so its max (a bigger number makes Postgres fail).
const NO_EVENTS = "2147483647";

export function EditAgentAction({
	chat,
	onRenamed,
	onDelete,
}: {
	chat: { id: string; title: string };
	onRenamed: (title: string) => void;
	/** Missing: the chat can't be deleted (the Admin chat). */
	onDelete?: () => void;
}) {
	const [open, setOpen] = useState(false);
	// Set once Change has loaded the chat: the popup shows the form.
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
		});
	}

	async function save(fields: AgentFields) {
		const res = await api.api.chats[":id"]
			.$patch({ param: { id: chat.id }, json: fields })
			.catch(() => undefined);
		if (!res?.ok) return void toast.error("Could not save the changes.");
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
