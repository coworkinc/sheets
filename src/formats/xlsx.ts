import { colIndex, colName, MAX_COLS, MAX_ROWS, parseRect, type Rect } from "../engine/address";
import { shiftFormula } from "../engine/parser";
import type { Calc } from "../engine/calc";
import type { NumFmt } from "../engine/format";
import { mergedStyle } from "../model/edit";
import { isArrayFormula } from "../model/state";
import { usedExtent } from "../model/ops";
import { cellId } from "../engine/address";
import { sheetLink } from "../model/links";
import type { State, Style } from "../model/types";
import { isError, toText } from "../engine/values";
import { stateFromFile, type FileBook, type FileCell, type FileTab } from "./model";
import { CODES, numFmtFor } from "./numfmt";
import { escapeXml, kid, kids, parseXml, textOf, type XNode } from "./xml";
import { FormatError, readZip, writeZip } from "./zip";
import { readXlsxBorder, readXlsxColour, writeXlsxBorder, xlsxColour } from "./xlsx-formatting";

const text = (files: Map<string, Uint8Array>, name: string) => {
	const data = files.get(name);
	return data ? new TextDecoder().decode(data) : undefined;
};

function resolveTarget(base: string, target: string) {
	if (target.startsWith("/")) return target.slice(1);
	const parts = base.split("/").slice(0, -1);
	for (const piece of target.split("/")) {
		if (piece === "..") parts.pop();
		else if (piece !== ".") parts.push(piece);
	}
	return parts.join("/");
}

type Xf = { fmt: ReturnType<typeof numFmtFor>; style: Style };

function readStyles(root: XNode | undefined): Xf[] {
	if (!root) return [];
	const codes = new Map<number, string>();
	for (const item of kids(kid(root, "numFmts"), "numFmt")) codes.set(Number(item.a.numFmtId), item.a.formatCode ?? "");
	const fonts = kids(kid(root, "fonts"), "font").map((font) => ({ b: !!kid(font, "b") && kid(font, "b")!.a.val !== "0", i: !!kid(font, "i") && kid(font, "i")!.a.val !== "0", u: !!kid(font, "u") && kid(font, "u")!.a.val !== "none", c: readXlsxColour(kid(font, "color")?.a.rgb, "text") }));
	const fills = kids(kid(root, "fills"), "fill").map((fill) => {
		const pattern = kid(fill, "patternFill");
		return pattern && pattern.a.patternType === "solid" ? readXlsxColour(kid(pattern, "fgColor")?.a.rgb, "fill") : undefined;
	});
	const borders = kids(kid(root, "borders"), "border").map(readXlsxBorder);
	return kids(kid(root, "cellXfs"), "xf").map((xf) => {
		const id = Number(xf.a.numFmtId ?? 0);
		const style: Style = {};
		const font = fonts[Number(xf.a.fontId ?? 0)];
		if (font?.b) style.b = 1;
		if (font?.i) style.i = 1;
		if (font?.u) style.u = 1;
		if (font?.c && font.c !== "muted") style.c = font.c;
		const fill = fills[Number(xf.a.fillId ?? 0)];
		if (fill) style.bg = fill;
		const border = borders[Number(xf.a.borderId ?? 0)];
		if (border) style.edges = border;
		const align = kid(xf, "alignment");
		if (align?.a.horizontal === "center") style.a = "c";
		else if (align?.a.horizontal === "right") style.a = "r";
		else if (align?.a.horizontal === "left") style.a = "l";
		if (align?.a.wrapText === "1" || align?.a.wrapText === "true") style.w = 1;
		const rotation = Number(align?.a.textRotation);
		if (rotation === 255) style.rot = "stack";
		else if (Number.isInteger(rotation) && rotation > 0 && rotation <= 180) style.rot = rotation > 90 ? 90 - rotation : rotation;
		return { fmt: numFmtFor(id, codes.get(id)), style };
	});
}

function readShared(root: XNode | undefined): string[] {
	return kids(root, "si").map((si) => {
		const plain = kid(si, "t");
		if (plain) return textOf(plain);
		return kids(si, "r").map((run) => textOf(kid(run, "t"))).join("");
	});
}

