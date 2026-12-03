import { runOnComputer } from "@repo/shared/computer";
import { appUserId, db } from "./db";

type Ctx = {
	session: { id: string; auth: { current: Parameters<typeof appUserId>[0] } };
};

// One shared desktop per agent: steps run one at a time.
export const oneAtATime = (command: string) =>
	`flock -w 30 -E 75 /tmp/k4-app-$USER.lock ${command} || { s=$?; [ $s = 75 ] && echo "Another desktop step of yours is still running. Try again in a moment." >&2; exit $s; }`;

export function onComputer(
	ctx: Ctx,
	command: string,
	opts?: Parameters<typeof runOnComputer>[4],
) {
	const userId = appUserId(ctx.session.auth.current);
	if (!userId) throw new Error("Sign in to use your computer.");
	return runOnComputer(db(), userId, ctx.session.id, command, opts);
}
