"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
	// shortcut: workaround for pacocoursey/next-themes#385, drop when next-themes fixes it.
	const scriptProps =
		typeof window === "undefined"
			? undefined
			: ({ type: "application/json" } as const);

	return (
		<NextThemesProvider
			attribute="class"
			defaultTheme="system"
			enableSystem
			disableTransitionOnChange
			scriptProps={scriptProps}
		>
			{children}
		</NextThemesProvider>
	);
}