const ERRORS = new Set(["#N/A", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#NULL!"]);

function cellRef(ref: string | undefined) {
	const match = /^([A-Z]{1,3})(\d+)$/i.exec(ref ?? "");
	return match ? { r: Number(match[2]) - 1, c: colIndex(match[1]) } : null;
}

function readSheet(root: XNode, name: string, shared: string[], xfs: Xf[], date1904: boolean): FileTab {
	const tab: FileTab = { name, cells: [], merges: [], colW: {} };
	const data = kid(root, "sheetData");
	const masters = new Map<string, { f: string; r: number; c: number }>();
	for (const row of kids(data, "row")) {
		let nextC = 0;
		const rowIndex = row.a.r ? Number(row.a.r) - 1 : -1;
		for (const cell of kids(row, "c")) {
			const at = cellRef(cell.a.r) ?? { r: rowIndex, c: nextC };
			nextC = at.c + 1;
			if (at.r < 0) continue;
			const xf = xfs[Number(cell.a.s ?? 0)];
			const kind = cell.a.t ?? "n";
			const raw = kid(cell, "v");
			const formula = kid(cell, "f");
			const out: FileCell = { r: at.r, c: at.c, v: null };
			if (xf?.fmt && xf.fmt !== "general") out.fmt = xf.fmt;
			if (xf && Object.keys(xf.style).length) out.style = xf.style;
			const value = raw ? raw.t : "";
			if (kind === "s") out.v = shared[Number(value)] ?? "";
			else if (kind === "str") out.v = value;
			else if (kind === "inlineStr") out.v = textOf(kid(cell, "is"));
			else if (kind === "b") out.v = value === "1";
			else if (kind === "e") {
				out.v = null;
				out.err = ERRORS.has(value) ? value : "#VALUE!";
			} else if (kind === "d") {
				const parsed = Date.parse(value);
				out.v = Number.isNaN(parsed) ? value : Math.round(parsed / 86_400_000) + 25_569;
				out.fmt = "date";
			} else if (value !== "") {
				const number = Number(value);
				out.v = Number.isFinite(number) ? (date1904 && (out.fmt === "date" || out.fmt === "datetime") ? number + 1462 : number) : value;
			}
			if (formula) {
				let body = formula.t.trim();
				if (formula.a.t === "shared" && formula.a.si !== undefined) {
					if (body) masters.set(formula.a.si, { f: body, r: at.r, c: at.c });
					else {
						const master = masters.get(formula.a.si);
						if (master) body = shiftFormula("=" + master.f, at.r - master.r, at.c - master.c).slice(1);
					}
				}
				if (body) out.f = body.replace(/_xlfn\.|_xlws\./g, "");
				if (formula.a.t === "array" && body) out.f = body.replace(/_xlfn\.|_xlws\./g, "");
			}
			if (out.v !== null || out.f !== undefined || out.err !== undefined || out.fmt || out.style) tab.cells.push(out);
		}
	}
	for (const col of kids(kid(root, "cols"), "col")) {
		const width = Number(col.a.width);
		if (!Number.isFinite(width) || col.a.hidden === "1") continue;
		for (let c = Number(col.a.min) - 1; c <= Math.min(Number(col.a.max) - 1, MAX_COLS - 1); c += 1) if (c >= 0) tab.colW[c] = Math.round(width * 7 + 5);
	}
	for (const merge of kids(kid(root, "mergeCells"), "mergeCell")) {
		const rect = parseRect(merge.a.ref ?? "");
		if (rect) tab.merges.push(rect);
	}
	const pane = kid(kid(kid(root, "sheetViews"), "sheetView"), "pane");
	if (pane && (pane.a.state === "frozen" || pane.a.state === "frozenSplit")) {
		tab.frozenR = Number(pane.a.ySplit ?? 0) || undefined;
		tab.frozenC = Number(pane.a.xSplit ?? 0) || undefined;
	}
	return tab;
}

/** Reads an .xlsx workbook: values, formulas, number formats, bold/italic/fill, merged cells, widths and frozen panes. */
export async function readXlsx(bytes: Uint8Array): Promise<FileBook> {
	const files = await readZip(bytes);
	const workbookXml = text(files, "xl/workbook.xml");
	if (!workbookXml) throw new FormatError("This does not look like an Excel file.");
	const workbook = parseXml(workbookXml);
	const rels = new Map<string, string>();
	const relsXml = text(files, "xl/_rels/workbook.xml.rels");
	if (relsXml) for (const rel of kids(parseXml(relsXml), "Relationship")) rels.set(rel.a.Id, resolveTarget("xl/workbook.xml", rel.a.Target ?? ""));
	const sharedXml = text(files, "xl/sharedStrings.xml");
	const shared = sharedXml ? readShared(parseXml(sharedXml)) : [];
	const stylesXml = text(files, "xl/styles.xml");
	const xfs = readStyles(stylesXml ? parseXml(stylesXml) : undefined);
	const date1904 = kid(workbook, "workbookPr")?.a.date1904 === "1" || kid(workbook, "workbookPr")?.a.date1904 === "true";
	const book: FileBook = { tabs: [], notes: [] };
	for (const sheet of kids(kid(workbook, "sheets"), "sheet")) {
		const target = rels.get(sheet.a.id ?? "") ?? rels.get(sheet.a["r:id"] ?? "");
		const xml = target ? text(files, target) : undefined;
		if (!xml || !target) continue;
		const root = parseXml(xml);
		const tab = readSheet(root, sheet.a.name ?? "Sheet", shared, xfs, date1904);
		const linkNodes = kids(kid(root, "hyperlinks"), "hyperlink");
		if (linkNodes.length) {
			const slash = target.lastIndexOf("/");
			const relsXml = text(files, target.slice(0, slash + 1) + "_rels/" + target.slice(slash + 1) + ".rels");
			const targets = new Map<string, string>();
			if (relsXml) for (const relation of kids(parseXml(relsXml), "Relationship")) {
				if (relation.a.TargetMode !== "External" || !relation.a.Type?.endsWith("/hyperlink")) continue;
				const href = sheetLink(relation.a.Target);
				if (href) targets.set(relation.a.Id, href);
			}
			const byAddress = new Map(tab.cells.map((cell) => [colName(cell.c) + (cell.r + 1), cell]));
			for (const node of linkNodes) {
				const href = targets.get(node.a.id ?? node.a["r:id"]);
				const cell = byAddress.get(node.a.ref);
				if (href && cell) cell.link = href;
			}
		}
		if (sheet.a.state === "hidden" || sheet.a.state === "veryHidden") tab.hidden = true;
		book.tabs.push(tab);
	}
	if (!book.tabs.length) throw new FormatError("This file has no sheets.");
	if ([...files.keys()].some((name) => name.startsWith("xl/charts/"))) book.notes.push("Charts in the file were not imported.");
	if ([...files.keys()].some((name) => name.includes("pivotTable"))) book.notes.push("Pivot tables were imported as their current values.");
	if ([...files.keys()].some((name) => name === "xl/vbaProject.bin")) book.notes.push("Macros were left out.");
	return book;
}

const XLFN = /\b(XLOOKUP|IFS|IFNA|TEXTJOIN|CONCAT|SWITCH|MAXIFS|MINIFS)\(/g;

/** Writes a workbook as .xlsx: formulas with their results, formats, styles, merged cells, widths and frozen panes. Charts are not written. */
export async function writeXlsx(state: State, calc: Calc): Promise<Uint8Array> {
	const stringsList: string[] = [];
	const stringIndex = new Map<string, number>();
	const sst = (value: string) => {
		let index = stringIndex.get(value);
		if (index === undefined) {
			index = stringsList.length;
			stringsList.push(value);
			stringIndex.set(value, index);
		}
		return index;
	};
	const fonts: string[] = ['<font><sz val="11"/><name val="Calibri"/></font>'];
	const fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
	const borders = [writeXlsxBorder(undefined)];
	const numFmts = new Map<string, number>();
	const xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
	const xfIndex = new Map<string, number>();
	const fontIndex = new Map<string, number>();
	const fillIndex = new Map<string, number>();
	const borderIndex = new Map(borders.map((border, index) => [border, index]));
	const xfFor = (fmt: NumFmt | undefined, style: Style | undefined) => {
		if ((!fmt || fmt === "general") && (!style || !Object.keys(style).length)) return 0;
		const key = JSON.stringify([fmt, style]);
		const found = xfIndex.get(key);
		if (found !== undefined) return found;
		let fontId = 0;
		if (style && (style.b || style.i || style.u || style.c)) {
			const fontKey = JSON.stringify([style.b, style.i, style.u, style.c]);
			fontId = fontIndex.get(fontKey) ?? fonts.length;
			if (!fontIndex.has(fontKey)) {
				fontIndex.set(fontKey, fontId);
				fonts.push("<font>" + (style.b ? "<b/>" : "") + (style.i ? "<i/>" : "") + (style.u ? "<u/>" : "") + '<sz val="11"/>' + (style.c ? `<color rgb="FF${xlsxColour(style.c, "text")}"/>` : "") + '<name val="Calibri"/></font>');
			}
		}
		let fillId = 0;
		if (style?.bg) {
			fillId = fillIndex.get(style.bg) ?? fills.length;
			if (!fillIndex.has(style.bg)) {
				fillIndex.set(style.bg, fillId);
				fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="FF${xlsxColour(style.bg, "fill")}"/><bgColor indexed="64"/></patternFill></fill>`);
			}
		}
		let borderId = 0;
		if (style?.edges) {
			const border = writeXlsxBorder(style.edges);
			borderId = borderIndex.get(border) ?? borders.length;
			if (!borderIndex.has(border)) {
				borderIndex.set(border, borderId);
				borders.push(border);
			}
		}
		let numId = 0;
		if (fmt && fmt !== "general") {
			const code = CODES[fmt] ?? "General";
			numId = numFmts.get(code) ?? 164 + numFmts.size;
			numFmts.set(code, numId);
		}
		const angle = style?.rot === "stack" ? 255 : style?.rot && style.rot < 0 ? 90 - style.rot : style?.rot;
		const align = style && (style.a || style.w || angle) ? `<alignment${style.a ? ` horizontal="${{ l: "left", c: "center", r: "right" }[style.a]}"` : ""}${style.w ? ' wrapText="1"' : ""}${angle ? ` textRotation="${angle}"` : ""}/>` : "";
		xfs.push(`<xf numFmtId="${numId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${numId ? ' applyNumberFormat="1"' : ""}${fontId ? ' applyFont="1"' : ""}${fillId ? ' applyFill="1"' : ""}${borderId ? ' applyBorder="1"' : ""}${align ? ' applyAlignment="1">' + align + "</xf>" : "/>"}`);
		xfIndex.set(key, xfs.length - 1);
		return xfs.length - 1;
	};

	const sheets: string[] = [];
	const sheetLinkParts: [string, string][] = [];
	for (const tab of state.doc.tabs) {
		const cells = state.data.get(tab.id) ?? new Map();
		const { rows, cols } = usedExtent(cells);
		let extentRows = rows;
		let extentCols = cols;
		const arrays = new Set<number>();
		for (const [id, cell] of cells) if (isArrayFormula(cell.i, state.doc.namedFunctions)) arrays.add(id);
		// A spilled block is written as plain values below its formula's cell.
		if (arrays.size) {
			for (let r = 0; r < MAX_ROWS && r < extentRows + 500; r += 1) for (let c = 0; c < Math.min(MAX_COLS, extentCols + 50); c += 1) {
				if (calc.get(tab.id, r, c) !== null) {
					extentRows = Math.max(extentRows, r + 1);
					extentCols = Math.max(extentCols, c + 1);
				}
			}
		}
		const body: string[] = [];
		const hyperlinks: string[] = [];
		const linkRels: string[] = [];
		for (let r = 0; r < extentRows; r += 1) {
			const line: string[] = [];
			for (let c = 0; c < extentCols; c += 1) {
				const cell = cells.get(cellId(r, c));
				const value = calc.get(tab.id, r, c);
				if (!cell && value === null) continue;
				const ref = colName(c) + (r + 1);
				const href = sheetLink(cell?.link);
				if (href && cell?.i !== undefined) {
					const id = "rId" + (linkRels.length + 1);
					hyperlinks.push(`<hyperlink ref="${ref}" r:id="${id}"/>`);
					linkRels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(href)}" TargetMode="External"/>`);
				}
				const style = xfFor(cell?.n, mergedStyle(tab.style, cell?.s));
				const attr = style ? ` s="${style}"` : "";
				const formula = cell?.i?.startsWith("=") && !isArrayFormula(cell.i, state.doc.namedFunctions) ? "<f>" + escapeXml(cell.i.slice(1).replace(XLFN, "_xlfn.$1(")) + "</f>" : "";
				if (isError(value)) line.push(`<c r="${ref}"${attr} t="e">${formula}<v>${escapeXml(value.code === "#CIRC!" || value.code === "#ERROR!" || value.code === "#SPILL!" ? "#VALUE!" : value.code)}</v></c>`);
				else if (typeof value === "number") line.push(`<c r="${ref}"${attr}>${formula}<v>${Number.isFinite(value) ? value : 0}</v></c>`);
				else if (typeof value === "boolean") line.push(`<c r="${ref}"${attr} t="b">${formula}<v>${value ? 1 : 0}</v></c>`);
				else if (value === null) line.push(cell ? `<c r="${ref}"${attr}/>` : "");
				else if (formula) line.push(`<c r="${ref}"${attr} t="str">${formula}<v>${escapeXml(toText(value))}</v></c>`);
				else line.push(`<c r="${ref}"${attr} t="s"><v>${sst(toText(value))}</v></c>`);
			}
			if (line.some(Boolean)) body.push(`<row r="${r + 1}">${line.join("")}</row>`);
		}
		const widths = Object.entries(tab.colW ?? {}).map(([col, width]) => `<col min="${Number(col) + 1}" max="${Number(col) + 1}" width="${Math.max(1, (width - 5) / 7).toFixed(2)}" customWidth="1"/>`).join("");
		const merges = (tab.merges ?? []).map((merge) => `<mergeCell ref="${colName(merge.rect.c1)}${merge.rect.r1 + 1}:${colName(merge.rect.c2)}${merge.rect.r2 + 1}"/>`).join("");
		const frozen = tab.frozenR || tab.frozenC ? `<sheetViews><sheetView workbookViewId="0"><pane${tab.frozenC ? ` xSplit="${tab.frozenC}"` : ""}${tab.frozenR ? ` ySplit="${tab.frozenR}"` : ""} topLeftCell="${colName(tab.frozenC ?? 0)}${(tab.frozenR ?? 0) + 1}" activePane="${tab.frozenR && tab.frozenC ? "bottomRight" : tab.frozenR ? "bottomLeft" : "topRight"}" state="frozen"/></sheetView></sheetViews>` : "";
		if (linkRels.length) sheetLinkParts.push([`xl/worksheets/_rels/sheet${sheets.length + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${linkRels.join("")}</Relationships>`]);
		sheets.push(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${frozen}${widths ? `<cols>${widths}</cols>` : ""}<sheetData>${body.join("")}</sheetData>${merges ? `<mergeCells count="${(tab.merges ?? []).length}">${merges}</mergeCells>` : ""}${hyperlinks.length ? `<hyperlinks>${hyperlinks.join("")}</hyperlinks>` : ""}</worksheet>`);
	}
	const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
	const entries: [string, string][] = [
		["[Content_Types].xml", `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`],
		["_rels/.rels", `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
		["xl/workbook.xml", `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${state.doc.tabs.map((tab, i) => `<sheet name="${escapeXml(tab.name)}" sheetId="${i + 1}"${tab.hidden ? ' state="hidden"' : ""} r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
		["xl/_rels/workbook.xml.rels", `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${sheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`],
		["xl/styles.xml", `${head}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts.size ? `<numFmts count="${numFmts.size}">${[...numFmts].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${escapeXml(code)}"/>`).join("")}</numFmts>` : ""}<fonts count="${fonts.length}">${fonts.join("")}</fonts><fills count="${fills.length}">${fills.join("")}</fills><borders count="${borders.length}">${borders.join("")}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
		["xl/sharedStrings.xml", `${head}<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${stringsList.length}" uniqueCount="${stringsList.length}">${stringsList.map((value) => `<si><t xml:space="preserve">${escapeXml(value)}</t></si>`).join("")}</sst>`],
		...sheets.map((xml, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, xml]),
		...sheetLinkParts,
	];
	return writeZip(entries);
}

export const xlsxToState = async (bytes: Uint8Array) => stateFromFile(await readXlsx(bytes));
export type { Rect };
