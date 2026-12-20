import { cellCol, cellRow, inRect } from "../engine/address";
import { mergedStyle } from "../model/edit";
import { formatValue } from "../engine/format";
import type { Style, TextRotation } from "../model/types";
import { typographyClasses } from "./grid-overflow-utils";
import type { SelectionAxisSegment, WrappedCell, WrappedRowsInput } from "./grid-rows-types";
import { ROW_H } from "./grid-utils";

export const CELL_BOX_CLASS = "sheet-measure";
export const WRAPPED_TEXT_CLASS = "block w-full min-w-0 whitespace-pre-wrap wrap-anywhere leading-tight";
export const ANGLED_TEXT_CLASS = "w-max whitespace-pre-wrap wrap-anywhere leading-tight";
export const STACKED_TEXT_CLASS = "w-max whitespace-pre-wrap leading-tight [writing-mode:vertical-rl] [text-orientation:upright]";

export function rotationTextWidth(width: number, rotation: TextRotation) {
	const cosine = rotation === "stack" ? 0 : Math.abs(Math.cos(rotation * Math.PI / 180));
	return cosine > 0.01 ? Math.max(width - 12, 1) / cosine : undefined;
}

export function cellFontSize(style: Style | undefined): number | undefined {
	return style?.fs ? Math.round((style.fs * 4) / 3) : undefined;
}

export function wrappedText(text: string): string {
	const normalized = text.replace(/\r\n?/g, "\n");
	return normalized.endsWith("\n") ? normalized + "\u200b" : normalized;
}

export function collectWrappedCells({ cells, calc, tabId, currency, locale, rows, columns, mergeAt, validation, sheetStyle }: WrappedRowsInput): WrappedCell[] {
	const visibleRows = rows && new Set(rows);
	const checkboxes = validation?.filter((item) => item.kind === "check") ?? [];
	const wrapped: WrappedCell[] = [];
	for (const [id, cell] of cells) {
		const style = mergedStyle(sheetStyle, cell.s);
		if (!style?.w && !style?.rot) continue;
		const row = cellRow(id);
		if (visibleRows && !visibleRows.has(row)) continue;
		const column = cellCol(id);
		const merge = mergeAt.get(id)?.rect;
		if (merge && (row !== merge.r1 || column !== merge.c1)) continue;
		if (checkboxes.some((item) => inRect(item.rect, row, column))) continue;
		const value = calc.get(tabId, row, column);
		const text = formatValue(value, { fmt: cell.n, decimals: cell.d, currency, locale }).text;
		if (!text) continue;
		const sample = { firstRow: row, lastRow: merge?.r2 ?? row, width: columns[(merge?.c2 ?? column) + 1] - columns[column], text, style };
		wrapped.push({ ...sample, key: measurementKey(sample) });
	}
	return wrapped;
}

function measurementKey({ width, text, style }: Omit<WrappedCell, "key">): string {
	return JSON.stringify([width, text, style.fs, style.ff, style.b, style.i, style.rot]);
}

export function measureWrappedCells(host: HTMLElement, cells: WrappedCell[]): number[] {
	const fragment = host.ownerDocument.createDocumentFragment();
	const boxes = cells.map((cell) => {
		const box = host.ownerDocument.createElement("div");
		const text = host.ownerDocument.createElement("span");
		box.className = `${CELL_BOX_CLASS} ${typographyClasses(cell.style).join(" ")}`;
		box.style.width = `${cell.width}px`;
		const fontSize = cellFontSize(cell.style);
		if (fontSize) box.style.fontSize = `${fontSize}px`;
		const rotation = cell.style.rot;
		text.className = rotation === "stack" ? STACKED_TEXT_CLASS : rotation ? "block " + ANGLED_TEXT_CLASS : WRAPPED_TEXT_CLASS;
		if (rotation && rotation !== "stack") {
			const limit = rotationTextWidth(cell.width, rotation);
			if (limit !== undefined) text.style.maxWidth = `${limit}px`;
		}
		text.textContent = wrappedText(cell.text);
		box.append(text);
		fragment.append(box);
		return { box, text };
	});
	host.append(fragment);
	// offsetHeight is in local pixels despite sheet zoom. Leave room for fractional line boxes.
	const heights = boxes.map(({ box, text }, index) => {
		const rotation = cells[index].style.rot;
		if (!rotation || rotation === "stack") return Math.max(ROW_H, box.offsetHeight + 1);
		const angle = rotation * Math.PI / 180;
		return Math.max(ROW_H, Math.ceil(text.offsetWidth * Math.abs(Math.sin(angle)) + text.offsetHeight * Math.abs(Math.cos(angle))) + 3);
	});
	host.replaceChildren();
	return heights;
}

