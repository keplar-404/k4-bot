"use client";

import { cn } from "cn";
import { Loader2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
	Form,
	FormField,
	type FormValues,
	SubmitButton,
} from "@/components/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldSeparator,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";

export function LoginForm({
	className,
	...props
}: React.ComponentProps<"div">) {
	const router = useRouter();
	const [signUp, setSignUp] = useState(false);
	const [error, setError] = useState("");
	const [googling, setGoogling] = useState(false);

	// On failure name and email stay; the password field is cleared.
	async function login({ name, email, password }: FormValues) {
		setError("");
		const { error } = signUp
			? await authClient.signUp.email({ name, email, password })
			: await authClient.signIn.email({ email, password });
		if (error) {
			setError(
				error.status === 429
					? "Too many attempts. Please wait a minute and try again."
					: (error.message ?? "Something went wrong"),
			);
			return false;
		}
		router.push("/dashboard/chat");
	}

	return (
		<div className={cn("flex flex-col gap-6", className)} {...props}>
			<Card className="overflow-hidden p-0">
				<CardContent className="grid p-0 md:grid-cols-2">
					<Form action={login} className="p-6 md:p-8">
						<FieldGroup>
							<div className="flex flex-col items-center gap-2 text-center">
								<h1 className="text-2xl font-bold">Welcome back</h1>
								<p className="text-balance text-muted-foreground">
									{signUp ? "Create an account" : "Sign in to continue"}
								</p>
							</div>
							{signUp && <FormField name="name" label="Name" required />}
							<FormField name="email" label="Email" type="email" required />
							<Field>
								<FieldLabel htmlFor="password">Password</FieldLabel>
								<Input
									id="password"
									name="password"
									type="password"
									minLength={8}
									required
								/>
							</Field>
							{error && (
								<p role="alert" className="text-sm text-destructive">
									{error}
								</p>
							)}
							<Field>
								<SubmitButton busy={<Loader2Icon className="animate-spin" />}>
									{signUp ? "Sign up" : "Login"}
								</SubmitButton>
							</Field>
							<FieldSeparator className="*:data-[slot=field-separator-content]:bg-card">
								Or continue with
							</FieldSeparator>
							<Field>
								<Button
									variant="outline"
									type="button"
									disabled={googling}
									onClick={async () => {
										setGoogling(true);
										// stays loading through the redirect; reset only if it fails
										const { error } = await authClient.signIn.social({
											provider: "google",
											callbackURL: `${window.location.origin}/dashboard/chat`,
										});
										if (error) {
											setGoogling(false);
											setError(error.message ?? "Google sign-in failed");
										}
									}}
								>
									{googling ? (
										<Loader2Icon className="animate-spin" />
									) : (
										<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
											<title>Google</title>
											<path
												d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"
												fill="currentColor"
											/>
										</svg>
									)}
									Continue with Google
								</Button>
							</Field>
							<FieldDescription className="text-center">
								{signUp ? "Have an account?" : "No account?"}{" "}
								<button
									type="button"
									className="underline"
									onClick={() => setSignUp(!signUp)}
								>
									{signUp ? "Login" : "Sign up"}
								</button>
							</FieldDescription>
						</FieldGroup>
					</Form>
					<div className="relative hidden bg-muted md:block" />
				</CardContent>
			</Card>
			<FieldDescription className="px-6 text-center">
				By continuing, you agree to our Terms of Service and Privacy Policy.
			</FieldDescription>
		</div>
	);
}
