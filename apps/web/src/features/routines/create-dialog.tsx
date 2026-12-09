"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { getApps } from "@/components/chat/prompt-menu";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api } from "@/lib/api";
import { refreshRoutines } from "./data";
import { type Repeat, RepeatPicker, timezone } from "./timing";

type TriggerType = {
	slug: string;
	name: string;
	description: string;
	fields: {
		name: string;
		title: string;
		type: "string" | "number" | "boolean";
		description: string;
		default?: string | number | boolean;
		required: boolean;
	}[];
};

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
	const [name, setName] = useState("");
	const [instructions, setInstructions] = useState("");
	const [startAt, setStartAt] = useState(tomorrowNine);
	const [repeat, setRepeat] = useState<Repeat>("daily");
	const [busy, setBusy] = useState(false);
	const [when, setWhen] = useState<"time" | "event">("time");
	const [apps, setApps] = useState<{ slug: string; name: string }[]>();
	const [app, setApp] = useState<string | null>(null);
	const [types, setTypes] = useState<TriggerType[]>();
	const [slug, setSlug] = useState<string | null>(null);
	const [config, setConfig] = useState<Record<string, string>>({});
	const type = types?.find((t) => t.slug === slug);

	// Only connected apps can be watched; the list is the one the @ menu already cached.
	useEffect(() => {
		if (when !== "event" || apps) return;
		void getApps()
			.then((p) => setApps(p.connected))
			.catch(() => setApps([]));
	}, [when, apps]);
	useEffect(() => {
		setTypes(undefined);
		setSlug(null);
		if (!app) return;
		void api.api.routines.triggers
			.$get({ query: { app } })
			.then(async (r) => (r.ok ? (await r.json()).triggers : []))
			.catch(() => [])
			.then(setTypes);
	}, [app]);
	useEffect(() => {
		setConfig(
			Object.fromEntries(
				(type?.fields ?? []).map((f) => [f.name, String(f.default ?? "")]),
			),
		);
	}, [type]);

	async function create(e: React.FormEvent) {
		e.preventDefault();
		setBusy(true);
		const trigger = type && {
			slug: type.slug,
			config: Object.fromEntries(
				type.fields
					.filter((f) => config[f.name] !== "")
					.map((f) => [
						f.name,
						f.type === "number"
							? Number(config[f.name])
							: f.type === "boolean"
								? config[f.name] === "true"
								: config[f.name],
					]),
			),
		};
		const res = await api.api.routines
			.$post({
				json:
					when === "event" && trigger
						? { name, instructions, timezone: timezone(), trigger }
						: { name, instructions, startAt, repeat, timezone: timezone() },
			})
			.catch(() => undefined);
		setBusy(false);
		if (!res?.ok) {
			const body = (await res?.json().catch(() => ({}))) as
				| { error?: string }
				| undefined;
			return toast.error(body?.error ?? "Could not create the routine.");
		}
		const { id } = (await res.json()) as { id: string };
		refreshRoutines();
		onOpenChange(false);
		setName("");
		setInstructions("");
		router.push(`/dashboard/routines/${id}`);
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-lg">
				<form onSubmit={create} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>New routine</DialogTitle>
						<DialogDescription>
							The assistant runs this on its own, at a time or when something
							happens in a connected app. Each run gets its own chat.
						</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="routine-name">Name</FieldLabel>
							<Input
								id="routine-name"
								required
								maxLength={60}
								value={name}
								onChange={(e) => setName(e.target.value)}
								placeholder="Morning brief"
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="routine-instructions">
								Instructions
							</FieldLabel>
							<Textarea
								id="routine-instructions"
								required
								maxLength={4000}
								rows={4}
								value={instructions}
								onChange={(e) => setInstructions(e.target.value)}
								placeholder="Read my unread email and today's calendar, and send me a short brief on Slack."
							/>
						</Field>
						<Field>
							<FieldLabel>Runs</FieldLabel>
							<ToggleGroup
								variant="outline"
								size="sm"
								value={[when]}
								onValueChange={(v: string[]) =>
									v[0] && setWhen(v[0] as "time" | "event")
								}
							>
								<ToggleGroupItem value="time">At a time</ToggleGroupItem>
								<ToggleGroupItem value="event">
									When something happens
								</ToggleGroupItem>
							</ToggleGroup>
						</Field>
						{when === "event" ? (
							<>
								<Field>
									<FieldLabel>App</FieldLabel>
									<Select
										value={app}
										onValueChange={(v) => setApp(v as string)}
										items={(apps ?? []).map((a) => ({
											value: a.slug,
											label: a.name,
										}))}
									>
										<SelectTrigger className="w-full" aria-label="App">
											<SelectValue
												placeholder={
													apps?.length === 0
														? "No connected apps"
														: "Pick a connected app"
												}
											/>
										</SelectTrigger>
										<SelectContent>
											{apps?.map((a) => (
												<SelectItem key={a.slug} value={a.slug}>
													{a.name}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
									<FieldDescription>
										Connect more in Settings &gt; Connected apps.
									</FieldDescription>
								</Field>
								{app && (
									<Field>
										<FieldLabel>Event</FieldLabel>
										<Select
											value={slug}
											onValueChange={(v) => setSlug(v as string)}
											items={(types ?? []).map((t) => ({
												value: t.slug,
												label: t.name,
											}))}
										>
											<SelectTrigger className="w-full" aria-label="Event">
												<SelectValue
													placeholder={
														types === undefined
															? "Loading events…"
															: types.length
																? "Pick an event"
																: "This app has no events"
													}
												/>
											</SelectTrigger>
											<SelectContent>
												{types?.map((t) => (
													<SelectItem key={t.slug} value={t.slug}>
														{t.name}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
										{type && (
											<FieldDescription>{type.description}</FieldDescription>
										)}
									</Field>
								)}
								{type?.fields.map((f) => (
									<Field key={f.name}>
										<FieldLabel htmlFor={`trigger-${f.name}`}>
											{f.title}
											{!f.required && (
												<span className="font-normal text-muted-foreground">
													{" "}
													(optional)
												</span>
											)}
										</FieldLabel>
										<Input
											id={`trigger-${f.name}`}
											type={f.type === "number" ? "number" : "text"}
											required={f.required}
											maxLength={500}
											value={config[f.name] ?? ""}
											onChange={(e) =>
												setConfig((c) => ({ ...c, [f.name]: e.target.value }))
											}
										/>
										{f.description && (
											<FieldDescription>{f.description}</FieldDescription>
										)}
									</Field>
								))}
							</>
						) : (
							<>
								<Field>
									<FieldLabel htmlFor="routine-start">First run</FieldLabel>
									<Input
										id="routine-start"
										type="datetime-local"
										required
										value={startAt}
										onChange={(e) => setStartAt(e.target.value)}
									/>
									<FieldDescription>
										Your time zone: {timezone()}
									</FieldDescription>
								</Field>
								<Field>
									<FieldLabel>Repeat</FieldLabel>
									<RepeatPicker value={repeat} onChange={setRepeat} />
								</Field>
							</>
						)}
					</FieldGroup>
					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							onClick={() => onOpenChange(false)}
						>
							Cancel
						</Button>
						<Button
							type="submit"
							disabled={
								busy ||
								!name.trim() ||
								!instructions.trim() ||
								(when === "event" && !type)
							}
						>
							{busy ? "Creating…" : "Create"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
