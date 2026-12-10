import {
	needsUser,
	runById,
	runOfSession,
	slugsIn,
} from "@repo/shared/routines";
import { appUserId, db } from "./db";

type Session = {
	id: string;
	auth: {
		current?: {
			authenticator: string;
			principalId: string;
			attributes: Record<string, unknown>;
		} | null;
	};
};
type Run = Awaited<ReturnType<typeof runOfSession>> | null;

const TTL = 60_000;
const MAX = 2_000;
const seen = new Map<string, { at: number; run: Run }>();

export async function routineRunOf(session: Session): Promise<Run> {
	const hit = seen.get(session.id);
	if (hit && Date.now() - hit.at < TTL) return hit.run;
	const userId = appUserId(session.auth.current);
	if (!userId) return null;
	const runId = session.auth.current?.attributes.routineRun;
	const run =
		(typeof runId === "string" ? await runById(db(), runId, userId) : null) ??
		(await runOfSession(db(), session.id));
	// Only the user's own run, never someone else's routine.
	// eve's ctx.memo only keeps JSON values.
	const own: Run =
		run && run.run.userId === userId ? JSON.parse(JSON.stringify(run)) : null;
	if (seen.size >= MAX) seen.delete(seen.keys().next().value ?? "");
	seen.set(session.id, { at: Date.now(), run: own });
	return own;
}

export const forgetRoutineRun = (sessionId: string) => seen.delete(sessionId);

const EVENT_OFF = new Set(
	"browser app agent create_agent edit_agent delete_agent routine connect_app delete_file share_file".split(
		" ",
	),
);

export async function routineGate(ctx: {
	session: Session;
	toolName: string;
	toolInput?: unknown;
}) {
	// An event run reads outsiders' text with nobody watching.
	if (
		(EVENT_OFF.has(ctx.toolName) || ctx.toolName.startsWith("computer_")) &&
		(await routineRunOf(ctx.session))?.run.trigger === "event"
	)
		return {
			type: "denied" as const,
			reason: `${ctx.toolName} is off in runs started by an app event.`,
		};
	const gated =
		ctx.toolName.endsWith("COMPOSIO_MULTI_EXECUTE_TOOL") ||
		ctx.toolName === "use_connector";
	if (!gated) return undefined;
	const blocked = slugsIn(ctx.toolInput).filter(needsUser);
	if (!blocked.length || !(await routineRunOf(ctx.session))) return undefined;
	return {
		type: "denied" as const,
		reason: `This is an unattended routine run: ${blocked.join(", ")} needs the user. Call request_approval with this exact tool and arguments instead.`,
	};
}
