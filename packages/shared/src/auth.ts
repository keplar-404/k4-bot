import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from "jose";

export interface AppUser {
	readonly id: string;
	readonly email: string;
}

let remote: JWTVerifyGetKey | undefined;
const neonKeys = () => {
	const url = process.env.NEON_AUTH_JWKS_URL;
	if (!url) throw new Error("NEON_AUTH_JWKS_URL is not defined");
	remote ??= createRemoteJWKSet(new URL(url));
	return remote;
};

export async function userFromBearer(
	header: string | null | undefined,
	options: { key?: JWTVerifyGetKey; issuer?: string } = {},
): Promise<AppUser | null> {
	const token = header?.match(/^Bearer (.+)$/i)?.[1];
	if (!token) return null;
	try {
		const key = options.key ?? neonKeys();
		const issuer =
			options.issuer ?? new URL(process.env.NEON_AUTH_JWKS_URL ?? "").origin;
		const { payload } = await jwtVerify(token, key, {
			algorithms: ["EdDSA"],
			issuer,
			audience: issuer,
			// Without exp or sub a token would never expire.
			requiredClaims: ["exp", "sub"],
		});
		if (typeof payload.sub !== "string") return null;
		return { id: payload.sub, email: String(payload.email ?? "") };
	} catch {
		return null;
	}
}
