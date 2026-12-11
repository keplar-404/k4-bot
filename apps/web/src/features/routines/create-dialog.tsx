"use client";

import { ClockIcon, ZapIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
	Form,
	FormField,
	type FormValues,
	SubmitButton,
} from "@/components/form";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api } from "@/lib/api";
import { refreshRoutines } from "./data";
import { EventFields, eventConfig } from "./event-fields"; // trigger module
import { type Repeat, RepeatPicker, timezone } from "./timing";

const tomorrowNine = () => {
	const d = new Date(Date.now() + 86_400_000);
	const p = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T09:00`;
};

export function CreateRoutineDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const router = useRouter();
	const [repeat, setRepeat] = useState<Repeat>("daily");
	const [onEvent, setOnEvent] = useState(false); // trigger module

	async function create(v: FormValues) {
		const base = {
			name: v.name,
			instructions: v.instructions,
			timezone: timezone(),
		};
		if (onEvent && !v.slug) {
			toast.error("Pick an app and an event.");
			return false;
		}
		const res = await (onEvent // trigger module
			? api.api["routine-triggers"].$post({
					json: { ...base, slug: v.slug, config: eventConfig(v) },
				})
			: api.api.routines.$post({
					json: { ...base, startAt: v.startAt, repeat },
				})
		).catch(() => undefined);
		if (!res?.ok) {
			const body = (await res?.json().catch(() => ({}))) as
				| { error?: string }
				| undefined;
			toast.error(body?.error ?? "Could not create the routine.");
			return false;
		}
		const { id } = (await res.json()) as { id: string };
		refreshRoutines();
		onOpenChange(false);
		router.push(`/dashboard/routines/${id}`);
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[90vh] gap-0 overflow-hidden p-0 sm:max-w-lg">
				<Form
					action={create}
					defaults={{ startAt: tomorrowNine() }}
					className="flex max-h-[90vh] min-h-0 flex-col"
				>
					<DialogHeader className="border-b p-6 pb-4">
						<DialogTitle>New routine</DialogTitle>
						<DialogDescription>
							{onEvent
								? "The assistant runs this on its own when the app event happens."
								: "The assistant runs this on its own, at the time you pick."}{" "}
							Each run gets its own chat.
						</DialogDescription>
					</DialogHeader>
					<FieldGroup className="min-h-0 overflow-y-auto p-6 *:shrink-0">
						<FormField
							name="name"
							label="Name"
							required
							maxLength={60}
							placeholder="Morning brief"
						/>
						<FormField
							name="instructions"
							label="Instructions"
							required
							rows={4}
							maxLength={4000}
							placeholder="Read my unread email and today's calendar, and send me a short brief on Slack."
						/>
						{/* trigger module */}
						<Field>
							<FieldLabel>When should it run?</FieldLabel>
							<ToggleGroup
								variant="outline"
								size="sm"
								className="grid w-full grid-cols-2"
								value={[onEvent ? "event" : "time"]}
								onValueChange={(v: string[]) =>
									v[0] && setOnEvent(v[0] === "event")
								}
							>
								<ToggleGroupItem value="time">
									<ClockIcon />
									On a schedule
								</ToggleGroupItem>
								<ToggleGroupItem value="event">
									<ZapIcon />
									When an app event happens
								</ToggleGroupItem>
							</ToggleGroup>
						</Field>
						{onEvent ? (
							<EventFields />
						) : (
							<>
								<FormField
									name="startAt"
									label="First run"
									type="datetime-local"
									required
									description={`Your time zone: ${timezone()}`}
								/>
								<Field>
									<FieldLabel>Repeat</FieldLabel>
									<RepeatPicker value={repeat} onChange={setRepeat} />
								</Field>
							</>
						)}
					</FieldGroup>
					<DialogFooter className="border-t p-4">
						<Button
							type="button"
							variant="outline"
							onClick={() => onOpenChange(false)}
						>
							Cancel
						</Button>
						<SubmitButton busy="Creating…">Create</SubmitButton>
					</DialogFooter>
				</Form>
			</DialogContent>
		</Dialog>
	);
}
