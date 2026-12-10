"use client";

import { Form, FormField, SubmitButton } from "@/components/form";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";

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
	// false: it failed, keep what was typed.
	onSubmit: (fields: AgentFields) => Promise<boolean | undefined>;
}) {
	return (
		<Form
			defaults={initial}
			action={({ title, instructions, memory }) =>
				onSubmit({
					title: title.trim(),
					instructions: instructions.trim(),
					...(memory === undefined ? {} : { memory }),
				})
			}
		>
			<FieldGroup>
				<FormField
					name="title"
					label="Name"
					required
					autoFocus
					maxLength={200}
					placeholder="Research buddy"
				/>
				<FormField
					name="instructions"
					label="Instructions"
					rows={4}
					maxLength={4000}
					placeholder="Answer in short bullets and cite sources."
					description="Optional. The agent follows them in this chat."
				/>
				{initial?.memory !== undefined && (
					<FormField
						name="memory"
						label="Memory"
						rows={5}
						maxLength={8000}
						placeholder="Nothing saved yet."
						description="This agent's own notes, one per line. No other agent sees them."
					/>
				)}
			</FieldGroup>
			<DialogFooter>
				<Button type="button" variant="outline" onClick={onCancel}>
					Cancel
				</Button>
				<SubmitButton>{submitLabel}</SubmitButton>
			</DialogFooter>
		</Form>
	);
}
