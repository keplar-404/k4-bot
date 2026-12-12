"use client";

import { MAX_MEMBERS, newGroup } from "@repo/shared/groups-input";
import { CheckIcon, Trash2Icon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import { BotAvatar } from "@/components/bot-avatar";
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
	FieldError,
	FieldGroup,
	FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Toggle } from "@/components/ui/toggle";
import { api, notifyChatsChanged } from "@/lib/api";
import {
	type CachedListItem,
	dropCachedChat,
	forgetChatCheck,
	getCachedList,
} from "@/lib/chat-cache";
import { type GroupItem, loadGroups, useGroups } from "./data";

const errorOf = async (res: Response | undefined, fallback: string) =>
	((await res?.json().catch(() => ({}))) as { error?: string } | undefined)
		?.error ?? fallback;

// New group, or edit one (`group` given): rename, add or remove agents, delete.
export function CreateGroupDialog({
	open,
	onOpenChange,
	group,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	group?: GroupItem;
}) {
	const router = useRouter();
	const pathname = usePathname();
	const [agents, setAgents] = useState<CachedListItem[]>();
	const [picked, setPicked] = useState<string[]>([]);
	const [confirming, setConfirming] = useState(false);
	const groups = useGroups();
	// A group is a chat too: never a member.
	const choices = agents?.filter((a) => !groups?.some((g) => g.id === a.id));

	// The sidebar's cached chat list: no request.
	useEffect(() => {
		if (!open) return;
		setPicked(group?.members ?? []);
		setConfirming(false);
		void getCachedList().then((l) =>
			setAgents((l ?? []).filter((c) => !c.admin)),
		);
	}, [open, group]);

	const [error, submit, pending] = useActionState(
		async (_: string | undefined, form: FormData) => {
			const parsed = newGroup.safeParse({
				name: form.get("name"),
				members: picked,
			});
			if (!parsed.success) return parsed.error.issues[0]?.message;
			const res = await (group
				? api.api.groups[":id"].$put({
						param: { id: group.id },
						json: parsed.data,
					})
				: api.api.groups.$post({ json: parsed.data })
			).catch(() => undefined);
			if (!res?.ok)
				return errorOf(
					res,
					`Could not ${group ? "save" : "create"} the group.`,
				);
			onOpenChange(false);
			void loadGroups(true);
			if (group) return void notifyChatsChanged();
			const { id } = (await res.json()) as { id: string };
			notifyChatsChanged({ id, title: parsed.data.name });
			router.push(`/dashboard/chat/${id}`);
		},
		undefined,
	);

	async function remove() {
		if (!group) return;
		const res = await api.api.groups[":id"]
			.$delete({ param: { id: group.id } })
			.catch(() => undefined);
		if (!res?.ok)
			return void toast.error(
				await errorOf(res, "Could not delete the group."),
			);
		onOpenChange(false);
		void dropCachedChat(group.id);
		forgetChatCheck(group.id);
		void loadGroups(true);
		notifyChatsChanged();
		if (pathname === `/dashboard/chat/${group.id}`)
			router.push("/dashboard/chat");
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<form action={submit} className="contents">
					<DialogHeader>
						<DialogTitle>{group ? "Edit group" : "New group"}</DialogTitle>
						<DialogDescription>
							Your Admin agent is always in. Pick up to {MAX_MEMBERS} other
							agents.
						</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="group-name">Name</FieldLabel>
							<Input
								id="group-name"
								name="name"
								maxLength={60}
								defaultValue={group?.name}
								placeholder="Launch team"
								required
							/>
						</Field>
						<Field>
							<FieldLabel>Agents</FieldLabel>
							{choices?.length === 0 ? (
								<FieldDescription>
									No agents yet. Make one with New chat first.
								</FieldDescription>
							) : (
								<div className="flex flex-wrap gap-2">
									{choices?.map((a) => (
										<Toggle
											key={a.id}
											variant="outline"
											size="sm"
											pressed={picked.includes(a.id)}
											className="aria-pressed:border-primary aria-pressed:bg-primary/15 aria-pressed:text-foreground"
											onPressedChange={(on) =>
												setPicked((p) =>
													on
														? [...p, a.id].slice(0, MAX_MEMBERS)
														: p.filter((x) => x !== a.id),
												)
											}
										>
											<BotAvatar chatId={a.id} avatar={a.avatar} size={18} />
											<span className="max-w-40 truncate">{a.title}</span>
											{picked.includes(a.id) && (
												<CheckIcon className="text-primary" />
											)}
										</Toggle>
									))}
								</div>
							)}
						</Field>
						{error && <FieldError>{error}</FieldError>}
					</FieldGroup>
					<DialogFooter>
						{group &&
							(confirming ? (
								<Button
									type="button"
									variant="destructive"
									className="mr-auto"
									onClick={() => void remove()}
								>
									<Trash2Icon data-icon="inline-start" />
									Delete group and its history
								</Button>
							) : (
								<Button
									type="button"
									variant="outline"
									className="mr-auto"
									onClick={() => setConfirming(true)}
								>
									<Trash2Icon data-icon="inline-start" />
									Delete
								</Button>
							))}
						<Button type="submit" disabled={pending || !picked.length}>
							{pending
								? group
									? "Saving…"
									: "Creating…"
								: group
									? "Save"
									: "Create group"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
