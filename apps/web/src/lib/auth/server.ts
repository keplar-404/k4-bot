import { createNeonAuth } from "@neon/auth/next/server";

// /api/auth is proxied, so the session cookie lives on this origin.
export const auth = createNeonAuth({
	baseUrl: process.env.NEON_AUTH_BASE_URL as string,
	cookies: { secret: process.env.NEON_AUTH_COOKIE_SECRET as string },
});
