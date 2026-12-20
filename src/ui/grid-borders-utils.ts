import { cellId } from "../engine/address";
import type { BorderEdge, BorderStroke } from "../model/formatting-types";
import type { BorderSegment, GridBordersProps } from "./grid-borders-types";

export const EDGE_WIDTH: Record<BorderEdge, Record<BorderStroke, string>> = {
	top: { thin: "border-t", medium: "border-t-2", dashed: "border-t", dotted: "border-t", double: "border-t-3" },
	right: { thin: "border-r", medium: "border-r-2", dashed: "border-r", dotted: "border-r", double: "border-r-3" },
	bottom: { thin: "border-b", medium: "border-b-2", dashed: "border-b", dotted: "border-b", double: "border-b-3" },
	left: { thin: "border-l", medium: "border-l-2", dashed: "border-l", dotted: "border-l", double: "border-l-3" },
};

export const LINE_STYLE: Record<BorderStroke, string> = { thin: "border-solid", medium: "border-solid", dashed: "border-dashed", dotted: "border-dotted", double: "border-double" };

export function borderSegments({ cells, rect, offsets, rowOffsets, rowIndex }: GridBordersProps): BorderSegment[] {
	const segments: BorderSegment[] = [];
	const add = (edge: BorderEdge, r: number, c: number, position: BorderSegment["position"]) => {
		const line = cells.get(cellId(r, c))?.s?.edges?.[edge];
		if (line) segments.push({ key: `${edge}:${r}:${c}`, edge, line, position });
	};
	for (let c = rect.c1; c <= rect.c2; c += 1) {
		const left = offsets[c] - offsets[rect.c1];
		const width = offsets[c + 1] - offsets[c];
		add("top", rect.r1, c, { left, width, top: 0 });
		add("bottom", rect.r2, c, { left, width, bottom: 0 });
	}
	for (let r = rect.r1; r <= rect.r2; r += 1) {
		const index = rowIndex + r - rect.r1;
		const top = rowOffsets[index] - rowOffsets[rowIndex];
		const height = rowOffsets[index + 1] - rowOffsets[index];
		add("left", r, rect.c1, { top, height, left: 0 });
		add("right", r, rect.c2, { top, height, right: 0 });
	}
	return segments;
}
