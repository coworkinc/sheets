import { MAX_COLS, MAX_ROWS } from "../engine/address";
import { stateFromFile, type FileBook, type FileCell, type FileTab } from "./model";
import { kid, kids, parseXml, textOf, type XNode } from "./xml";
import { FormatError, readZip } from "./zip";

/** Reads an OpenDocument spreadsheet (.ods) as LibreOffice and Google Sheets export it. */
export async function readOds(bytes: Uint8Array): Promise<FileBook> {
	const files = await readZip(bytes);
	const content = files.get("content.xml");
	if (!content) throw new FormatError("Sheets could not read this OpenDocument file.");
	const root = parseXml(content);
	const body = kid(kid(root, "body"), "spreadsheet");
	const book: FileBook = { tabs: [], notes: [] };
	const hiddenStyles = new Set(kids(kid(root, "automatic-styles"), "style").filter((style) => kid(style, "table-properties")?.a.display === "false").map((style) => style.a.name));
	for (const table of kids(body, "table")) {
		const tab: FileTab = { name: table.a.name ?? "Sheet", cells: [], merges: [], colW: {} };
		if (hiddenStyles.has(table.a["style-name"])) tab.hidden = true;
		let row = 0;
		const walk = (parent: XNode, visit: (node: XNode) => void) => {
			for (const child of parent.c) {
				if (child.n === "table-row-group" || child.n === "table-header-rows") walk(child, visit);
				else visit(child);
			}
		};
		walk(table, (node) => {
			if (node.n !== "table-row") return;
			const repeat = Math.min(Number(node.a["number-rows-repeated"] ?? 1), MAX_ROWS);
			let col = 0;
			const line: FileCell[] = [];
			for (const cell of node.c) {
				if (cell.n !== "table-cell" && cell.n !== "covered-table-cell") continue;
				const times = Number(cell.a["number-columns-repeated"] ?? 1);
				const kind = cell.a["value-type"];
				const formula = cell.a.formula;
				let out: FileCell | null = (() => {
					if (cell.n === "covered-table-cell") return null;
					const label = kids(cell, "p").map((p) => textOf(p)).join("\n");
					if (kind === "float" || kind === "currency" || kind === "percentage") return { r: row, c: col, v: Number(cell.a.value), fmt: kind === "percentage" ? "percent" : kind === "currency" ? "currency" : undefined } as FileCell;
					if (kind === "date") {
						const parsed = Date.parse((cell.a["date-value"] ?? "").slice(0, 10));
						return { r: row, c: col, v: Number.isNaN(parsed) ? label : Math.round(parsed / 86_400_000) + 25_569, fmt: "date" } as FileCell;
					}
					if (kind === "boolean") return { r: row, c: col, v: cell.a["boolean-value"] === "true" };
					if (kind === "string") return { r: row, c: col, v: cell.a["string-value"] ?? label };
					return label ? { r: row, c: col, v: label } : null;
				})();
				const note = kids(kid(cell, "annotation"), "p").map((item) => textOf(item)).join("\n").trim();
				if (note && cell.n === "table-cell") out = { ...(out ?? { r: row, c: col, v: null }), note };
				if (out && formula) {
					const body = formula.replace(/^of:=?/, "").replace(/\[\.?([A-Z]+\$?\d+)(?::\.?([A-Z]+\$?\d+))?\]/g, (_all, a: string, b?: string) => (b ? `${a}:${b}` : a)).replace(/;/g, ",");
					if (/^[A-Z0-9_.+\-*/^&<>=(),:"$ %]+$/i.test(body)) out.f = body;
				}
				const spanC = Number(cell.a["number-columns-spanned"] ?? 1);
				const spanR = Number(cell.a["number-rows-spanned"] ?? 1);
				if (spanC > 1 || spanR > 1) tab.merges.push({ r1: row, c1: col, r2: row + spanR - 1, c2: col + spanC - 1 });
				if (out && times === 1 && col < MAX_COLS) line.push(out);
				else if (out) for (let i = 0; i < Math.min(times, MAX_COLS - col); i += 1) line.push({ ...out, c: col + i });
				col += times;
				if (col > MAX_COLS * 4) break;
			}
			if (line.length) for (let i = 0; i < Math.min(repeat, 1000); i += 1) for (const cell of line) tab.cells.push({ ...cell, r: row + i });
			row += repeat;
		});
		book.tabs.push(tab);
	}
	if (!book.tabs.length) throw new FormatError("This file has no sheets.");
	return book;
}

export const odsToState = async (bytes: Uint8Array) => stateFromFile(await readOds(bytes));
