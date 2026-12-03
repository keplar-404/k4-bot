import { sql } from "drizzle-orm";
import { agentName, computerOn } from "./computer";
import type { Db } from "./db";
import { userComputer } from "./schema";

type Desktop = import("@e2b/desktop").Sandbox;

const GRACE_MIN = 30;
const NAME = /^a[0-9a-f]{10}$/;

// Takes k4-agent.sh's lock, so no desktop starts mid-removal.
const REMOVE = `set -u
grace=$1; shift
state=/var/lib/k4
mkdir -p "$state"; exec 9>"$state/.lock"; flock 9
if [ $# -gt 0 ]; then names="$*"; else
  names=$(getent passwd | cut -d: -f1 | grep -xE 'a[0-9a-f]{10}' | grep -vxF -f /tmp/k4-keep || true)
fi
for u in $names; do
  [[ "$u" =~ ^a[0-9a-f]{10}$ ]] || continue
  id -u "$u" >/dev/null 2>&1 || { rm -f "$state/$u"; continue; }
  pgrep -u "$u" -f '^bash /tmp/k4-' >/dev/null && { echo "busy $u"; continue; }
  if [ "$grace" -gt 0 ]; then
    recent=$(find "$state/$u" "/home/$u" -maxdepth 0 -mmin -"$grace" 2>/dev/null)
    [ -n "$recent" ] && { echo "recent $u"; continue; }
  fi
  n=$(cat "$state/$u" 2>/dev/null || true)
  pkill -u "$u"; sleep 0.5; pkill -9 -u "$u"; sleep 0.2
  [ -n "$n" ] && rm -f "/tmp/.X11-unix/X$n" "/tmp/.X$n-lock"
  rm -f "$state/$u"
  userdel -r "$u" >/dev/null 2>&1 || userdel -rf "$u" >/dev/null 2>&1
  echo "removed $u"
done
`;

async function run(
	sbx: Desktop,
	grace: number,
	names: string[],
	keep?: string[],
) {
	if (keep)
		await sbx.files.write("/tmp/k4-keep", `${keep.join("\n")}\n`, {
			user: "root",
		});
	await sbx.files.write("/tmp/k4-remove.sh", REMOVE, { user: "root" });
	const r = await sbx.commands.run(
		`bash /tmp/k4-remove.sh ${grace} ${names.filter((n) => NAME.test(n)).join(" ")}`,
		{ user: "root", timeoutMs: 60_000 },
	);
	return r.stdout.trim();
}

// neon-serverless returns { rows }, neon-http the rows themselves.
const idsOf = (r: unknown): string[] =>
	((r as { rows?: { id: string }[] }).rows ?? (r as { id: string }[])).map(
		(x) => x.id,
	);

export async function sessionTree(db: Db, userId: string, sessionId: string) {
	const rows = await db.execute<{ id: string }>(sql`
		with recursive tree(id) as (
			select ${sessionId}::text
			union
			select e.data->>'sessionId' from agent_event e join tree t on e.session_id = t.id
			where e.user_id = ${userId} and e.type = 'child.opened' and e.data->>'sessionId' is not null
		)
		select id from tree`);
	return idsOf(rows);
}

// Never wakes a paused computer; the sweep catches up on next start.
export async function removeChatUsers(
	db: Db,
	userId: string,
	sessionIds: string[],
) {
	if (sessionIds.length === 0 || !(await computerOn(db, userId))) return "";
	const [row] = await db
		.select({ sandboxId: userComputer.sandboxId })
		.from(userComputer)
		.where(sql`${userComputer.userId} = ${userId}`);
	if (!row) return "";
	const { Sandbox } = await import("@e2b/desktop");
	const sbx = await Sandbox.connect(row.sandboxId);
	return run(sbx, 0, sessionIds.map(agentName));
}

export async function sweepAgentUsers(db: Db, userId: string, sbx: Desktop) {
	const rows = await db.execute<{ id: string }>(sql`
		with recursive tree(id) as (
			select eve_session_id from chat where user_id = ${userId} and eve_session_id is not null
			union
			select e.data->>'sessionId' from agent_event e join tree t on e.session_id = t.id
			where e.user_id = ${userId} and e.type = 'child.opened' and e.data->>'sessionId' is not null
		)
		select id from tree`);
	return run(sbx, GRACE_MIN, [], idsOf(rows).map(agentName));
}

const swept = new Map<string, number>();
export function maybeSweep(db: Db, userId: string, sbx: Desktop) {
	const now = Date.now();
	if (now - (swept.get(userId) ?? 0) < 60 * 60_000) return;
	swept.set(userId, now);
	void sweepAgentUsers(db, userId, sbx).catch((error) =>
		console.error("agent user sweep failed", error),
	);
}
