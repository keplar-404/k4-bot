"use client";
// Module: run a routine when a connected app's event happens (Composio trigger). Hooked into create-dialog.tsx.
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { getApps } from "@/components/chat/prompt-menu";
import { FormField, type FormValues } from "@/components/form";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { api } from "@/lib/api";

type Prop = {
	type?: string;
	title?: string;
	description?: string;
	enum?: string[];
	default?: unknown;
};
type Event = {
	slug: string;
	name: string;
	config: { properties?: Record<string, Prop>; required?: string[] };
};
const box = "h-8 w-full rounded-lg border bg-transparent px-2 text-sm";

function Select({
	label,
	options,
	description,
	...props
}: React.ComponentProps<"select"> & {
	label: string;
	options: [string, string][];
	description?: string;
}) {
	const id = useId();
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<select {...props} id={id} className={box}>
				{options.map(([v, l]) => (
					<option key={v} value={v} disabled={!v}>
						{l}
					</option>
				))}
			</select>
			{description && <FieldDescription>{description}</FieldDescription>}
		</Field>
	);
}

export function EventFields() {
	const [apps, setApps] = useState<{ slug: string; name: string }[]>([]);
	const [app, setApp] = useState("");
	const [events, setEvents] = useState<Event[]>();
	const [slug, setSlug] = useState("");
	useEffect(() => {
		getApps().then(
			(p) => setApps(p.connected),
			() => {},
		);
	}, []);
	useEffect(() => {
		if (!app) return;
		setEvents(undefined);
		setSlug("");
		api.api["routine-triggers"].types
			.$get({ query: { app } })
			.then(async (r) => {
				if (!r.ok) throw new Error();
				setEvents((await r.json()).types as Event[]);
			})
			.catch(() => toast.error("Could not load this app's events."));
	}, [app]);
	const event = events?.find((e) => e.slug === slug);
	return (
		<>
			<Select
				label="App"
				required
				value={app}
				onChange={(e) => setApp(e.target.value)}
				options={[
					["", apps.length ? "Pick a connected app" : "Connect an app first"],
					...apps.map((a): [string, string] => [a.slug, a.name]),
				]}
			/>
			{events && (
				<Select
					label="Event"
					name="slug"
					required
					value={slug}
					onChange={(e) => setSlug(e.target.value)}
					options={[
						["", events.length ? "Pick an event" : "This app has no events"],
						...events.map((e): [string, string] => [e.slug, e.name]),
					]}
				/>
			)}
			{Object.entries(event?.config.properties ?? {}).map(([k, p]) => {
				const label = p.title ?? k;
				const required = event?.config.required?.includes(k);
				const value = p.default == null ? undefined : String(p.default);
				const list = p.type === "boolean" ? ["true", "false"] : p.enum;
				const n = p.type === "number" || p.type === "integer";
				return list ? (
					<Select
						key={`${slug}.${k}`}
						label={label}
						name={`cfg.${p.type === "boolean" ? "b" : "s"}.${k}`}
						defaultValue={value ?? list[0]}
						description={p.description}
						options={list.map((v) => [v, v])}
					/>
				) : (
					<FormField
						key={`${slug}.${k}`}
						name={`cfg.${n ? "n" : "s"}.${k}`}
						label={label}
						type={n ? "number" : "text"}
						required={required}
						defaultValue={value}
						description={p.description}
					/>
				);
			})}
		</>
	);
}

// The form's text values back to the trigger's typed settings; empty ones are left out.
export const eventConfig = (v: FormValues) =>
	Object.fromEntries(
		Object.entries(v).flatMap(([k, x]) => {
			const m = /^cfg\.([nbs])\.(.+)$/.exec(k);
			if (!m || x === "") return [];
			return [
				[m[2], m[1] === "n" ? Number(x) : m[1] === "b" ? x === "true" : x],
			];
		}),
	);
