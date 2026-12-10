"use client";

// Every form: plain inputs with a name, read on submit (React 19 form actions).
import { createContext, useActionState, useContext, useId } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export type FormValues = Record<string, string>;
const Values = createContext<FormValues>({});

// action returns false when it failed: the fields keep what was typed. Otherwise they go back to defaults,
// or keep the saved values with `keep` (edit forms).
export function Form({
	action,
	defaults = {},
	keep = false,
	children,
	className = "flex flex-col gap-4",
}: {
	action: (values: FormValues) => Promise<unknown>;
	defaults?: FormValues;
	keep?: boolean;
	children: React.ReactNode;
	className?: string;
}) {
	const [values, run] = useActionState(
		async (_: FormValues, form: FormData) => {
			const v: FormValues = {};
			for (const [k, x] of form) if (typeof x === "string") v[k] = x;
			return (await action(v)) === false || keep ? v : defaults;
		},
		defaults,
	);
	return (
		<form action={run} className={className}>
			<Values value={values}>{children}</Values>
		</form>
	);
}

// rows makes it a textarea. A required single line can't be only spaces.
export function FormField({
	name,
	label,
	description,
	rows,
	...props
}: React.ComponentProps<"input"> & {
	name: string;
	label: string;
	description?: React.ReactNode;
	rows?: number;
}) {
	const id = useId();
	const value = useContext(Values)[name] ?? props.defaultValue;
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			{rows ? (
				<Textarea
					{...(props as React.ComponentProps<"textarea">)}
					id={id}
					name={name}
					rows={rows}
					defaultValue={value}
				/>
			) : (
				<Input
					pattern={props.required ? ".*\\S.*" : undefined}
					{...props}
					id={id}
					name={name}
					defaultValue={value}
				/>
			)}
			{description && <FieldDescription>{description}</FieldDescription>}
		</Field>
	);
}

// For inputs with their own layout: the values the form fields should show.
export const useFormValues = () => useContext(Values);

// An Input that keeps what was typed when the action fails.
export function FormInput(
	props: React.ComponentProps<"input"> & { name: string },
) {
	return (
		<Input
			{...props}
			defaultValue={useFormValues()[props.name] ?? props.defaultValue}
		/>
	);
}

export function SubmitButton({
	children,
	busy = "Saving…",
	disabled,
	...props
}: React.ComponentProps<typeof Button> & { busy?: React.ReactNode }) {
	const { pending } = useFormStatus();
	return (
		<Button {...props} type="submit" disabled={pending || disabled}>
			{pending ? busy : children}
		</Button>
	);
}
