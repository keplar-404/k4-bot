"use client";

import { useRef, useState } from "react";
import { Form, FormField, SubmitButton } from "@/components/form";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { AvatarStudio } from "./avatar-studio";

// memory: only when editing an existing agent.
export type AgentFields = {
	title: string;
	instructions: string;
	avatar?: string;
	memory?: string;
};

export function AgentForm({
	initial,
	seed,
	submitLabel,
	onCancel,
	onSubmit,
}: {
	initial?: AgentFields;
	// The chat id (or a fresh one): picks the default face.
	seed: string;
	submitLabel: string;
	onCancel: () => void;
	// false: it failed, keep what was typed.
	onSubmit: (fields: AgentFields) => Promise<boolean | undefined>;
}) {
	const [name, setName] = useState(initial?.title ?? "");
	const [step, setStep] = useState<1 | 2>(1);
	const title = useRef<HTMLDivElement>(null);
	const { avatar, ...defaults } = initial ?? { title: "", instructions: "" };
	const go = (to: 1 | 2) => {
		setStep(to);
		// preventScroll: focusing would scroll the clipped track and cut the fields' left edge.
		if (to === 2)
			setTimeout(
				() =>
					title.current?.querySelector("input")?.focus({ preventScroll: true }),
				250,
			);
	};
	return (
		<Form
			// min-w-0: a grid child of the dialog, else the wheel's full width stretches it.
			className="flex min-w-0 flex-col gap-4"
			defaults={defaults}
			action={({ title, instructions, memory, avatar }) =>
				onSubmit({
					title: title.trim(),
					instructions: instructions.trim(),
					avatar,
					...(memory === undefined ? {} : { memory }),
				})
			}
		>
			<Stepper step={step} onStep={go} />
			{/* Both steps stay mounted: the form reads every field on submit. */}
			<div className="overflow-hidden">
				<div
					className="flex transition-transform duration-300 ease-out motion-reduce:transition-none"
					style={{ transform: `translateX(${step === 1 ? 0 : -100}%)` }}
				>
					<div className="w-full shrink-0 px-0.5" inert={step !== 1}>
						<AvatarStudio seed={seed} initial={avatar} name={name} />
					</div>
					<div
						ref={title}
						className="w-full shrink-0 px-0.5"
						inert={step !== 2}
						onInput={(e) => {
							const t = e.target as HTMLInputElement;
							if (t.name === "title") setName(t.value);
						}}
					>
						<FieldGroup>
							<FormField
								name="title"
								label="Name"
								required
								maxLength={200}
								placeholder="Research buddy"
							/>
							<FormField
								name="instructions"
								label="Instructions"
								rows={3}
								maxLength={4000}
								placeholder="Answer in short bullets and cite sources."
							/>
							{initial?.memory !== undefined && (
								<FormField
									name="memory"
									label="Memory"
									rows={3}
									maxLength={8000}
									placeholder="Nothing saved yet."
								/>
							)}
						</FieldGroup>
					</div>
				</div>
			</div>
			<DialogFooter>
				{step === 1 ? (
					<>
						<Button type="button" variant="outline" onClick={onCancel}>
							Cancel
						</Button>
						<Button type="button" onClick={() => go(2)}>
							Next
						</Button>
					</>
				) : (
					<>
						<Button type="button" variant="outline" onClick={() => go(1)}>
							Back
						</Button>
						<SubmitButton>{submitLabel}</SubmitButton>
					</>
				)}
			</DialogFooter>
		</Form>
	);
}

// [1 Look] ── [2 Details]; the line fills as you move on.
function Stepper({
	step,
	onStep,
}: {
	step: 1 | 2;
	onStep: (s: 1 | 2) => void;
}) {
	const dot = (n: 1 | 2, label: string) => (
		<button
			type="button"
			onClick={() => onStep(n)}
			aria-current={step === n ? "step" : undefined}
			className="flex flex-col items-center gap-1.5"
		>
			<span
				className={cn(
					"grid size-7 place-items-center rounded-full font-medium text-sm tabular-nums transition-colors",
					step >= n
						? "bg-primary text-primary-foreground"
						: "bg-muted text-muted-foreground",
				)}
			>
				{n}
			</span>
			<span
				className={cn(
					"text-xs",
					step === n ? "text-foreground" : "text-muted-foreground",
				)}
			>
				{label}
			</span>
		</button>
	);
	return (
		<nav
			aria-label="Steps"
			className="mx-auto flex w-full max-w-64 items-start"
		>
			{dot(1, "Look")}
			<div className="relative mx-2 mt-3.5 h-0.5 flex-1 overflow-hidden rounded-full bg-muted">
				<div
					className="absolute inset-y-0 left-0 bg-primary transition-[width] duration-300"
					style={{ width: step === 1 ? "50%" : "100%" }}
				/>
			</div>
			{dot(2, "Details")}
		</nav>
	);
}
