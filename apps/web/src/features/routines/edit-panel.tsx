"use client";

import { ClockIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { create } from "zustand";
import {
	Form,
	FormField,
	type FormValues,
	SubmitButton,
} from "@/components/form";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@/components/ui/field";
import { api } from "@/lib/api";
import { closePanelTab, openPanelTab } from "@/lib/chat-ui";
import { refreshRoutines, useRoutine } from "./data";
import { type Repeat, RepeatPicker, timezone } from "./timing";

// `owner` stops an old run chat's late cleanup closing the new tab.
const useCurrentStore = create<{ id?: string; owner?: object }>(() => ({}));
const useCurrent = () => useCurrentStore((s) => s.id);

export function useEditRoutine(routineId: string) {
	useEffect(() => {
		const owner = {};
		useCurrentStore.setState({ id: routineId, owner });
		// A run may have just saved new steps: don't show the cached copy.
		refreshRoutines(routineId);
		openPanelTab("routine");
		return () => {
			if (useCurrentStore.getState().owner !== owner) return;
			useCurrentStore.setState({ id: undefined, owner: undefined });
			closePanelTab("routine");
		};
	}, [routineId]);
}

export function RoutineEditPanel() {
	const id = useCurrent();
	const r = useRoutine(id).data?.routine;
	if (!id)
		return (
			<p className="p-4 text-sm text-muted-foreground">
				Open a routine run to edit it.
			</p>
		);
	if (!r) return <p className="p-4 text-sm text-muted-foreground">Loading…</p>;
	// key: a new routine starts a fresh form, not on every refresh.
	return <EditForm key={r.id} r={r} />;
}

type Routine = NonNullable<ReturnType<typeof useRoutine>["data"]>["routine"];

function EditForm({ r }: { r: Routine }) {
	const [repeat, setRepeat] = useState(r.repeat as Repeat);

	async function save(v: FormValues) {
		const res = await api.api.routines[":id"]
			.$patch({
				param: { id: r.id },
				json: {
					name: v.name,
					instructions: v.instructions,
					// An event routine (trigger module) has no clock.
					...(r.startAt && { startAt: v.startAt, repeat }),
					timezone: timezone(),
				},
			})
			.catch(() => undefined);
		if (!res?.ok) {
			toast.error("Could not save the routine.");
			return false;
		}
		toast.success("Routine saved");
		refreshRoutines(r.id);
	}

	return (
		<Form
			action={save}
			defaults={{
				name: r.name,
				instructions: r.instructions,
				startAt: r.startAt,
			}}
			keep
			className="flex w-full min-w-0 flex-col gap-4 p-4"
		>
			<FieldGroup>
				<FormField name="name" label="Name" required maxLength={60} />
				<FormField
					name="instructions"
					label="Instructions"
					required
					rows={4}
					maxLength={4000}
				/>
				<Note
					label="Steps that worked"
					text={r.steps}
					empty="The assistant saves these after a run succeeds."
					hint="Written by the assistant. Given to every new run."
				/>
				<Note
					label="No approval needed for"
					text={r.autoOk}
					empty="The assistant lists these after a run succeeds."
					hint="Written by the assistant. Sending, posting, merging and deleting always ask you."
				/>
				{r.startAt && (
					<>
						<FormField
							name="startAt"
							label="First run"
							type="datetime-local"
							required
						/>
						<Field>
							<FieldLabel>Repeat</FieldLabel>
							<RepeatPicker value={repeat} onChange={setRepeat} />
						</Field>
					</>
				)}
			</FieldGroup>
			<SubmitButton>Save</SubmitButton>
		</Form>
	);
}

function Note({
	label,
	text,
	empty,
	hint,
}: {
	label: string;
	text?: string;
	empty: string;
	hint: string;
}) {
	return (
		<Field>
			<FieldLabel>{label}</FieldLabel>
			<p className="rounded-md border bg-muted/50 px-3 py-2 text-sm whitespace-pre-wrap text-muted-foreground">
				{text || empty}
			</p>
			<FieldDescription>{hint}</FieldDescription>
		</Field>
	);
}

export function RoutineStartCard() {
	if (!useCurrent()) return null;
	return (
		<button
			type="button"
			data-glide-item
			onClick={() => openPanelTab("routine")}
			className="flex w-full items-center gap-4 rounded-xl border bg-card px-5 py-4 text-left text-card-foreground transition-colors hover:bg-accent"
		>
			<span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
				<ClockIcon className="size-4" aria-hidden />
			</span>
			<span className="min-w-0 flex-1">
				<span className="block font-medium">Edit routine</span>
				<span className="block text-xs text-muted-foreground">
					Name, instructions, schedule and saved steps
				</span>
			</span>
		</button>
	);
}
