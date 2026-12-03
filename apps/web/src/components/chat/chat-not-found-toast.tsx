"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";

export function ChatNotFoundToast() {
	const missing = useSearchParams().get("notfound") === "1";
	const router = useRouter();
	useEffect(() => {
		if (!missing) return;
		toast.error("Chat not found");
		router.replace("/dashboard/chat");
	}, [missing, router]);
	return null;
}
