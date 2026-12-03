type Session = {
	auth: { current?: { attributes: Record<string, unknown> } | null };
};

const MODES = ["ask", "plan", "full"] as const;

// Unknown counts as Ask, never Full.
export const modeOf = (session: Session) =>
	MODES.find((m) => m === session.auth.current?.attributes.mode) ?? "ask";

export const notInPlan =
	<T>(tool: T) =>
	(ctx: { session: Session }) =>
		modeOf(ctx.session) === "plan" ? null : tool;
