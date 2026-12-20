import { cn } from "@mailflare/plugin-sdk/ui";
import { CELL_INK } from "./colour-swatches-utils";
import type { GridBordersProps } from "./grid-borders-types";
import { borderSegments, EDGE_WIDTH, LINE_STYLE } from "./grid-borders-utils";

export function GridBorders(props: GridBordersProps) {
	return borderSegments(props).map(({ key, edge, line, position }) => (
		<span key={key} aria-hidden className={cn("pointer-events-none absolute z-10 border-current", EDGE_WIDTH[edge][line.stroke], LINE_STYLE[line.stroke], line.colour ? CELL_INK[line.colour] : "text-fg-muted")} style={position} />
	));
}
