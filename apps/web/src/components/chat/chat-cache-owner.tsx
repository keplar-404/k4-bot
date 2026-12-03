"use client";

import { useEffect } from "react";
import { claimChatCache } from "@/lib/chat-cache";

export function ChatCacheOwner({ userId }: { userId: string }) {
	useEffect(() => {
		void claimChatCache(userId);
	}, [userId]);
	return null;
}
