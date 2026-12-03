"use client";

import { createAuthClient } from "@neon/auth/next";

export const authClient = createAuthClient();

// Token is reused until a minute before expiry; concurrent callers share one refresh.
let cached: { token: string; exp: number } | undefined;
let refreshing: Promise<string | undefined> | undefined;

const expiresAt = (token: string) => {
	try {
		const payload = JSON.parse(
			atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
		) as { exp?: number };
		return typeof payload.exp === "number" ? payload.exp * 1000 : 0;
	} catch {
		return 0;
	}
};

export function forgetToken() {
	cached = undefined;
}

export async function getToken() {
	if (cached && cached.exp - 60_000 > Date.now()) return cached.token;
	refreshing ??= (async () => {
		try {
			const { data } = await authClient.token();
			if (data?.token) {
				cached = { token: data.token, exp: expiresAt(data.token) };
				return data.token;
			}
		} catch {}
		cached = undefined;
		// Cookie present but Neon Auth refused it: sign in again.
		if (window.location.pathname !== "/login") window.location.assign("/login");
		return undefined;
	})().finally(() => {
		refreshing = undefined;
	});
	return refreshing;
}
