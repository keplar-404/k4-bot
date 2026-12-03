import { auth } from "@/lib/auth/server";

// /eve is excluded: the agent checks its own bearer token.
export default auth.middleware({
	loginUrl: "/login",
	publicRoutes: ["/", "/login", "/eve"],
});

export const config = {
	matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
