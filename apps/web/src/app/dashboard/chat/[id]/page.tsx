import { SavedChat } from "@/components/chat/saved-chat";

// No streamed <Suspense>: it can stay unhydrated (Next.js #94750).
export default async function ChatPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	return <SavedChat key={id} id={id} />;
}
