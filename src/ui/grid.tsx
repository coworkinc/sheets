"use client";

import "./styles.css";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { Button, cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@mailflare/plugin-sdk/ui";
import { ChevronDown, Tag } from "@mailflare/plugin-sdk/host/components/icons";
import { a1, cellId, colName, MAX_COLS, MAX_ROWS, type Rect } from "../engine/address";
import { clearOps, fillOps, mergedStyle, selectionStyleOps } from "../model/edit";
import { cutContentOps } from "../model/menu-edits";
import { chartData } from "../model/chart";
import type { Chart, Merge, TabMeta } from "../model/types";
import type { AxisGroup, FloatingImage, SheetAxis } from "../model/workbook-features-types";
import { axisGroups } from "../model/workbook-features";
import { ChartView } from "./chart-view";
import { GridCell } from "./grid-cell";
import { GridCellEditor } from "./grid-cell-editor";
import type { GridMenuTarget } from "./grid-context-menu-types";
import { gridMenuKind, gridMenuSelection } from "./grid-context-menu-utils";
import { GridOverflow } from "./grid-overflow";
import { collapsedAxis, nearestUngrouped } from "./grid-group-utils";
import { GridFloatingImage, GridGroupButton } from "./grid-workbook-features";
import { closestRowStart, pinOffset, rowAtOffset, rowIndexAtOrAfter, rowOffsets } from "./grid-rows-utils";
import { GridSelection } from "./grid-selection";
import type { GridDrag, GridPointer } from "./grid-selection-types";
import { activeArrowOrigin, createSelectionPreview, moveSelectionDrag, sameSelection, selectionBetween, selectionBounds, selectionIntersects } from "./grid-selection-utils";
import { useRowScrollAnchor } from "./use-row-scroll-anchor";
import { useWrappedRowHeights } from "./use-wrapped-row-heights";
import { Pencil, Trash2 } from "@mailflare/plugin-sdk/host/components/icons";
import { useLocale, useT } from "./api";
import "./grid-cell.css";
import { colWidth, columnOffsets, DEFAULT_COL_W, Editing, findColumn, HEADER_H, jump, rectOfSel, ROW_H, ROW_HEAD_W, single, wholeSheet, type Sel } from "./grid-utils";
import { captureSheetClipboard, pasteGridClipboard, rememberSheetClipboard } from "./sheet-clipboard-utils";
import type { Person, WorkbookApi } from "./use-workbook";

export type GridProps = {
	wb: WorkbookApi;
	tab: TabMeta;
	sel: Sel;
	setSel: (sel: Sel) => void;
	editing: Editing | null;
	draft: string;
	setDraft: (text: string) => void;
	startEdit: (initial?: string) => void;
	finishEdit: (save: boolean, move?: "down" | "right" | "left" | "up" | null) => void;
	/** Rows that pass the person's private filter, or null for all. */
	rows: number[] | null;
	pending?: boolean;
	revealSelection?: boolean;
	showGridlines?: boolean;
	showFormulas?: boolean;
	showProtectedRanges?: boolean;
	zoom: number;
	commented: Set<number>;
	people: Person[];
	onFind: () => void;
	onGridMenu: (target: GridMenuTarget | null) => void;
	onEditChart?: (chart: Chart) => void;
	onEditImage?: (image: FloatingImage) => void;
};

export function Grid(props: GridProps) {
	const { wb, tab, sel, setSel, editing, draft, setDraft, startEdit, finishEdit, rows, pending = false, revealSelection, showGridlines = true, zoom, commented, people, onEditChart } = props;
	const { showFormulas = false, showProtectedRanges = true } = props;
	const locale = useLocale();
	const t = useT();
	const box = useRef<HTMLDivElement>(null);
	const measurementHost = useRef<HTMLDivElement>(null);
	const drag = useRef<GridDrag | null>(null);
	const dragFrame = useRef<number | null>(null);
	const [selectionPreview] = useState(createSelectionPreview);
	const [scroll, setScroll] = useState({ top: 0, left: 0 });
	const [size, setSize] = useState({ w: 800, h: 500 });
	const [widths, setWidths] = useState<Record<string, number>>({});
	const [fillTo, setFillTo] = useState<Rect | null>(null);
	const [groupOverrides, setGroupOverrides] = useState<Record<string, boolean>>({});
	const state = wb.state!;
	const { calc } = wb.engine!;
	const cells = state.data.get(tab.id)!;
	const count = rows ? rows.length : MAX_ROWS;
	const physical = useCallback((index: number) => (rows ? rows[index] ?? index : index), [rows]);
	const display = useCallback((row: number) => {
		const index = rowIndexAtOrAfter(rows, row);
		return rows && rows[index] !== row ? 0 : index;
	}, [rows]);
	const requestedFrozenRows = Math.min(tab.frozenR ?? 0, count);
	const frozenC = tab.frozenC ?? 0;
	const collapsedRows = useMemo(() => collapsedAxis(tab, "r", groupOverrides), [tab, groupOverrides, wb.version]);
	const collapsedCols = useMemo(() => collapsedAxis(tab, "c", groupOverrides), [tab, groupOverrides, wb.version]);
	const offsets = useMemo(() => columnOffsets(tab.colW, widths, collapsedCols), [tab.colW, widths, collapsedCols]);
	const editable = wb.editable;
	const merges = useMemo(() => (pending || rows ? [] : tab.merges ?? []), [pending, tab.merges, rows]);
	const mergeAt = useMemo(() => {
		const map = new Map<number, Merge>();
		for (const merge of merges) for (let r = merge.rect.r1; r <= Math.min(merge.rect.r2, merge.rect.r1 + 400); r += 1) for (let c = merge.rect.c1; c <= merge.rect.c2; c += 1) map.set(cellId(r, c), merge);
		return map;
	}, [merges]);
	const rowHeights = useWrappedRowHeights({ host: measurementHost, tabId: tab.id, cells, calc, version: wb.version, locale, currency: state.doc.currency, columns: offsets, rows, mergeAt, validation: tab.valid, sheetStyle: tab.style, pending });
	const rowY = useMemo(() => rowOffsets(count, rows, rowHeights, collapsedRows), [count, rows, rowHeights, collapsedRows]);
	const frozenSpace = Math.max(0, size.h - HEADER_H - ROW_H);
	// Keep an oversized wrapped row scrollable when pinning it would cover the working area.
	const frozenR = rowY[requestedFrozenRows] > Math.max(frozenSpace, requestedFrozenRows * ROW_H)
		? rowAtOffset(rowY, frozenSpace)
		: requestedFrozenRows;
	useRowScrollAnchor(box, { tabId: pending ? "" : tab.id, rows, offsets: rowY, frozenCount: frozenR });
	const [movingChart, setMovingChart] = useState<{ id: string; dx: number; dy: number } | null>(null);
	const [sizingChart, setSizingChart] = useState<{ id: string; w: number; h: number } | null>(null);

	useEffect(() => {
		const element = box.current;
		if (!element) return;
		const measure = () => setSize({ w: element.clientWidth, h: element.clientHeight });
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	useLayoutEffect(() => () => {
		if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current);
		dragFrame.current = null;
		drag.current = null;
		selectionPreview.show(null);
	}, [selectionPreview, tab.id]);

	const has = useCallback((r: number, c: number) => cells.get(cellId(r, c))?.i !== undefined, [cells]);
	const focusGrid = () => {
		const element = box.current;
		if (element && element.ownerDocument.activeElement !== element) element.focus({ preventScroll: true });
	};

	const scale = zoom / 100;
	const topOf = (index: number) => HEADER_H + rowY[index];
	const heightOf = (index: number) => rowY[index + 1] - rowY[index];
	const leftOf = useCallback((col: number) => ROW_HEAD_W + offsets[col], [offsets]);
	const toggleGroup = (axis: SheetAxis, group: AxisGroup) => {
		const key = tab.id + ":" + group.id;
		const collapsed = !(groupOverrides[key] ?? group.collapsed);
		const label = t(collapsed ? "Collapse group" : "Expand group");
		if (editable) wb.commit([{ k: "axisGroup", tab: tab.id, axis, id: group.id, group: { ...group, collapsed } }], label);
		else setGroupOverrides((current) => ({ ...current, [key]: collapsed }));
	};

	/** Keeps the active cell on screen. */
	const reveal = useCallback((r: number, c: number) => {
		const element = box.current;
		if (!element) return;
		const index = display(r);
		const frozenHeight = rowY[frozenR];
		const frozenWidth = offsets[frozenC];
		const top = rowY[index];
		const bottom = rowY[index + 1];
		const left = offsets[c];
		const right = offsets[c + 1];
		if (index >= frozenR) {
			const visibleTop = element.scrollTop + frozenHeight;
			const visibleBottom = element.scrollTop + element.clientHeight - HEADER_H;
			if (bottom - top > visibleBottom - visibleTop) {
				if (bottom <= visibleTop || top >= visibleBottom) element.scrollTop = Math.max(0, top - frozenHeight);
			} else if (top < visibleTop) element.scrollTop = Math.max(0, top - frozenHeight);
			else if (bottom > visibleBottom) element.scrollTop = bottom - element.clientHeight + HEADER_H;
		}
		if (c >= frozenC) {
			if (left < element.scrollLeft + frozenWidth) element.scrollLeft = Math.max(0, left - frozenWidth);
			else if (right > element.scrollLeft + element.clientWidth - ROW_HEAD_W) element.scrollLeft = right - element.clientWidth + ROW_HEAD_W;
		}
	}, [display, frozenR, frozenC, offsets, rowY]);

	useEffect(() => {
		if (!pending && revealSelection && (!rows || rows.includes(sel.a.r))) reveal(sel.a.r, sel.a.c);
	}, [pending, reveal, revealSelection, rows, sel.a.r, sel.a.c, tab.id]);
	useEffect(() => {
		if (pending || sel.a.r !== sel.f.r || sel.a.c !== sel.f.c) return;
		if (!collapsedRows.has(sel.a.r) && !collapsedCols.has(sel.a.c)) return;
		const c = nearestUngrouped(sel.a.c, 1, MAX_COLS, collapsedCols);
		const r = rows
			? rows.find((row) => row >= sel.a.r && !collapsedRows.has(row)) ?? rows.findLast((row) => !collapsedRows.has(row)) ?? sel.a.r
			: nearestUngrouped(sel.a.r, 1, MAX_ROWS, collapsedRows);
		if (r === sel.a.r && c === sel.a.c) return;
		setSel(single(r, c));
		wb.setCursor(tab.id, r, c);
	}, [collapsedCols, collapsedRows, pending, rows, sel, setSel, tab.id, wb]);

	const select = (next: Sel, { revealOnly = false, scrollIntoView = true } = {}) => {
		let value = next;
		if (value.a.r === value.f.r && value.a.c === value.f.c) {
			const merge = mergeAt.get(cellId(value.a.r, value.a.c));
			if (merge) value = single(merge.rect.r1, merge.rect.c1);
		}
		if (!revealOnly) {
			setSel(value);
			wb.setCursor(tab.id, value.f.r, value.f.c);
		}
		if (!scrollIntoView) return;
		const element = box.current;
		const wholeRow = next.a.c === 0 && next.f.c === MAX_COLS - 1;
		const wholeColumn = next.a.r === 0 && next.f.r === MAX_ROWS - 1;
		if (wholeRow && wholeColumn) return;
		if (wholeRow) {
			// A row header is already on screen. Do not follow the last column, and do not snap a partly visible column or row.
			if (element) {
				const index = display(value.f.r);
				if (index >= frozenR) {
					const top = rowY[index];
					const bottom = rowY[index + 1];
					const visibleTop = element.scrollTop + rowY[frozenR];
					const visibleBottom = element.scrollTop + element.clientHeight - HEADER_H;
					if (bottom <= visibleTop || top >= visibleBottom) element.scrollTop = Math.max(0, top - rowY[frozenR]);
				}
			}
			return;
		}
		if (wholeColumn) {
			const origin = (element?.scrollTop ?? 0) + rowY[frozenR];
			reveal(physical(Math.min(count - 1, Math.max(frozenR, rowAtOffset(rowY, origin)))), value.f.c);
			return;
		}
		reveal(value.f.r, value.f.c);
	};

	const move = (dr: number, dc: number, extend: boolean, edge: boolean, from = sel.f) => {
		let target = { r: from.r, c: from.c };
		if (edge) target = jump(has, from, dr, dc);
		else if (rows && dr) {
			const index = display(from.r) + dr;
			target = { r: physical(Math.max(0, Math.min(rows.length - 1, index))), c: from.c };
		} else target = { r: from.r + dr, c: from.c + dc };
		target = { r: Math.max(0, Math.min(MAX_ROWS - 1, target.r)), c: Math.max(0, Math.min(MAX_COLS - 1, target.c)) };
		if (dr && collapsedRows.has(target.r)) {
			const index = rows ? rows.indexOf(target.r) : target.r;
			let step = index + Math.sign(dr);
			while (step >= 0 && step < count && collapsedRows.has(physical(step))) step += Math.sign(dr);
			target.r = step >= 0 && step < count ? physical(step) : from.r;
		}
		if (dc && collapsedCols.has(target.c)) target.c = nearestUngrouped(target.c, dc, MAX_COLS, collapsedCols);
		select(extend ? { a: sel.a, f: target } : single(target.r, target.c));
	};

	const hit = (event: GridPointer) => {
		const element = box.current!;
		const bounds = element.getBoundingClientRect();
		const x = (event.clientX - bounds.left) / scale;
		const y = (event.clientY - bounds.top) / scale;
		const px = x < ROW_HEAD_W + offsets[frozenC] ? x - ROW_HEAD_W : x - ROW_HEAD_W + element.scrollLeft;
		const py = y < HEADER_H + rowY[frozenR] ? y - HEADER_H : y - HEADER_H + element.scrollTop;
		const col = px < 0 ? -1 : nearestUngrouped(findColumn(offsets, px), 1, MAX_COLS, collapsedCols);
		const index = py < 0 ? -1 : rowAtOffset(rowY, py);
		return { col, index, r: physical(Math.max(0, index)), c: Math.max(0, col) };
	};

	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		const controlClick = event.ctrlKey && event.pointerType === "mouse" && navigator.platform.startsWith("Mac");
		if (drag.current || event.button !== 0 || controlClick) return;
		if (editing) finishEdit(true, null);
		const target = event.target as HTMLElement;
		if (target.closest("[data-resize]")) {
			const col = Number(target.closest("[data-resize]")!.getAttribute("data-resize"));
			const startX = event.clientX;
			const startWidth = widths[String(col)] ?? colWidth(tab, col);
			const mover = (move: globalThis.PointerEvent) => setWidths((value) => ({ ...value, [String(col)]: Math.max(24, Math.min(900, startWidth + (move.clientX - startX) / scale)) }));
			const upper = (up: globalThis.PointerEvent) => {
				window.removeEventListener("pointermove", mover);
				window.removeEventListener("pointerup", upper);
				const width = Math.max(24, Math.min(900, startWidth + (up.clientX - startX) / scale));
				setWidths((value) => {
					const { [String(col)]: _drop, ...rest } = value;
					return rest;
				});
				if (width !== startWidth) wb.commit([{ k: "tabMeta", id: tab.id, patch: { colW: { ...(tab.colW ?? {}), [String(col)]: Math.round(width) } } }], "Resize column");
			};
			window.addEventListener("pointermove", mover);
			window.addEventListener("pointerup", upper);
			event.preventDefault();
			return;
		}
		if (target.closest("[data-nopick]")) return;
		const { col, index, r, c } = hit(event);
		focusGrid();
		if (target.closest("[data-fill]")) {
			drag.current = { kind: "fill", pointerId: event.pointerId };
			(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
			return;
		}
		if (col < 0 && index < 0) {
			drag.current = { kind: "all", pointerId: event.pointerId };
			event.currentTarget.setPointerCapture(event.pointerId);
			return;
		}
		const kind = index < 0 ? "col" : col < 0 ? "row" : "select";
		if (kind === "row") event.preventDefault();
		const merge = kind === "select" ? mergeAt.get(cellId(r, c)) : undefined;
		const from = merge ? { r: merge.rect.r1, c: merge.rect.c1 } : { r, c };
		const selection = selectionBetween(kind, from, from);
		if (event.shiftKey && kind !== "row") selection.a = sel.a;
		drag.current = { kind, pointerId: event.pointerId, from, to: { r, c }, point: { clientX: event.clientX, clientY: event.clientY }, selection };
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		select(single(selection.a.r, selection.a.c), { scrollIntoView: false });
		const area = rectOfSel(selection);
		if (area.r1 !== area.r2 || area.c1 !== area.c2) selectionPreview.show(area);
	};

	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		const current = drag.current;
		if (!current || current.pointerId !== event.pointerId || current.kind === "all") return;
		if (current.kind === "fill") {
			const { r, c } = hit(event);
			const base = rectOfSel(sel);
			const down = r > base.r2 ? r : base.r2;
			const right = c > base.c2 ? c : base.c2;
			setFillTo(r - base.r2 >= c - base.c2 ? { ...base, r2: Math.max(base.r2, down) } : { ...base, c2: Math.max(base.c2, right) });
			return;
		}
		const point = { clientX: event.clientX, clientY: event.clientY };
		if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current);
		dragFrame.current = requestAnimationFrame(() => {
			dragFrame.current = null;
			if (drag.current !== current) return;
			const next = moveSelectionDrag(current, point, hit);
			if (next) {
				selectionPreview.show(selectionBounds(rectOfSel(next), mergeAt));
				select(next, { revealOnly: true });
			}
		});
	};

	const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
		const current = drag.current;
		if (!current || current.pointerId !== event.pointerId) return;
		drag.current = null;
		if (current.kind === "all") {
			setSel(wholeSheet());
			return;
		}
		if (current.kind !== "fill") {
			if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current);
			dragFrame.current = null;
			moveSelectionDrag(current, { clientX: event.clientX, clientY: event.clientY }, hit);
			select(current.selection, { revealOnly: sameSelection(sel, current.selection) });
			selectionPreview.show(null);
			return;
		}
		if (fillTo) {
			const from = rectOfSel(sel);
			if (editable) wb.commit(fillOps(tab.id, from, fillTo, cells), "Fill");
			setSel({ a: { r: from.r1, c: from.c1 }, f: { r: fillTo.r2, c: fillTo.c2 } });
		}
		setFillTo(null);
	};

	const onPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
		if (drag.current?.pointerId !== event.pointerId) return;
		drag.current = null;
		if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current);
		dragFrame.current = null;
		selectionPreview.show(null);
		setFillTo(null);
	};

	const copy = (cut: boolean) => {
		const selection = { wb, tab, rect: rectOfSel(sel), locale };
		const clipboard = captureSheetClipboard(selection);
		rememberSheetClipboard(clipboard, selection, cut);
		return clipboard.text;
	};

	const onCopy = (event: ClipboardEvent<HTMLDivElement>) => {
		if (editing) return;
		event.preventDefault();
		event.clipboardData.setData("text/plain", copy(false));
	};
	const onCut = (event: ClipboardEvent<HTMLDivElement>) => {
		if (editing) return;
		event.preventDefault();
		event.clipboardData.setData("text/plain", copy(true));
		if (editable) wb.commit(cutContentOps(tab.id, rectOfSel(sel), cells), "Cut");
	};
	const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
		if (editing || !editable) return;
		event.preventDefault();
		pasteGridClipboard({ wb, tab, rect: rectOfSel(sel), locale }, event.clipboardData);
	};

	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (editing) return;
		const mod = event.metaKey || event.ctrlKey;
		const key = event.key;
		if (key === "ContextMenu" || (key === "F10" && event.shiftKey && !mod && !event.altKey)) {
			event.preventDefault();
			const grid = event.currentTarget;
			const bounds = grid.getBoundingClientRect();
			const { r, c } = sel.a;
			const index = display(r);
			const x = bounds.left + (ROW_HEAD_W + offsets[c + 1] - (c < frozenC ? 0 : grid.scrollLeft)) * scale;
			const y = bounds.top + (HEADER_H + rowY[index + 1] - (index < frozenR ? 0 : grid.scrollTop)) * scale;
			props.onGridMenu({ tabId: tab.id, kind: gridMenuKind(rectOfSel(sel)), clientX: Math.max(bounds.left, Math.min(bounds.right, x)), clientY: Math.max(bounds.top, Math.min(bounds.bottom, y)) });
			return;
		}
		const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
		if (arrows[key]) {
			event.preventDefault();
			const [dr, dc] = arrows[key];
			const from = event.shiftKey ? sel.f : mod ? sel.a : activeArrowOrigin(sel.a, activeBounds, dr, dc);
			move(dr, dc, event.shiftKey, mod, from);
			return;
		}
		if (mod) {
			const lower = key.toLowerCase();
			if (lower === "z") {
				event.preventDefault();
				if (event.shiftKey) wb.redo();
				else wb.undo();
			} else if (lower === "y") {
				event.preventDefault();
				wb.redo();
			} else if (lower === "a") {
				event.preventDefault();
				setSel(wholeSheet());
			} else if (lower === "f") {
				event.preventDefault();
				props.onFind();
			} else if ((lower === "b" || lower === "i" || lower === "u") && editable) {
				event.preventDefault();
				const flag = lower as "b" | "i" | "u";
				const rect = rectOfSel(sel);
				const on = !mergedStyle(tab.style, cells.get(cellId(sel.a.r, sel.a.c))?.s)?.[flag];
				wb.commit(selectionStyleOps(tab, rect, cells, (style) => ({ ...style, [flag]: on ? 1 : undefined })), "Format");
			} else if ((lower === "d" || lower === "r") && editable) {
				event.preventDefault();
				const rect = rectOfSel(sel);
				if (lower === "d" && rect.r2 > rect.r1) wb.commit(fillOps(tab.id, { ...rect, r2: rect.r1 }, rect, cells), "Fill down");
				if (lower === "r" && rect.c2 > rect.c1) wb.commit(fillOps(tab.id, { ...rect, c2: rect.c1 }, rect, cells), "Fill right");
			}
			return;
		}
		if (key === "Enter") {
			event.preventDefault();
			if (event.shiftKey) move(-1, 0, false, false);
			else if (editable) startEdit();
			return;
		}
		if (key === "F2") {
			event.preventDefault();
			if (editable) startEdit();
			return;
		}
		if (key === "Tab") {
			event.preventDefault();
			move(0, event.shiftKey ? -1 : 1, false, false);
			return;
		}
		if (key === "Escape") {
			internalClip.cut = null;
			return;
		}
		if (key === "Delete" || key === "Backspace") {
			event.preventDefault();
			if (editable) wb.commit(clearOps(tab.id, rectOfSel(sel), cells), "Clear");
			return;
		}
		if (key === "Home") {
			event.preventDefault();
			select(single(sel.f.r, 0));
			return;
		}
		if (key === "PageDown" || key === "PageUp") {
			event.preventDefault();
			const direction = key === "PageDown" ? 1 : -1;
			const index = display(sel.f.r);
			const page = Math.max(ROW_H, size.h - HEADER_H - rowY[frozenR] - heightOf(index));
			const next = rowAtOffset(rowY, rowY[index] + direction * page);
			move(next - index || direction, 0, event.shiftKey, false);
			return;
		}
		if (key.length === 1 && editable && !event.altKey) {
			event.preventDefault();
			startEdit(key);
		}
	};

	// Visible window.
	const firstVisibleIndex = rowAtOffset(rowY, scroll.top + rowY[frozenR]);
	const firstIndex = Math.max(frozenR, firstVisibleIndex - 1);
	const lastIndex = Math.min(count - 1, rowAtOffset(rowY, scroll.top + size.h - HEADER_H) + 1);
	const firstCol = Math.max(frozenC, findColumn(offsets, scroll.left) - 1);
	const lastCol = Math.min(MAX_COLS - 1, findColumn(offsets, scroll.left + size.w));
	const rowIndexes = [...Array.from({ length: Math.min(frozenR, count) }, (_, i) => i), ...Array.from({ length: Math.max(0, lastIndex - firstIndex + 1) }, (_, i) => firstIndex + i)].filter((index) => !collapsedRows.has(physical(index)));
	const colIndexes = [...Array.from({ length: frozenC }, (_, i) => i), ...Array.from({ length: Math.max(0, lastCol - firstCol + 1) }, (_, i) => Math.max(0, firstCol) + i)].filter((index) => !collapsedCols.has(index));

	const yOf = (index: number) => topOf(index);
	const xOf = leftOf;
	const selection = rectOfSel(sel);
	const active = sel.a;
	const activeBounds = selectionBounds(rectOfSel(single(active.r, active.c)), mergeAt);
	const selectedArea = selection.r1 !== selection.r2 || selection.c1 !== selection.c2 ? selection : null;
	const shownArea = fillTo ?? selectedArea;
	const activeCell = cells.get(cellId(active.r, active.c));
	const validation = tab.valid?.find((item) => active.r >= item.rect.r1 && active.r <= item.rect.r2 && active.c >= item.rect.c1 && active.c <= item.rect.c2 && item.kind === "list");
	const editedMerge = editing ? mergeAt.get(cellId(editing.r, editing.c))?.rect : undefined;
	const currency = state.doc.currency;
	const cellData = useMemo(() => ({ tab, cells, calc, locale, currency, editable, commit: wb.commit, version: wb.version }), [tab, cells, calc, locale, currency, editable, wb.commit, wb.version]);
	const cellLayout = useMemo(() => ({ rowY, offsets, frozenR, frozenC, showGridlines, showFormulas }), [rowY, offsets, frozenR, frozenC, showGridlines, showFormulas]);

	const renderCell = (index: number, r: number, c: number) => {
		if (pending) {
			const frozenRow = index < frozenR;
			const frozenColumn = c < frozenC;
			return (
				<div
					key={r + ":" + c}
					aria-hidden
					className={cn("sheet-cell", showGridlines && "sheet-grid", (frozenRow || frozenColumn) && "sheet-front bg-surface")}
					style={{ top: pinOffset(yOf(index), frozenRow, "y"), left: pinOffset(xOf(c), frozenColumn, "x"), width: offsets[c + 1] - offsets[c], height: heightOf(index) }}
				/>
			);
		}
		const id = cellId(r, c);
		const merge = mergeAt.get(id);
		if (merge && (merge.rect.r1 !== r || merge.rect.c1 !== c)) return null;
		const bounds = merge?.rect ?? { r1: r, r2: r, c1: c, c2: c };
		return (
			<GridCell
				key={r + ":" + c}
				data={cellData}
				layout={cellLayout}
				index={index}
				r={r}
				c={c}
				merge={merge}
				active={r === activeBounds.r1 && c === activeBounds.c1}
				linkActive={r === active.r && c === active.c}
				editing={editing?.r === r && editing.c === c}
				commented={commented.has(id)}
				selected={selectionIntersects(selectedArea, bounds)}
				tinted={selectionIntersects(shownArea, bounds)}
				preview={selectionPreview}
			/>
		);
	};
	const cellNodes = rowIndexes.flatMap((index) => {
		const r = physical(index);
		return colIndexes.map((c) => renderCell(index, r, c));
	});
	// A merged block whose top-left cell has scrolled out of view still shows.
	const drawn = new Set(merges.length ? rowIndexes.flatMap((index) => colIndexes.map((c) => cellId(physical(index), c))) : []);
	const mergeNodes = merges.flatMap((merge) => {
		const { r1, c1, r2, c2 } = merge.rect;
		if (drawn.has(cellId(r1, c1)) || r2 < physical(firstIndex) || r1 > physical(lastIndex) || c2 < firstCol || c1 > lastCol) return [];
		return [renderCell(r1, r1, c1)];
	});
	const locks = showProtectedRanges ? tab.locks ?? [] : [];
	const charts = tab.charts ?? [];
	const chartViews = useMemo(() => (pending ? [] : tab.charts ?? []).map((chart) => {
		const size = sizingChart?.id === chart.id ? sizingChart : chart;
		return <ChartView key={chart.id} chart={{ ...chart, w: size.w, h: size.h }} data={chartData(chart, (r, c) => calc.get(tab.id, r, c))} />;
	// eslint-disable-next-line react-hooks/exhaustive-deps -- Workbook edits can mutate the calculator in place.
	}), [pending, tab.charts, tab.id, sizingChart, calc, wb.version]);

	return (
		<div
			ref={box}
			role="grid"
			tabIndex={0}
			aria-label={tab.name}
			aria-busy={pending}
			aria-rowcount={MAX_ROWS}
			aria-colcount={MAX_COLS}
			aria-activedescendant={undefined}
			data-first-visible-row={physical(firstVisibleIndex)}
			className="relative min-h-0 flex-1 touch-manipulation overflow-auto overscroll-none bg-surface outline-none select-none [overflow-anchor:none] font-medium"
			style={{ "--sheet-x": scroll.left + "px", "--sheet-y": scroll.top + "px" } as CSSProperties}
			onScroll={(event) => {
				const top = event.currentTarget.scrollTop;
				const left = event.currentTarget.scrollLeft;
				event.currentTarget.style.setProperty("--sheet-x", left + "px");
				event.currentTarget.style.setProperty("--sheet-y", top + "px");
				setScroll((current) => (current.top === top && current.left === left ? current : { top, left }));
				props.onGridMenu(null);
			}}
			onPointerDown={pending ? undefined : onPointerDown}
			onPointerMove={pending ? undefined : onPointerMove}
			onPointerUp={pending ? undefined : onPointerUp}
			onPointerCancel={pending ? undefined : onPointerCancel}
			onLostPointerCapture={pending ? undefined : onPointerCancel}
			onContextMenu={pending ? undefined : (event) => {
				if (!(event.target instanceof Element) || event.target.closest("[data-nopick]")) return;
				event.preventDefault();
				const { kind, selection } = gridMenuSelection(hit(event), sel, mergeAt);
				if (!sameSelection(selection, sel)) select(selection, { scrollIntoView: false });
				const target = { tabId: tab.id, kind, clientX: event.clientX, clientY: event.clientY };
				if (editing) {
					finishEdit(true, null);
					requestAnimationFrame(() => props.onGridMenu(target));
				} else props.onGridMenu(target);
			}}
			onDoubleClick={pending ? undefined : (event) => {
				if (!editable || (event.target as HTMLElement).closest("[data-resize],[data-nopick]")) return;
				const { col, index } = hit(event);
				if (col >= 0 && index >= 0) startEdit();
			}}
			onKeyDown={pending ? undefined : onKeyDown}
			onCopy={pending ? undefined : onCopy}
			onCut={pending ? undefined : onCut}
			onPaste={pending ? undefined : onPaste}
		>
			<div ref={measurementHost} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 size-0 overflow-hidden" />
			<div className="relative" style={{ width: ROW_HEAD_W + offsets[MAX_COLS], height: HEADER_H + rowY[count] }}>
				{cellNodes}
				{!pending && <>
				{mergeNodes}
				{!showFormulas && rowIndexes.map((index) => (
					<GridOverflow key={index} tab={tab} cells={cells} calc={calc} version={wb.version} mergeAt={mergeAt} editing={editing}
						row={physical(index)} top={yOf(index)} height={heightOf(index)} firstCol={firstCol} lastCol={lastCol} offsets={offsets} xOf={xOf} frozenRow={index < frozenR} />
				))}
				{locks.map((lock) => {
					const start = rowIndexAtOrAfter(rows, lock.rect.r1);
					const end = rowIndexAtOrAfter(rows, lock.rect.r2 + 1);
					if (start === end) return null;
					const top = topOf(start);
					const left = leftOf(lock.rect.c1);
					return <div key={lock.id} aria-hidden title={lock.note || "Protected range"} className="pointer-events-none absolute z-10 border border-dashed border-warning bg-warning-tint/30" style={{ top, left, width: offsets[lock.rect.c2 + 1] - offsets[lock.rect.c1], height: rowY[end] - rowY[start] }} />;
				})}
				{charts.map((chart, index) => {
					const dx = movingChart?.id === chart.id ? movingChart.dx : 0;
					const dy = movingChart?.id === chart.id ? movingChart.dy : 0;
					const boxW = sizingChart?.id === chart.id ? sizingChart.w : chart.w;
					const boxH = sizingChart?.id === chart.id ? sizingChart.h : chart.h;
					return (
						<div
							key={chart.id}
							data-nopick
							role="figure"
							aria-label={chart.title || "Chart"}
							className="group absolute z-10 overflow-hidden rounded-md border border-line bg-surface shadow-sm"
							style={{ top: topOf(display(chart.at.r)) + dy, left: leftOf(chart.at.c) + dx, width: boxW, height: boxH }}
							onDoubleClick={(event) => { event.stopPropagation(); onEditChart?.(chart); }}
						>
							{editable && (
								<div
									className="absolute inset-x-0 top-0 z-10 flex h-5 cursor-move touch-none items-center justify-end gap-0.5 bg-surface-subtle/90 px-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
									onPointerDown={(event) => {
										if ((event.target as HTMLElement).closest("button")) return;
										event.preventDefault();
										event.stopPropagation();
										const startX = event.clientX;
										const startY = event.clientY;
										const mover = (move: globalThis.PointerEvent) => setMovingChart({ id: chart.id, dx: (move.clientX - startX) / scale, dy: (move.clientY - startY) / scale });
										const upper = (up: globalThis.PointerEvent) => {
											window.removeEventListener("pointermove", mover);
											window.removeEventListener("pointerup", upper);
											setMovingChart(null);
											const x = leftOf(chart.at.c) + (up.clientX - startX) / scale;
											const y = topOf(display(chart.at.r)) + (up.clientY - startY) / scale;
											const c = findColumn(offsets, Math.max(0, x - ROW_HEAD_W));
											const r = physical(closestRowStart(rowY, y - HEADER_H));
											if (r !== chart.at.r || c !== chart.at.c) wb.commit([{ k: "tabMeta", id: tab.id, patch: { charts: charts.map((item) => (item.id === chart.id ? { ...item, at: { r, c } } : item)) } }], "Move chart");
										};
										window.addEventListener("pointermove", mover);
										window.addEventListener("pointerup", upper);
									}}
								>
									<Button variant="ghost" size="icon" aria-label="Edit chart" className="size-4 p-0" onClick={() => onEditChart?.(chart)}><Pencil className="size-3" /></Button>
									<Button variant="ghost" size="icon" aria-label="Delete chart" className="size-4 p-0" onClick={() => wb.commit([{ k: "tabMeta", id: tab.id, patch: { charts: charts.filter((item) => item.id !== chart.id) } }], "Delete chart")}><Trash2 className="size-3" /></Button>
								</div>
							)}
							{editable && (
								<span
									data-nopick
									aria-label="Resize chart"
									role="separator"
									className="absolute bottom-0.5 right-0.5 z-20 size-3 cursor-nwse-resize rounded-sm bg-fg-muted opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
									onPointerDown={(event) => {
										event.preventDefault();
										event.stopPropagation();
										const startX = event.clientX;
										const startY = event.clientY;
										const startW = chart.w;
										const startH = chart.h;
										const sized = (pointer: globalThis.PointerEvent) => ({
											w: Math.round(Math.min(1600, Math.max(160, startW + (pointer.clientX - startX) / scale))),
											h: Math.round(Math.min(1200, Math.max(120, startH + (pointer.clientY - startY) / scale))),
										});
										const mover = (move: globalThis.PointerEvent) => setSizingChart({ id: chart.id, ...sized(move) });
										const upper = (up: globalThis.PointerEvent) => {
											window.removeEventListener("pointermove", mover);
											window.removeEventListener("pointerup", upper);
											const next = sized(up);
											setSizingChart(null);
											if (next.w !== chart.w || next.h !== chart.h) wb.commit([{ k: "tabMeta", id: tab.id, patch: { charts: charts.map((item) => (item.id === chart.id ? { ...item, w: next.w, h: next.h } : item)) } }], "Resize chart");
										};
										window.addEventListener("pointermove", mover);
										window.addEventListener("pointerup", upper);
									}}
								/>
							)}
							{chartViews[index]}
						</div>
					);
				})}
				{tab.images?.filter(({ at }) => !collapsedRows.has(at.r) && !collapsedCols.has(at.c) && (!rows || rows.includes(at.r))).map((image) => (
					<GridFloatingImage key={image.id} image={image} editable={editable} style={{ top: pinOffset(yOf(display(image.at.r)), display(image.at.r) < frozenR, "y"), left: pinOffset(xOf(image.at.c), image.at.c < frozenC, "x"), width: image.width, height: image.height }}
						edit={() => props.onEditImage?.(image)} remove={() => wb.commit([{ k: "floatingImage", tab: tab.id, id: image.id, image: null }], t("Remove image"))} />
				))}
				</>}
				{/* Native sticky headers: the browser keeps them fixed while scrolling, no scroll-event lag. */}
				<div className="sticky left-0 top-0 z-40 h-0 w-0">
					<div aria-hidden className="absolute border-b border-r border-line-strong bg-surface-muted" style={{ top: 0, left: 0, width: ROW_HEAD_W, height: HEADER_H }} />
					{Array.from({ length: Math.min(frozenR, count) }, (_, i) => i).map((index) => {
						const r = physical(index);
						if (collapsedRows.has(r)) return null;
						const inSel = r >= selection.r1 && r <= selection.r2;
						return <div key={"h" + index} aria-hidden className={cn("absolute flex items-center justify-center border-b border-r border-line-strong bg-surface-subtle text-2xs tabular-nums text-fg-muted", inSel && "bg-accent-selected font-semibold text-accent-selected-fg")} style={{ top: yOf(index), left: 0, width: ROW_HEAD_W, height: heightOf(index) }}>{r + 1}</div>;
					})}
					{colIndexes.filter((c) => c < frozenC).map((c) => {
						const inSel = c >= selection.c1 && c <= selection.c2;
						return (
							<div key={"c" + c} aria-hidden className={cn("absolute flex items-center justify-center border-b border-r border-line-strong bg-surface-subtle text-xs text-fg-muted", inSel && "bg-accent-selected font-semibold text-accent-selected-fg")} style={{ top: 0, left: xOf(c), width: offsets[c + 1] - offsets[c], height: HEADER_H }}>
								{colName(c)}
								{!pending && <span data-resize={c} className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize" />}
							</div>
						);
					})}
				</div>
				{!pending && <div className="pointer-events-none sticky left-0 top-0 z-40 h-0 w-0">
					{axisGroups(tab, "r").map((group) => {
						const index = rowIndexAtOrAfter(rows, group.start);
						const top = Math.min(HEADER_H + rowY[count] - ROW_H, yOf(index));
						const relative = index < frozenR ? top : top - scroll.top;
						const collapsed = groupOverrides[tab.id + ":" + group.id] ?? group.collapsed;
						if (relative < HEADER_H || relative >= size.h) return null;
						return <GridGroupButton key={group.id} group={{ ...group, collapsed }} label={t(collapsed ? "Expand rows {start}–{end}" : "Collapse rows {start}–{end}", { start: group.start + 1, end: group.end + 1 })} style={{ top: relative, left: 0, pointerEvents: "auto" }} onToggle={() => toggleGroup("r", group)} />;
					})}
					{axisGroups(tab, "c").map((group) => {
						const left = Math.min(ROW_HEAD_W + offsets[MAX_COLS] - ROW_H, xOf(group.start));
						const relative = group.start < frozenC ? left : left - scroll.left;
						const collapsed = groupOverrides[tab.id + ":" + group.id] ?? group.collapsed;
						if (relative < ROW_HEAD_W || relative >= size.w) return null;
						return <GridGroupButton key={group.id} group={{ ...group, collapsed }} label={t(collapsed ? "Expand columns {start}–{end}" : "Collapse columns {start}–{end}", { start: colName(group.start), end: colName(group.end) })} style={{ top: 0, left: relative, pointerEvents: "auto" }} onToggle={() => toggleGroup("c", group)} />;
					})}
				</div>}
				<div className="sticky top-0 z-30 h-0 w-full">
					{colIndexes.filter((c) => c >= frozenC).map((c) => {
						const inSel = c >= selection.c1 && c <= selection.c2;
						return (
							<div key={"c" + c} aria-hidden className={cn("absolute flex items-center justify-center border-b border-r border-line-strong bg-surface-subtle text-xs text-fg-muted", inSel && "bg-accent-selected font-semibold text-accent-selected-fg")} style={{ top: 0, left: xOf(c), width: offsets[c + 1] - offsets[c], height: HEADER_H }}>
								{colName(c)}
								{!pending && <span data-resize={c} className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize" />}
							</div>
						);
					})}
				</div>
				<div className="sticky left-0 z-30" style={{ width: ROW_HEAD_W, height: HEADER_H + rowY[count] }}>
					{Array.from({ length: Math.max(0, lastIndex - firstIndex + 1) }, (_, i) => firstIndex + i).filter((index) => index >= frozenR).map((index) => {
						const r = physical(index);
						if (collapsedRows.has(r)) return null;
						const inSel = r >= selection.r1 && r <= selection.r2;
						return <div key={"h" + index} aria-hidden className={cn("absolute flex items-center justify-center border-b border-r border-line-strong bg-surface-subtle text-2xs tabular-nums text-fg-muted", inSel && "bg-accent-selected font-semibold text-accent-selected-fg")} style={{ top: yOf(index), left: 0, width: ROW_HEAD_W, height: heightOf(index) }}>{r + 1}</div>;
					})}
				</div>
				{!pending && <>
				{people.map((person) => {
					const index = display(person.r);
					return (
						<div key={person.userId} aria-hidden className="pointer-events-none absolute z-20 border-2 border-success-accent" style={{ top: pinOffset(yOf(index), index < frozenR, "y"), left: pinOffset(xOf(person.c), person.c < frozenC, "x"), width: offsets[person.c + 1] - offsets[person.c], height: heightOf(index) }}>
							<span className="absolute -top-4 left-0 whitespace-nowrap rounded-sm bg-success-accent px-1 text-xs leading-4 text-on-fill">{person.name}</span>
						</div>
					);
				})}
				<GridSelection key={tab.id} layout={{ rows, rowY, offsets, frozenR, frozenC, scroll }} active={activeBounds} area={shownArea} showFillHandle={editable && !fillTo} />
				{editing && !editing.bar && (
					<GridCellEditor
						address={a1(editing.r, editing.c)}
						value={draft}
						style={mergedStyle(tab.style, cells.get(cellId(editing.r, editing.c))?.s)}
						top={pinOffset(yOf(display(editing.r)), display(editing.r) < frozenR, "y")}
						left={pinOffset(xOf(editing.c), editing.c < frozenC, "x")}
						width={offsets[(editedMerge?.c2 ?? editing.c) + 1] - offsets[editing.c]}
						height={editedMerge ? rowY[editedMerge.r2 + 1] - rowY[editedMerge.r1] : heightOf(display(editing.r))}
						onChange={setDraft}
						finish={finishEdit}
					/>
				)}
				{!editing && validation && editable && (
					<div data-nopick className="absolute z-30" style={{ top: pinOffset(yOf(display(active.r)), display(active.r) < frozenR, "y"), left: pinOffset(xOf(active.c) + offsets[active.c + 1] - offsets[active.c] - 20, active.c < frozenC, "x"), height: ROW_H }}>
						<DropdownMenu>
							<DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Choose a value" className="size-5 rounded-sm p-0 text-fg-muted data-[state=open]:bg-accent-tint"><ChevronDown className="size-3" /></Button></DropdownMenuTrigger>
							<DropdownMenuContent density="compact" align="end">
								{(validation.items ?? []).map((item) => <DropdownMenuItem key={item} icon={<Tag className="size-4" />} onSelect={() => wb.commit([{ k: "set", tab: tab.id, r: active.r, c: active.c, p: { i: item }, prev: activeCell?.i ?? null }], "Choose value")}>{item}</DropdownMenuItem>)}
							</DropdownMenuContent>
						</DropdownMenu>
					</div>
				)}
				</>}
			</div>
		</div>
	);
}

export { DEFAULT_COL_W };
