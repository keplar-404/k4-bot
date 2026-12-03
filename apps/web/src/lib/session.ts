import { auth } from "@/lib/auth/server";

// Reads request cookies: call it inside <Suspense>.
export async function getSession() {
	const { data } = await auth.getSession();
	return data?.user ? { user: data.user } : null;
}
