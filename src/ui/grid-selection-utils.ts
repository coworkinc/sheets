import { cellId, MAX_COLS, MAX_ROWS, type Rect } from "../engine/address";
import type { Merge } from "../model/types";
import { rowIndexAtOrAfter, selectionAxisSegments } from "./grid-rows-utils";
import type { GridPointer, GridSelectionDrag, GridSelectionLayout, GridSelectionPreview } from "./grid-selection-types";
import { HEADER_H, ROW_HEAD_W, type Pos, type Sel } from "./grid-utils";

export function sameSelection(left: Sel, right: Sel): boolean {
	return left.a.r === right.a.r && left.a.c === right.a.c && left.f.r === right.f.r && left.f.c === right.f.c;
}

export function selectionBetween(kind: GridSelectionDrag["kind"], from: Pos, to: Pos): Sel {
	if (kind === "col") return { a: { r: 0, c: from.c }, f: { r: MAX_ROWS - 1, c: to.c } };
	if (kind === "row") return { a: { r: from.r, c: 0 }, f: { r: to.r, c: MAX_COLS - 1 } };
	return { a: from, f: to };
}

export function moveSelectionDrag(drag: GridSelectionDrag, point: GridPointer, locate: (point: GridPointer) => Pos): Sel | undefined {
	if (drag.point.clientX === point.clientX && drag.point.clientY === point.clientY) return;
	drag.point = point;
	const to = locate(point);
	if (drag.to.r === to.r && drag.to.c === to.c) return;
	drag.to = to;
	drag.selection = { a: drag.selection.a, f: selectionBetween(drag.kind, drag.from, to).f };
	return drag.selection;
}

export function selectionBounds(rect: Rect, merges: ReadonlyMap<number, Merge>): Rect {
	if (rect.r1 === rect.r2 && rect.c1 === rect.c2) return merges.get(cellId(rect.r1, rect.c1))?.rect ?? rect;
	return rect;
}

export function selectionIntersects(area: Rect | null, cell: Rect): boolean {
	return area !== null && cell.r1 <= area.r2 && cell.r2 >= area.r1 && cell.c1 <= area.c2 && cell.c2 >= area.c1;
}

export function createSelectionPreview(): GridSelectionPreview {
	let area: Rect | null = null;
	const listeners = new Set<() => void>();
	return {
		getSnapshot: () => area,
		subscribe(listener) {
			listeners.add(listener);
			return () => { listeners.delete(listener); };
		},
		show(next) {
			if (next === area) return;
			area = next;
			for (const listener of listeners) listener();
		},
	};
}

export function activeArrowOrigin(active: Pos, bounds: Rect, dr: number, dc: number): Pos {
	return { r: dr === 0 ? active.r : dr > 0 ? bounds.r2 : bounds.r1, c: dc === 0 ? active.c : dc > 0 ? bounds.c2 : bounds.c1 };
}

export function selectionAxes(rect: Rect, { rows, rowY, offsets, frozenR, frozenC, scroll }: GridSelectionLayout) {
	const start = rowIndexAtOrAfter(rows, rect.r1);
	const end = rowIndexAtOrAfter(rows, rect.r2 + 1);
	return {
		vertical: selectionAxisSegments(rowY[start], rowY[end], rowY[frozenR], scroll.top, HEADER_H),
		horizontal: selectionAxisSegments(offsets[rect.c1], offsets[rect.c2 + 1], offsets[frozenC], scroll.left, ROW_HEAD_W),
	};
}
