"use client";

import { REPLAY_TYPE, replayDocument } from "@repo/shared/replay";
import { ChartNoAxesCombinedIcon, DownloadIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";
import { openFile } from "@/lib/chat-ui";
import { idb, owner } from "@/lib/idb";

export type Replay = { key: string; name: string; title?: string };

// A replay never changes (each one gets a new key), so it's fetched from R2 once.
// ponytail: copies of deleted chats stay in IndexedDB; prune if storage matters.
const DB = "k4-replays";
const memory = new Map<string, Promise<string | null>>();
const signed = (key: string) =>
	api.api.files
		.$get({ query: { key } })
		.then(async (r) => (r.ok ? (await r.json()).url : null))
		.catch(() => null);

export function loadReplay(key: string) {
	let hit = memory.get(key);
	if (!hit) {
		hit = (async () => {
			const id = `${await owner()}|${key}`;
			const kept = await idb<string | undefined>(DB, "readonly", (s) =>
				s.get(id),
			).catch(() => undefined);
			if (kept) return kept;
			const url = await signed(key);
			const res = url ? await fetch(url).catch(() => null) : null;
			if (!res?.ok) return null;
			const html = await res.text();
			void idb(DB, "readwrite", (s) => s.put(html, id)).catch(() => {});
			return html;
		})();
		memory.set(key, hit);
		// A failure isn't cached: the next open retries.
		void hit.then((h) => h === null && memory.delete(key));
	}
	return hit;
}

// Scripts only where a stuck page runs in its own process (tested: Chrome, Edge desktop).
// Elsewhere (Safari, Firefox, phones) the page shows without scripts, so it can't freeze the chat.
function scriptsAllowed() {
	const ua = (
		navigator as Navigator & {
			userAgentData?: { mobile: boolean; brands: { brand: string }[] };
		}
	).userAgentData;
	return !!ua && !ua.mobile && ua.brands.some((b) => b.brand === "Chromium");
}

const STALL_MS = 8000;

function ReplayFrame({ html }: { html: string }) {
	const [scripts] = useState(scriptsAllowed);
	const ref = useRef<HTMLIFrameElement>(null);
	const [stuck, setStuck] = useState(false);
	const [run, setRun] = useState(0);

	// biome-ignore lint/correctness/useExhaustiveDependencies: `run` restarts the watchdog on reload
	useEffect(() => {
		if (!scripts) return;
		// From mount, not the first beat: a page that never starts is stuck too.
		let last = performance.now();
		const onMessage = (e: MessageEvent) => {
			if (e.source !== ref.current?.contentWindow) return;
			if (e.data?.k4replay !== "alive") return;
			last = performance.now();
		};
		window.addEventListener("message", onMessage);
		const timer = setInterval(() => {
			if (performance.now() - last > STALL_MS) setStuck(true);
		}, 1000);
		return () => {
			window.removeEventListener("message", onMessage);
			clearInterval(timer);
		};
	}, [scripts, run]);

	if (stuck)
		return (
			<div className="flex flex-col items-center gap-2 rounded-lg border p-6 text-sm text-muted-foreground">
				This replay stopped responding.
				<Button
					size="sm"
					variant="outline"
					onClick={() => {
						setStuck(false);
						setRun((n) => n + 1);
					}}
				>
					Reload
				</Button>
			</div>
		);
	return (
		<iframe
			key={run}
			ref={ref}
			title="Visual replay"
			// No allow-same-origin: the page can't reach K4's cookies, storage or DOM.
			sandbox={scripts ? "allow-scripts" : ""}
			srcDoc={replayDocument(html, scripts)}
			referrerPolicy="no-referrer"
			className="h-full w-full rounded-lg border bg-white"
		/>
	);
}

// A card in the chat; Open shows the replay in the right panel.
export function ReplayCard({ replay }: { replay: Replay }) {
	const title = replay.title ? `Replay: ${replay.title}` : "Visual replay";
	const download = async () => {
		const url = await signed(replay.key);
		if (url) window.location.assign(url);
	};
	return (
		<Card size="sm" className="min-w-0 px-3 py-2.5">
			<div className="flex items-center gap-3">
				<ChartNoAxesCombinedIcon className="size-5 shrink-0 text-primary" />
				<span className="min-w-0 flex-1 truncate font-medium" title={title}>
					{title}
				</span>
				<Button
					size="sm"
					variant="outline"
					onClick={() =>
						openFile({ key: replay.key, name: replay.name, type: REPLAY_TYPE })
					}
				>
					Open
				</Button>
				<Button
					size="icon-sm"
					variant="ghost"
					aria-label="Download replay"
					onClick={download}
				>
					<DownloadIcon />
				</Button>
			</div>
		</Card>
	);
}

// The right panel's viewer for any .html file.
export function ReplayFile({ fileKey }: { fileKey: string }) {
	const [html, setHtml] = useState<string | null>();
	useEffect(() => {
		void loadReplay(fileKey).then(setHtml);
	}, [fileKey]);
	if (html === undefined)
		return <p className="p-4 text-muted-foreground">Loading…</p>;
	if (html === null)
		return <p className="p-4 text-destructive">Could not open the file.</p>;
	return (
		<div className="h-full w-full p-2">
			<ReplayFrame html={html} />
		</div>
	);
}
