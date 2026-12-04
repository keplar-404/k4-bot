import { defineState } from "eve/context";

// Helpers at once: 1 in a normal chat, 10 for the Admin (its own chat and groups).
export const MAX_HELPERS = 1;
export const MAX_ADMIN_HELPERS = 10;

// Kept in state: the approval policy has no session view. hooks/helpers.ts frees slots.
const working = defineState<string[]>("k4.helpers.working", () => []);

// Pure, so it can be tested: a denial, or the working list with this call added.
export function takeSlot(
	now: string[],
	callId: string,
	max: number,
): { denied: string } | { working: string[] } {
	// The policy can recheck a call: one already counted passes again.
	if (now.includes(callId)) return { working: now };
	if (now.length >= max)
		return {
			denied: `${max} helper${max === 1 ? " is" : "s are"} already working, the most at once. Wait for one with eve__task_wait (or cancel one), then start this one.`,
		};
	return { working: [...now, callId] };
}

export function helperSlot(
	callId: string,
	max = MAX_HELPERS,
): string | undefined {
	const r = takeSlot(working.get(), callId, max);
	if ("denied" in r) return r.denied;
	working.update(() => r.working);
	return undefined;
}

export function helperDone(callId: string) {
	working.update((ids) => ids.filter((id) => id !== callId));
}
