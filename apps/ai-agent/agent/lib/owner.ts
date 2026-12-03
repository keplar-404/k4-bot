import { ForbiddenError } from "eve/channels/auth";

// The only lock on a conversation; refuse if the lookup fails.
export async function assertSessionOwner(
	lookup: () => Promise<string | null>,
	userId: string,
) {
	let owner: string | null;
	try {
		owner = await lookup();
	} catch {
		throw new ForbiddenError({
			message: "Cannot verify who owns this conversation.",
		});
	}
	if (owner !== null && owner !== userId) {
		throw new ForbiddenError({
			message: "This conversation belongs to another user.",
		});
	}
}
