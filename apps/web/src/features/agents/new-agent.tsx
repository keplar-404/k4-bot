"use client";

// Chat agents plug-in: the sidebar's New chat button. Opens a popup for the chat's
// name and instructions, creates the chat, then opens it.
import { PlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { api, notifyChatsChanged } from "@/lib/api";
import { type AgentFields, AgentForm } from "./agent-form";

export function NewAgentButton() {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	// A new key per open: the form starts empty even if the dialog stayed mounted.
	const [opens, setOpens] = useState(0);

	// Ctrl K (⌘K on Mac) opens it from anywhere.
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey)) return;
			e.preventDefault();
			setOpens((n) => n + 1);
			setOpen(true);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	async function create({ title, instructions }: AgentFields) {
		const res = await api.api.chats
			.$post({ json: { title, ...(instructions ? { instructions } : {}) } })
			.catch(() => undefined);
		if (!res?.ok) return void toast.error("Could not create the chat.");
		const { id } = await res.json();
		notifyChatsChanged({ id, title });
		setOpen(false);
		router.push(`/dashboard/chat/${id}`);
	}

	return (
		<SidebarMenuItem>
			<SidebarMenuButton
				variant="outline"
				tooltip="New chat"
				onClick={() => {
					setOpens((n) => n + 1);
					setOpen(true);
				}}
			>
				<PlusIcon />
				<span className="font-medium">New chat</span>
				<Kbd className="ml-auto font-mono">Ctrl K</Kbd>
			</SidebarMenuButton>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>New chat</DialogTitle>
						<DialogDescription>
							Name this chat's agent and, if you like, tell it how to work.
						</DialogDescription>
					</DialogHeader>
					<AgentForm
						key={opens}
						submitLabel="Create"
						onCancel={() => setOpen(false)}
						onSubmit={create}
					/>
				</DialogContent>
			</Dialog>
		</SidebarMenuItem>
	);
}
