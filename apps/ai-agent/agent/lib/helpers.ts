import { defineState } from "eve/context";

export const MAX_HELPERS = 5;

// Kept in state: the approval policy has no session view. hooks/helpers.ts frees slots.
const working = defineState<string[]>("k4.helpers.working", () => []);

export function helperSlot(callId: string): string | undefined {
	const now = working.get();
	// The policy can recheck a call: one already counted passes again.
	if (now.includes(callId)) return undefined;
	if (now.length >= MAX_HELPERS)
		return `${MAX_HELPERS} helpers are already working, the most at once. Wait for one with eve__task_wait (or cancel one), then start this one.`;
	working.update((ids) => [...ids, callId]);
	return undefined;
}

export function helperDone(callId: string) {
	working.update((ids) => ids.filter((id) => id !== callId));
}
