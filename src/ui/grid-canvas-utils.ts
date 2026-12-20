import { a1, cellId, inRect, MAX_COLS, type Rect } from "../engine/address";
import { formatValue } from "../engine/format";
import { parseInput } from "../engine/input";
import { mergedStyle } from "../model/edit";
import { wrapMode } from "../model/formatting";
import { sheetLink } from "../model/links";
import type { CanvasBox, CanvasGrid, CanvasView, CellDisplay, GridCanvasProps } from "./grid-canvas-types";
import type { GridCellData } from "./grid-cell-types";
import { overflowColumns } from "./grid-overflow-utils";
import { conditionTone, HEADER_H, ROW_HEAD_W } from "./grid-utils";

export function cellDisplay(data: GridCellData, r: number, c: number, showFormulas: boolean, merged: boolean): CellDisplay {
	const { tab, cells, calc, currency, locale } = data;
	const cell = cells.get(cellId(r, c));
	const style = mergedStyle(tab.style, cell?.s);
	const value = calc.get(tab.id, r, c);
	const rule = conditionTone(tab.cond, r, c, value);
	const formula = showFormulas && cell?.i && parseInput(cell.i).formula ? cell.i : null;
	const shown = formula ? { text: formula, align: "l" as const } : formatValue(value, { fmt: cell?.n, decimals: cell?.d, currency, locale });
	const check = !formula && !!tab.valid?.some((item) => item.kind === "check" && inRect(item.rect, r, c));
	const link = !formula && cell?.i !== undefined ? sheetLink(cell.link) : undefined;
	const mode = wrapMode(style);
	return {
		cell, style, value, text: shown.text, align: style?.a ?? shown.align, check, link,
		background: rule?.bg ?? style?.bg,
		ink: rule?.c ?? style?.c,
		clip: mode !== "wrap",
		overflow: !showFormulas && mode === "overflow" && typeof value === "string" && !merged && !check && !style?.rot && !link,
	};
}

export function cellLabel(r: number, c: number, display: CellDisplay) {
	const picture = display.cell?.image;
	const value = picture ? picture.alt || "Image" : display.check ? String(display.value === true).toUpperCase() : display.text;
	return a1(r, c) + ": " + value;
}

export function isEdited(editing: GridCanvasProps["editing"], r: number, c: number) {
	return editing?.r === r && editing.c === c;
}

function canvasBox(view: CanvasView, index: number, bounds: Rect, merged = false): CanvasBox {
	const { c1, c2, r2, r1 } = bounds;
	const { offsets, rowY, frozenC, frozenR, scroll } = view;
	const fixedX = c1 < frozenC;
	const fixedY = index < frozenR;
	const x = ROW_HEAD_W + offsets[c1] - (fixedX ? 0 : scroll.left);
	const y = HEADER_H + rowY[index] - (fixedY ? 0 : scroll.top);
	const width = offsets[c2 + 1] - offsets[c1];
	const height = rowY[index + r2 - r1 + 1] - rowY[index];
	const frozenX = ROW_HEAD_W + offsets[frozenC];
	const frozenY = HEADER_H + rowY[frozenR];
	// A scrolled cell can be partly hidden by the frozen panes. Use the same clip for painting and controls.
	return {
		x, y, width, height,
		left: Math.max(x, fixedX ? ROW_HEAD_W : frozenX),
		top: Math.max(y, fixedY ? HEADER_H : frozenY),
		right: Math.min(x + width, fixedX && !merged ? frozenX : view.width, view.width),
		bottom: Math.min(y + height, fixedY && !merged ? frozenY : view.height, view.height),
	};
}

function visibleBox(box: CanvasBox) {
	return box.left < box.right && box.top < box.bottom;
}

export function collectCanvasGrid({ data, view, mergeAt, merges, editing, pending }: Pick<GridCanvasProps, "data" | "view" | "mergeAt" | "merges" | "editing" | "pending">): CanvasGrid {
	const grid: CanvasGrid = { cells: [], overflow: [] };
	for (const index of view.rowIndexes) {
		const r = view.rows?.[index] ?? index;
		for (const c of view.colIndexes) {
			if (!pending && mergeAt.has(cellId(r, c))) continue;
			const bounds = { r1: r, r2: r, c1: c, c2: c };
			const box = canvasBox(view, index, bounds);
			if (!visibleBox(box)) continue;
			grid.cells.push({ r, c, index, bounds, box, merge: false, frozen: index < view.frozenR || c < view.frozenC, display: pending ? undefined : cellDisplay(data, r, c, view.showFormulas, false) });
		}
		if (!pending && !view.showFormulas) collectOverflow(grid, data, view, mergeAt, editing, index, r);
	}
	// A merge can intersect the viewport even when its anchor is outside the visible window.
	for (const { rect } of merges) {
		const { r1: r, c1: c } = rect;
		const box = canvasBox(view, r, rect, true);
		if (!visibleBox(box)) continue;
		grid.cells.push({ r, c, index: r, bounds: rect, box, merge: true, frozen: r < view.frozenR || c < view.frozenC, display: cellDisplay(data, r, c, view.showFormulas, true) });
	}
	return grid;
}

function collectOverflow(grid: CanvasGrid, data: GridCellData, view: CanvasView, mergeAt: GridCanvasProps["mergeAt"], editing: GridCanvasProps["editing"], index: number, r: number) {
	const { tab, cells, calc } = data;
	const blocks = (c: number) => {
		const id = cellId(r, c);
		return mergeAt.has(id) || cells.get(id)?.i !== undefined || calc.get(tab.id, r, c) !== null;
	};
	for (let c = 0; c < MAX_COLS; c += 1) {
		const id = cellId(r, c);
		const cell = cells.get(id);
		const style = mergedStyle(tab.style, cell?.s);
		if (!style?.ov || style.w || style.rot || cell?.link || mergeAt.has(id) || isEdited(editing, r, c)) continue;
		const value = calc.get(tab.id, r, c);
		if (typeof value !== "string" || !value || tab.valid?.some((item) => item.kind === "check" && inRect(item.rect, r, c))) continue;
		const align = style.a ?? "l";
		const { start, end } = overflowColumns(c, view.frozenC, align, blocks);
		const box = canvasBox(view, index, { r1: r, r2: r, c1: start, c2: end });
		if (!visibleBox(box)) continue;
		const x = box.x + view.offsets[c] - view.offsets[start];
		const width = view.offsets[c + 1] - view.offsets[c];
		grid.overflow.push({ box, x, width, display: { cell, style, value, text: value, align, background: undefined, ink: conditionTone(tab.cond, r, c, value)?.c ?? style.c, check: false, link: undefined, clip: false, overflow: true } });
	}
}

export function controlClip(box: CanvasBox) {
	return `inset(${box.top - box.y}px ${box.x + box.width - box.right}px ${box.y + box.height - box.bottom}px ${box.left - box.x}px)`;
}
