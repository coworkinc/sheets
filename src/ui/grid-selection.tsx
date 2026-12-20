import { cn } from "@mailflare/plugin-sdk/ui";
import { useSyncExternalStore } from "react";
import { pinOffset } from "./grid-rows-utils";
import type { GridSelectionCellProps, GridSelectionProps } from "./grid-selection-types";
import { selectionAxes, selectionIntersects } from "./grid-selection-utils";

export function GridSelectionCell({ className, bounds, active, selected, preview, ...props }: GridSelectionCellProps) {
	const highlighted = useSyncExternalStore(preview.subscribe, () => {
		const area = preview.getSnapshot();
		return !active && (area ? selectionIntersects(area, bounds) : selected);
	}, () => !active && selected);

	return <div {...props} className={highlighted ? `${className} sheet-selected` : className} />;
}

export function GridSelection({ layout, active, area, showFillHandle }: GridSelectionProps) {
	const outlines = area ? [{ rect: area, focused: false }, { rect: active, focused: true }] : [{ rect: active, focused: true }];

	return outlines.flatMap(({ rect, focused }) => {
		const axes = selectionAxes(rect, layout);
		const fill = showFillHandle && (focused ? !area : !!area);
		return axes.vertical.flatMap((vertical) => axes.horizontal.map((horizontal) => (
			<div
				key={`${focused}:${vertical.start}:${horizontal.start}`}
				aria-hidden
				className={cn(
					"pointer-events-none absolute z-20 border-accent",
					vertical.startEdge && (focused ? "border-t-2" : "border-t"),
					vertical.endEdge && (focused ? "border-b-2" : "border-b"),
					horizontal.startEdge && (focused ? "border-l-2" : "border-l"),
					horizontal.endEdge && (focused ? "border-r-2" : "border-r"),
				)}
				style={{ top: pinOffset(vertical.start, !!vertical.pinned, "y"), left: pinOffset(horizontal.start, !!horizontal.pinned, "x"), width: horizontal.size, height: vertical.size }}
			>
				{fill && vertical.endEdge && horizontal.endEdge && <span data-fill className="pointer-events-auto absolute -bottom-1 -right-1 size-2 cursor-crosshair rounded-full border border-surface bg-accent" />}
			</div>
		)));
	});
}
