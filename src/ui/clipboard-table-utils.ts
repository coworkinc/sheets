import { MAX_COLS, MAX_ROWS } from "../engine/address";
import type { NumFmt } from "../engine/format";
import { parseInput } from "../engine/input";
import { textInput } from "../formats/model";
import { numFmtFor } from "../formats/numfmt";
import { pasteCellsOps } from "../model/edit";
import { overlaps } from "../model/formatting";
import type { CellBorders } from "../model/formatting-types";
import { sheetLink } from "../model/links";
import { SheetsProblem } from "../model/ops";
import { newId } from "../model/state";
import type { Cell, Op } from "../model/types";
import { clipboardStyleReader } from "./clipboard-style-utils";
import type { SheetMenuSelection } from "./menu-command-types";

const GOOGLE_CELL = "[data-sheets-value],[data-sheets-userformat],[data-sheets-numberformat],[data-sheets-root]";
const SKIP_TEXT = "script,style,template,iframe,object,svg,table,[hidden]";

function cellText(element: Element): string {
	let text = "";
	for (const child of element.childNodes) {
		if (child.nodeType === Node.TEXT_NODE) text += child.textContent?.replace(/[\t\r\n\f ]+/g, " ") ?? "";
		if (!(child instanceof Element) || child.matches(SKIP_TEXT)) continue;
		if (child.localName === "br") text += "\n";
		else {
			const block = child.localName === "p" || child.localName === "div";
			if (block && text.trim() && !text.endsWith("\n")) text += "\n";
			text += cellText(child);
			if (block && child.nextElementSibling && !text.endsWith("\n")) text += "\n";
		}
	}
	return text;
}

function contentWrappers(cell: Element) {
	const wrappers: Element[] = [];
	let element = cell;
	// Treat markup that wraps the whole value as cell styling. Individual rich-text runs have their own styles.
	while (element.childElementCount === 1 && !Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) {
		const child = element.firstElementChild!;
		if (child.matches(SKIP_TEXT)) break;
		wrappers.push(child);
		element = child;
	}
	return wrappers;
}

function attribute(cell: Element, name: string) {
	return cell.getAttribute(name) ?? cell.querySelector(`[${name}]`)?.getAttribute(name) ?? undefined;
}

function jsonAttribute(cell: Element, name: string): Record<string, unknown> | undefined {
	const text = attribute(cell, name);
	if (!text) return;
	try {
		const value: unknown = JSON.parse(text);
		if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
	} catch {
		// A browser or another clipboard application may strip or rewrite these optional attributes.
	}
}

function numberFormat(code: string): NumFmt | undefined {
	if (/^(?:short|medium|long) date$/i.test(code)) return "date";
	if (/^(?:short|medium|long) time$/i.test(code)) return "time";
	if (/^percent$/i.test(code)) return "percent";
	if (/^currency$/i.test(code) || /"[^"\d]*[€$£¥][^"\d]*"/.test(code)) return "currency";
	const format = numFmtFor(undefined, code || undefined);
	return format === "general" ? undefined : format;
}

function displayedValueParser(locale: string) {
	const parts = new Intl.NumberFormat(locale).formatToParts(1234567.5);
	const group = parts.find((part) => part.type === "group")?.value;
	const decimal = parts.find((part) => part.type === "decimal")?.value;
	const grouped = group && new RegExp(`(?<=\\d)${group.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=\\d{2,3}(?:\\D|$))`, "g");
	return (display: string, numeric: boolean) => {
		if (!numeric) return parseInput(display);
		let normalized = display.replace(/^−/, "-");
		if (grouped) normalized = normalized.replace(grouped, "");
		if (decimal && decimal !== ".") normalized = normalized.replace(decimal, ".");
		normalized = normalized.replace(/^(-?[\d.]+)\s*([$€£¥])$/, "$2$1");
		const local = parseInput(normalized);
		return typeof local.value === "number" ? local : parseInput(display);
	};
}