export function wrappedRowHeights(cells: WrappedCell[], measurements: Map<string, number>): Map<number, number> {
	const heights = new Map<number, number>();
	for (const cell of cells) {
		if (cell.firstRow !== cell.lastRow) continue;
		const measured = measurements.get(cell.key) ?? ROW_H;
		if (measured > (heights.get(cell.firstRow) ?? ROW_H)) heights.set(cell.firstRow, measured);
	}
	for (const cell of cells) {
		if (cell.firstRow === cell.lastRow) continue;
		let current = 0;
		for (let row = cell.firstRow; row <= cell.lastRow; row += 1) current += heights.get(row) ?? ROW_H;
		const measured = measurements.get(cell.key) ?? ROW_H;
		if (measured > current) heights.set(cell.firstRow, (heights.get(cell.firstRow) ?? ROW_H) + measured - current);
	}
	return heights;
}

/** Avoid collapsing a row while some of its wrapped values are waiting to be measured. */
export function retainPendingRowHeights(next: Map<number, number>, previous: ReadonlyMap<number, number>, cells: WrappedCell[], measurements: ReadonlyMap<string, number>) {
	for (const cell of cells) {
		if (measurements.has(cell.key)) continue;
		const height = previous.get(cell.firstRow);
		if (height !== undefined && height > (next.get(cell.firstRow) ?? ROW_H)) next.set(cell.firstRow, height);
	}
}

export function rowOffsets(count: number, rows: number[] | null, heights: ReadonlyMap<number, number> | undefined, collapsed?: ReadonlySet<number>): number[] {
	const offsets = new Array<number>(count + 1);
	offsets[0] = 0;
	for (let index = 0; index < count; index += 1) {
		const row = rows?.[index] ?? index;
		offsets[index + 1] = offsets[index] + (collapsed?.has(row) ? 0 : heights?.get(row) ?? ROW_H);
	}
	return offsets;
}

/** Index of the displayed row containing y. Clamp y outside the grid to the first or last row. */
export function rowAtOffset(offsets: number[], y: number): number {
	let first = 0;
	let last = Math.max(0, offsets.length - 2);
	while (first < last) {
		const middle = Math.floor((first + last) / 2);
		if (offsets[middle + 1] <= y) first = middle + 1;
		else last = middle;
	}
	return first;
}

/** Keep two viewports of row numbers ready in either direction during native scrolling. */
export function rowNumberWindow(offsets: number[], frozenCount: number, scrollTop: number, viewportHeight: number) {
	const pageHeight = Math.max(ROW_H, viewportHeight);
	const pageTop = Math.floor(Math.max(0, scrollTop) / pageHeight) * pageHeight;
	const first = Math.max(frozenCount, rowAtOffset(offsets, pageTop + offsets[frozenCount] - 2 * pageHeight));
	const last = Math.min(offsets.length - 2, rowAtOffset(offsets, pageTop + 4 * pageHeight));
	return { first, last };
}

export function closestRowStart(offsets: number[], y: number): number {
	const index = rowAtOffset(offsets, y);
	return index < offsets.length - 2 && y - offsets[index] >= (offsets[index + 1] - offsets[index]) / 2 ? index + 1 : index;
}

export function rowIndexAtOrAfter(rows: number[] | null, row: number): number {
	if (!rows) return row;
	let first = 0;
	let last = rows.length;
	while (first < last) {
		const middle = Math.floor((first + last) / 2);
		if (rows[middle] < row) first = middle + 1;
		else last = middle;
	}
	return first;
}

/** Keeps a frozen edge in the viewport. The scroll handler writes the variables, and the offset stays in layout so a click does not scroll back to the unpinned box. */
export function pinOffset(base: number, pin: boolean, axis: "x" | "y"): number | string {
	return pin ? `calc(${base}px + var(--sheet-${axis}))` : base;
}

/** Split the selection at the frozen pane and hide the portion scrolled behind it. */
export function selectionAxisSegments(start: number, end: number, frozen: number, scroll: number, header: number): SelectionAxisSegment[] {
	const segments: SelectionAxisSegment[] = [];
	const frozenEnd = Math.min(end, frozen);
	if (start < frozenEnd) {
		segments.push({ start: header + start, size: frozenEnd - start, startEdge: true, endEdge: frozenEnd === end, pinned: true });
	}
	const bodyStart = Math.max(start, scroll + frozen);
	if (bodyStart < end) {
		segments.push({ start: header + bodyStart, size: end - bodyStart, startEdge: bodyStart === start, endEdge: true });
	}
	return segments;
}
