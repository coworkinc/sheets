import { colName, MAX_COLS, MAX_ROWS, type Rect } from "../engine/address";
import type { Calc } from "../engine/calc";
import { formatValue } from "../engine/format";
import { toText } from "../engine/values";
import { cellId } from "../engine/address";
import { toCsv } from "../model/csv";
import { usedExtent } from "../model/ops";
import type { State } from "../model/types";

/** The values of a tab as text rows, ready for CSV. Dates are shown as dates; other numbers stay plain. */
export function tabRows(state: State, calc: Calc, tabId: string, selection?: Rect): string[][] {
	const cells = state.data.get(tabId);
	if (!cells) return [];
	const { rows, cols } = usedExtent(cells);
	const out: string[][] = [];
	const endRow = Math.min(rows, MAX_ROWS, selection ? selection.r2 + 1 : MAX_ROWS);
	const endColumn = Math.min(cols, MAX_COLS, selection ? selection.c2 + 1 : MAX_COLS);
	for (let r = selection?.r1 ?? 0; r < endRow; r += 1) {
		const line: string[] = [];
		for (let c = selection?.c1 ?? 0; c < endColumn; c += 1) {
			const cell = cells.get(cellId(r, c));
			const value = calc.get(tabId, r, c);
			line.push(cell?.n === "date" ? formatValue(value, { fmt: "date" }).text : toText(value));
		}
		out.push(line);
	}
	return out;
}

export function download(name: string, text: string, type = "text/csv;charset=utf-8") {
	const url = URL.createObjectURL(new Blob(["﻿" + text], { type }));
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadBytes(name: string, bytes: Uint8Array, type: string) {
	const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportXlsx(state: State, calc: Calc, title: string) {
	const { writeXlsx } = await import("../formats/xlsx");
	downloadBytes(title.replace(/[\\/:*?"<>|]/g, "_") + ".xlsx", await writeXlsx(state, calc), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}

export async function exportOds(state: State, title: string) {
	const { ODS_MIME, writeOdsValues } = await import("../formats/ods-export");
	downloadBytes(title.replace(/[\\/:*?"<>|]/g, "_") + ".ods", await writeOdsValues(state), ODS_MIME);
}

export function exportCsv(state: State, calc: Calc, tabId: string, title: string, delimiter = ",") {
	const tab = state.doc.tabs.find((item) => item.id === tabId);
	download((title + " - " + (tab?.name ?? "Sheet")).replace(/[\\/:*?"<>|]/g, "_") + (delimiter === "\t" ? ".tsv" : ".csv"), toCsv(tabRows(state, calc, tabId), delimiter), delimiter === "\t" ? "text/tab-separated-values;charset=utf-8" : "text/csv;charset=utf-8");
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

export function exportHtml(state: State, calc: Calc, tabId: string, title: string) {
	const name = state.doc.tabs.find((tab) => tab.id === tabId)?.name ?? "Sheet";
	const header = tabRows(state, calc, tabId);
	const columns = header[0]?.map((_, index) => `<th scope="col">${colName(index)}</th>`).join("") ?? "";
	const rows = header.map((row, index) => `<tr><th scope="row">${index + 1}</th>${row.map((value) => `<td>${escapeHtml(value)}</td>`).join("")}</tr>`).join("");
	const filename = `${title} - ${name}`.replace(/[\\/:*?"<>|]/g, "_");
	download(`${filename}.html`, `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body><table><caption>${escapeHtml(name)}</caption><thead><tr><td></td>${columns}</tr></thead><tbody>${rows}</tbody></table></body></html>`, "text/html;charset=utf-8");
}

/** Prints a tab through the browser's print dialog, in a hidden frame so the editor is untouched. */
export function printTab(state: State, calc: Calc, tabId: string, title: string, selection?: Rect) {
	const rows = tabRows(state, calc, tabId, selection);
	const firstColumn = selection?.c1 ?? 0;
	const firstRow = selection?.r1 ?? 0;
	const frame = document.createElement("iframe");
	frame.setAttribute("aria-hidden", "true");
	frame.className = "hidden";
	document.body.appendChild(frame);
	const doc = frame.contentDocument!;
	const head = rows[0]?.map((_, c) => "<th>" + colName(firstColumn + c) + "</th>").join("") ?? "";
	doc.open();
	doc.write("<!doctype html><title>" + escapeHtml(title) + "</title><style>body{font:12px sans-serif}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:2px 6px;text-align:left}th{background:#eee}</style><table><thead><tr><th></th>" + head + "</tr></thead><tbody>" + rows.map((row, r) => "<tr><th>" + (firstRow + r + 1) + "</th>" + row.map((value) => "<td>" + escapeHtml(value) + "</td>").join("") + "</tr>").join("") + "</tbody></table>");
	doc.close();
	frame.contentWindow!.focus();
	frame.contentWindow!.print();
	setTimeout(() => frame.remove(), 2000);
}
