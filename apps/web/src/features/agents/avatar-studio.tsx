"use client";

// Pick an agent's face. The ref goes into the form as a hidden "avatar" input.
import {
	COLORS,
	defaultRef,
	type Material,
	makeRef,
	parseRef,
	SHAPES,
} from "@repo/shared/avatar";
import { CheckIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AvatarView } from "@/components/bot-avatar";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useAvatar } from "@/lib/avatar";
import { cn } from "@/lib/utils";

const MATERIAL_LABEL: Record<Material, string> = {
	flat: "Flat",
	fluffy: "Fluffy",
	glass: "Glass",
};

export function AvatarStudio({
	seed,
	initial,
	name,
}: {
	seed: string;
	initial?: string | null;
	name: string;
}) {
	const [ref, setRef] = useState(initial ?? defaultRef(seed));
	const [happy, setHappy] = useState(false);
	const look = useAvatar(ref, seed);
	const r = parseRef(ref) ?? parseRef(defaultRef(seed));

	const set = (patch: Partial<NonNullable<typeof r>>) => {
		if (!r) return;
		setRef(makeRef({ ...r, ...patch }));
		// A short happy blink on every change: the bot reacts to being dressed.
		setHappy(true);
	};
	useEffect(() => {
		if (!happy) return;
		const t = setTimeout(() => setHappy(false), 900);
		return () => clearTimeout(t);
	}, [happy]);

	// The wheel: the shape that stops in the middle is the pick (clicks too).
	const wheel = useRef<HTMLFieldSetElement>(null);
	const pick = useRef(set);
	pick.current = set;
	useEffect(() => {
		const el = wheel.current;
		if (!el) return;
		// Only the user's own scrolling picks; our centering (on open, on resize) never does.
		let touched = false;
		const touch = () => {
			touched = true;
		};
		const recenter = () => {
			const on = el.querySelector<HTMLElement>("[aria-pressed=true]");
			if (on && !touched) center(el, on, "instant");
		};
		// Also on resize: the dialog can still be settling its width on open.
		recenter();
		const seen = new ResizeObserver(recenter);
		seen.observe(el);
		const USER = ["wheel", "pointerdown", "touchstart", "keydown"] as const;
		for (const t of USER) el.addEventListener(t, touch, { passive: true });
		// When scrolling stops, the shape nearest the middle is the pick.
		const onEnd = () => {
			if (!touched) return;
			const mid = el.scrollLeft + el.clientWidth / 2;
			let best: HTMLElement | undefined;
			for (const c of el.children as HTMLCollectionOf<HTMLElement>) {
				if (
					!best ||
					Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid) <
						Math.abs(best.offsetLeft + best.offsetWidth / 2 - mid)
				)
					best = c;
			}
			const shape = best?.dataset.shape;
			if (shape && best?.getAttribute("aria-pressed") !== "true")
				pick.current({ kind: "g", id: shape });
		};
		el.addEventListener("scrollend", onEnd);
		// A plain mouse wheel scrolls up/down: turn it sideways for the wheel.
		const onWheel = (e: WheelEvent) => {
			if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
			e.preventDefault();
			el.scrollBy({ left: e.deltaY, behavior: "smooth" });
		};
		el.addEventListener("wheel", onWheel, { passive: false });
		return () => {
			el.removeEventListener("wheel", onWheel);
			seen.disconnect();
			for (const t of USER) el.removeEventListener(t, touch);
			el.removeEventListener("scrollend", onEnd);
		};
	}, []);

	return (
		<div className="flex flex-col items-center gap-4">
			<input type="hidden" name="avatar" value={ref} />
			<div className="flex w-full flex-col items-center gap-1 pt-2">
				{look && (
					<AvatarView
						look={look}
						live
						size={112}
						mood={happy ? "happy" : undefined}
						state="idle"
						label={name || "Your agent"}
					/>
				)}
				<p className="max-w-full truncate font-semibold text-base tracking-tight">
					{name || "Your agent"}
				</p>
				<p className="text-muted-foreground text-xs">
					{look?.definition.name ?? ""}
					{r && r.material !== "flat" ? ` · ${MATERIAL_LABEL[r.material]}` : ""}
				</p>
			</div>

			<fieldset
				ref={wheel}
				aria-label="Shapes"
				className="avatar-wheel relative flex w-full min-w-0 snap-x snap-mandatory items-center gap-1 overflow-x-auto px-[calc(50%-1.75rem)] py-2 [scrollbar-width:none]"
			>
				{SHAPES.map((s) => {
					const on = r?.kind === "g" && r.id === s.id;
					return (
						<button
							key={s.id}
							type="button"
							data-shape={s.id}
							aria-pressed={on}
							title={s.name}
							onClick={(e) => {
								set({ kind: "g", id: s.id });
								if (wheel.current)
									center(wheel.current, e.currentTarget, "smooth");
							}}
							className={cn(
								"grid size-14 shrink-0 snap-center place-items-center rounded-full bg-muted/70 transition-[background-color,box-shadow]",
								on && "bg-accent ring-2 ring-primary",
							)}
						>
							<AvatarView
								look={{
									definition: s,
									color: r?.color ?? "#ff7a1a",
									material: "flat",
								}}
								size={32}
							/>
						</button>
					);
				})}
			</fieldset>

			<div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
				<fieldset aria-label="Colors" className="flex items-center gap-2">
					{COLORS.map((c) => {
						const on = r?.color === c;
						return (
							<button
								key={c}
								type="button"
								aria-pressed={on}
								aria-label={c}
								onClick={() => set({ color: c })}
								className={cn(
									"grid size-6 place-items-center rounded-full shadow-sm ring-offset-2 ring-offset-background transition-transform hover:scale-110",
									on && "ring-2 ring-primary",
								)}
								style={{ background: c }}
							>
								{on && (
									<CheckIcon className="size-3 text-black/70 mix-blend-luminosity" />
								)}
							</button>
						);
					})}
					<label
						className="relative size-6 cursor-pointer overflow-hidden rounded-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)] shadow-sm"
						title="Any color"
					>
						<input
							type="color"
							value={r?.color ?? "#ff7a1a"}
							onChange={(e) => set({ color: e.target.value })}
							className="absolute inset-0 cursor-pointer opacity-0"
							aria-label="Any color"
						/>
					</label>
				</fieldset>
				<ToggleGroup
					variant="outline"
					size="sm"
					aria-label="Finish"
					value={[r?.material ?? "flat"]}
					onValueChange={(v: string[]) =>
						v[0] && set({ material: v[0] as Material })
					}
				>
					{(["flat", "fluffy"] as const).map((m) => (
						<ToggleGroupItem key={m} value={m} className="px-3">
							{MATERIAL_LABEL[m]}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			</div>
		</div>
	);
}

// Scrolls only the wheel: scrollIntoView would also scroll the dialog and the step track.
function center(
	wheel: HTMLElement,
	item: HTMLElement,
	behavior: ScrollBehavior,
) {
	wheel.scrollTo({
		left: item.offsetLeft - (wheel.clientWidth - item.offsetWidth) / 2,
		behavior,
	});
}
