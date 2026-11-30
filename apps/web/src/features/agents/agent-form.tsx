"use client";

// Chat agents plug-in: the name + instructions form, shared by New chat and Change.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export type AgentFields = { title: string; instructions: string };

export function AgentForm({
	initial,
	submitLabel,
	onCancel,
	onSubmit,
}: {
	initial?: AgentFields;
	submitLabel: string;
	onCancel: () => void;
	onSubmit: (fields: AgentFields) => Promise<void>;
}) {
	const [title, setTitle] = useState(initial?.title ?? "");
	const [instructions, setInstructions] = useState(initial?.instructions ?? "");
	const [busy, setBusy] = useState(false);

	async function submit(e: React.FormEvent) {
		e.preventDefault();
		setBusy(true);
		await onSubmit({ title: title.trim(), instructions: instructions.trim() });
		setBusy(false);
	}

	return (
		<form onSubmit={submit} className="flex flex-col gap-4">
			<FieldGroup>
				<Field>
					<FieldLabel htmlFor="agent-name">Name</FieldLabel>
					<Input
						id="agent-name"
						required
						autoFocus
						maxLength={200}
						value={title}
						onChange={(e) => setTitle(e.target.value)}
						placeholder="Research buddy"
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor="agent-instructions">Instructions</FieldLabel>
					<Textarea
						id="agent-instructions"
						maxLength={4000}
						rows={4}
						value={instructions}
						onChange={(e) => setInstructions(e.target.value)}
						placeholder="Answer in short bullets and cite sources."
					/>
					<FieldDescription>
						Optional. The agent follows them in this chat.
					</FieldDescription>
				</Field>
			</FieldGroup>
			<DialogFooter>
				<Button type="button" variant="outline" onClick={onCancel}>
					Cancel
				</Button>
				<Button type="submit" disabled={busy || !title.trim()}>
					{busy ? "Saving…" : submitLabel}
				</Button>
			</DialogFooter>
		</form>
	);
}
