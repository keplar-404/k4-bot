"use client";
// Module: run a routine when a connected app's event happens (Composio trigger). Hooked into create-dialog.tsx.
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { getApps } from "@/components/chat/prompt-menu";
import { FormField, type FormValues } from "@/components/form";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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
const pressed = "aria-pressed:border-primary aria-pressed:bg-primary/15";

// One pick from a list; the hidden input carries it into the form (required blocks submit when empty).
function Choice({
	label,
	name,
	value,
	onChange,
	options,
	description,
	required,
	vertical,
}: {
	label: string;
	name?: string;
	value: string;
	onChange: (v: string) => void;
	options: { value: string; label: string; icon?: React.ReactNode }[];
	description?: string;
	required?: boolean;
	vertical?: boolean;
}) {
	const id = useId();
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<ToggleGroup
				variant="outline"
				size="sm"
				orientation={vertical ? "vertical" : "horizontal"}
				className={
					vertical
						? "max-h-60 w-full overflow-y-auto"
						: "grid w-full grid-cols-2 sm:grid-cols-3"
				}
				value={value ? [value] : []}
				onValueChange={(v: string[]) => v[0] && onChange(v[0])}
			>
				{options.map((o) => (
					<ToggleGroupItem
						key={o.value}
						value={o.value}
						className={`justify-start truncate font-normal ${pressed}`}
					>
						{o.icon}
						<span className="truncate">{o.label}</span>
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			<input
				id={id}
				name={name}
				value={value}
				required={required}
				onChange={() => {}}
				tabIndex={-1}
				aria-hidden
				className="sr-only"
			/>
			{description && (
				<FieldDescription className="line-clamp-2" title={description}>
					{description}
				</FieldDescription>
			)}
		</Field>
	);
}

// A setting with fixed values (an enum or a yes/no).
function Pick({
	initial,
	...props
}: Omit<React.ComponentProps<typeof Choice>, "value" | "onChange"> & {
	initial: string;
}) {
	const [value, setValue] = useState(initial);
	return <Choice {...props} value={value} onChange={setValue} />;
}

const logo = (src?: string) =>
	src ? (
		// biome-ignore lint/performance/noImgElement: tiny remote app logo
		<img src={src} alt="" loading="lazy" className="size-4 rounded-sm" />
	) : undefined;

export function EventFields() {
	const [apps, setApps] = useState<
		{ slug: string; name: string; logo?: string }[]
	>([]);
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
	const settings = Object.entries(event?.config.properties ?? {});
	return (
		<>
			{apps.length ? (
				<Choice
					label="App"
					required
					value={app}
					onChange={setApp}
					options={apps.map((a) => ({
						value: a.slug,
						label: a.name,
						icon: logo(a.logo),
					}))}
				/>
			) : (
				<Field>
					<FieldLabel>App</FieldLabel>
					<FieldDescription>Connect an app first.</FieldDescription>
				</Field>
			)}
			{events &&
				(events.length ? (
					<Choice
						label="Event"
						name="slug"
						required
						vertical
						value={slug}
						onChange={setSlug}
						options={events.map((e) => ({
							value: e.slug,
							label: e.name.replace(/\s*trigger$/i, ""),
						}))}
					/>
				) : (
					<Field>
						<FieldLabel>Event</FieldLabel>
						<FieldDescription>This app has no events.</FieldDescription>
					</Field>
				))}
			{settings.length > 0 && (
				<div className="flex flex-col gap-4 rounded-lg border bg-muted/30 p-4">
					<p className="font-medium">Event settings</p>
					{settings.map(([k, p]) => {
						const label = p.title ?? k;
						const required = event?.config.required?.includes(k);
						const value = p.default == null ? undefined : String(p.default);
						const list = p.type === "boolean" ? ["true", "false"] : p.enum;
						const n = p.type === "number" || p.type === "integer";
						return list ? (
							<Pick
								key={`${slug}.${k}`}
								label={label}
								name={`cfg.${p.type === "boolean" ? "b" : "s"}.${k}`}
								initial={value ?? list[0]}
								description={p.description}
								options={list.map((v) => ({ value: v, label: v }))}
							/>
						) : (
							<FormField
								key={`${slug}.${k}`}
								name={`cfg.${n ? "n" : "s"}.${k}`}
								label={label}
								type={n ? "number" : "text"}
								required={required}
								defaultValue={value}
								description={
									p.description && (
										<span className="line-clamp-2" title={p.description}>
											{p.description}
										</span>
									)
								}
							/>
						);
					})}
				</div>
			)}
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
