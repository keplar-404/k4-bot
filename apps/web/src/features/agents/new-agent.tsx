"use client";

import { SquarePenIcon } from "lucide-react";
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
	// Seeds the default face; a new one per open, like the form key.
	const seed = `new-${opens}`;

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

	async function create({ title, instructions, avatar }: AgentFields) {
		const res = await api.api.chats
			.$post({
				json: {
					title,
					...(instructions ? { instructions } : {}),
					...(avatar ? { avatar } : {}),
				},
			})
			.catch(() => undefined);
		if (!res?.ok) {
			toast.error("Could not create the chat.");
			return false;
		}
		const { id } = await res.json();
		notifyChatsChanged({
			id,
			title,
			avatar,
			blurb: instructions.slice(0, 80),
			updatedAt: new Date().toISOString(),
		});
		setOpen(false);
		router.push(`/dashboard/chat/${id}`);
	}

	return (
		<SidebarMenuItem>
			<SidebarMenuButton
				variant="outline"
				tooltip="New chat"
				className="h-9 rounded-lg bg-card shadow-sm"
				onClick={() => {
					setOpens((n) => n + 1);
					setOpen(true);
				}}
			>
				<SquarePenIcon />
				<span className="font-medium">New chat</span>
				<Kbd className="ml-auto font-mono">Ctrl K</Kbd>
			</SidebarMenuButton>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle>Meet your new agent</DialogTitle>
						<DialogDescription>
							Give it a face and a name. It follows your cursor and shows what
							it's doing.
						</DialogDescription>
					</DialogHeader>
					<AgentForm
						key={opens}
						seed={seed}
						submitLabel="Create"
						onCancel={() => setOpen(false)}
						onSubmit={create}
					/>
				</DialogContent>
			</Dialog>
		</SidebarMenuItem>
	);
}
