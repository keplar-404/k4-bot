"use client";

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

// memory: only when editing an existing agent.
export type AgentFields = {
	title: string;
	instructions: string;
	memory?: string;
};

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
	const [memory, setMemory] = useState(initial?.memory);
	const [busy, setBusy] = useState(false);

	async function submit(e: React.FormEvent) {
		e.preventDefault();
		setBusy(true);
		await onSubmit({
			title: title.trim(),
			instructions: instructions.trim(),
			...(memory === undefined ? {} : { memory }),
		});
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
				{memory !== undefined && (
					<Field>
						<FieldLabel htmlFor="agent-memory">Memory</FieldLabel>
						<Textarea
							id="agent-memory"
							maxLength={8000}
							rows={5}
							value={memory}
							onChange={(e) => setMemory(e.target.value)}
							placeholder="Nothing saved yet."
						/>
						<FieldDescription>
							This agent's own notes, one per line. No other agent sees them.
						</FieldDescription>
					</Field>
				)}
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