function clipboardCell(cell: Element, readStyle: ReturnType<typeof clipboardStyleReader>, parseDisplayed: ReturnType<typeof displayedValueParser>): Cell {
	const { style, numberFormat: officeCode } = readStyle(cell, contentWrappers(cell));
	const display = cellText(cell).trim();
	const googleValue = jsonAttribute(cell, "data-sheets-value");
	const googleCode = jsonAttribute(cell, "data-sheets-numberformat")?.["2"];
	const userFormat = jsonAttribute(cell, "data-sheets-userformat")?.["3"];
	const userCode = userFormat && typeof userFormat === "object" && "2" in userFormat ? userFormat["2"] : undefined;
	const code = (typeof googleCode === "string" && googleCode) || (typeof userCode === "string" && userCode) || attribute(cell, "sdnum")?.replace(/^\d+;\d*;/, "") || officeCode || "";
	const explicitFormat = numberFormat(code);
	const parsed = parseDisplayed(display, (explicitFormat !== undefined && explicitFormat !== "text") || cell.hasAttribute("x:num") || userCode !== undefined);
	const format = explicitFormat ?? parsed.fmt;
	const officeNumber = cell.getAttribute("x:num") || attribute(cell, "sdval");
	const rawNumber = googleValue?.["1"] === 3 ? googleValue["3"] : officeNumber?.trim() ? Number(officeNumber) : undefined;
	const rawString = googleValue?.["1"] === 2 ? googleValue["2"] : undefined;
	const rawBoolean = googleValue?.["1"] === 4 ? googleValue["4"] : cell.getAttribute("x:bool")?.toUpperCase();
	const bool = rawBoolean === true || rawBoolean === 1 || rawBoolean === "TRUE" || rawBoolean === "1" ? "TRUE"
		: rawBoolean === false || rawBoolean === 0 || rawBoolean === "FALSE" || rawBoolean === "0" ? "FALSE" : undefined;
	let input: string | undefined;
	if (typeof rawString === "string") input = rawString ? textInput(rawString) : undefined;
	else if (typeof rawNumber === "number" && Number.isFinite(rawNumber)) input = String(rawNumber);
	else if (bool) input = bool;
	else if (display) {
		if (format === "text" || cell.hasAttribute("x:str") || parsed.formula || display.startsWith("'")) input = textInput(display);
		else input = typeof parsed.value === "number" && Number.isFinite(parsed.value) ? String(parsed.value) : display;
	}
	if (input && input.length > 10_000) throw new SheetsProblem("A cell in the clipboard exceeds the 10,000-character limit.");
	const fraction = /\.([0#?]+)/.exec(code.split(";")[0]);
	const decimals = fraction ? Math.min(10, fraction[1].length) : code && /[0#?]/.test(code) && format === "currency" ? 0 : undefined;
	const anchor = cell.matches("a[href]") ? cell : cell.querySelector("a[href]");
	const link = anchor && anchor.textContent?.trim() === display ? sheetLink(anchor.getAttribute("href") ?? undefined) : undefined;
	return { i: input, s: style, n: format, d: decimals, link };
}

export function clipboardTableOps({ wb, tab, rect, locale }: SheetMenuSelection, html: string): Op[] | undefined {
	if (!html) return;
	// Keep pasted HTML inert. Only cell values, recognised styles and validated links leave the template.
	const template = document.createElement("template");
	template.innerHTML = html;
	const fragment = template.content;
	const table = Array.from(fragment.querySelectorAll("table")).find((candidate) => candidate.rows.length);
	const rows = table?.rows ?? fragment.querySelectorAll("tr");
	const singleCell = rows.length ? undefined : fragment.querySelector(GOOGLE_CELL) ?? undefined;
	if (!rows.length && !singleCell) return;
	const google = !!fragment.querySelector(`google-sheets-html-origin,${GOOGLE_CELL}`);
	const readStyle = clipboardStyleReader(fragment, google);
	const parseDisplayed = displayedValueParser(locale);
	const grid: (Cell | undefined)[][] = [];
	const state = wb.state!;
	const previousMerges = state.doc.tabs.find((entry) => entry.id === tab.id)?.merges ?? [];
	const merges = [...previousMerges];
	const columns = MAX_COLS - rect.c1;
	const height = Math.min(rows.length || 1, MAX_ROWS - rect.r1);
	const coveredUntil = Array<number>(columns).fill(0);
	for (let r = 0; r < height; r += 1) {
		const row = grid[r] ??= [];
		let c = 0;
		for (const element of singleCell ? [singleCell] : Array.from(rows[r].cells)) {
			while (c < columns && coveredUntil[c] > r) c += 1;
			if (c === columns) break;
			const span = singleCell ? undefined : element as HTMLTableCellElement;
			const width = span?.colSpan ?? 1;
			const depth = span?.rowSpan === 0 ? rows.length - r : span?.rowSpan ?? 1;
			const endCol = Math.min(c + width, columns);
			const endRow = Math.min(r + depth, height);
			const cell = clipboardCell(element, readStyle, parseDisplayed);
			row[c] = cell;
			for (let x = c; x < endCol; x += 1) coveredUntil[x] = Math.max(coveredUntil[x], endRow);
			const area = { r1: rect.r1 + r, c1: rect.c1 + c, r2: rect.r1 + endRow - 1, c2: rect.c1 + endCol - 1 };
			if ((width > 1 || depth > 1) && depth <= 401 && width <= 61 && r + depth === endRow && c + width === endCol) {
				const existing = merges.find((merge) => overlaps(merge.rect, area))?.rect;
				if (existing) {
					if (existing.r1 === area.r1 && existing.c1 === area.c1 && existing.r2 === area.r2 && existing.c2 === area.c2) fillClipboardMerge(grid, cell, r, c, endRow, endCol);
				} else if (merges.length < 2000) {
					merges.push({ id: newId("mg"), rect: area });
					fillClipboardMerge(grid, cell, r, c, endRow, endCol);
				}
			}
			c = endCol;
		}
	}
	const target = { r: rect.r1, c: rect.c1 };
	const ops = pasteCellsOps(tab.id, { ...target, grid }, target, state.data.get(tab.id)!);
	if (merges.length > previousMerges.length) ops.push({ k: "tabMeta", id: tab.id, patch: { merges } });
	return ops.length ? ops : undefined;
}

function fillClipboardMerge(grid: (Cell | undefined)[][], cell: Cell, row: number, col: number, endRow: number, endCol: number) {
	const edge = cell.s?.edges;
	for (let r = row; r < endRow; r += 1) {
		const cells = grid[r] ??= [];
		for (let c = col; c < endCol; c += 1) {
			const anchor = r === row && c === col;
			const edges: CellBorders = {};
			if (r === row && edge?.top) edges.top = edge.top;
			if (r === endRow - 1 && edge?.bottom) edges.bottom = edge.bottom;
			if (c === col && edge?.left) edges.left = edge.left;
			if (c === endCol - 1 && edge?.right) edges.right = edge.right;
			const borders = Object.keys(edges).length ? edges : undefined;
			if (anchor) cells[c] = cell.s ? { ...cell, s: { ...cell.s, edges: borders } } : cell;
			else cells[c] = cell.s?.bg || borders ? { s: { bg: cell.s?.bg, edges: borders } } : undefined;
		}
	}
}
