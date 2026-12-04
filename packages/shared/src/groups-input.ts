// Browser-safe: zod only, shared by the web form and the backend route.
import { z } from "zod";

export const MAX_MEMBERS = 10; // agents besides the Admin

export const newGroup = z.object({
	name: z.string().trim().min(1, "Name the group.").max(60),
	members: z
		.array(z.uuid())
		.min(1, "Pick at least one agent.")
		.max(MAX_MEMBERS, `Up to ${MAX_MEMBERS} agents.`),
});

// A group helper's prompt starts with this line, so the UI and the cap can tell who it is.
export const AS_MEMBER = /^You are the chat agent "([^"]{1,200})"/;
