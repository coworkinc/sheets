import { cellCol, cellId, cellRow } from "../engine/address";
import { formatValue } from "../engine/format";
import { toText, type V } from "../engine/values";
import { createEngine, isArrayFormula } from "../model/state";
import type { Cell, State } from "../model/types";
import { escapeXml } from "./xml";
import { writeZip } from "./zip";

export const ODS_MIME = "application/vnd.oasis.opendocument.spreadsheet";
const XML = '<?xml version="1.0" encoding="UTF-8"?>';

function paragraphs(value: string) {
	return value.split(/\r\n|\n|\r/).map((line) => `<text:p>${escapeXml(line)}</text:p>`).join("");
}

function valueCell(value: V, cell: Cell | undefined, currency: string) {
	const annotation = cell?.note ? `<office:annotation>${paragraphs(cell.note)}</office:annotation>` : "";
	if (value === null) return annotation ? `<table:table-cell>${annotation}</table:table-cell>` : "";
	const display = formatValue(value, { fmt: cell?.n, decimals: cell?.d, currency }).text;
	let attributes: string;
	if (typeof value === "boolean") attributes = `office:value-type="boolean" office:boolean-value="${value}"`;
	else if (typeof value === "number" && Number.isFinite(value) && cell?.n !== "text") {
		if (cell?.n === "date" && /^\d{4}-\d\d-\d\d$/.test(display)) attributes = `office:value-type="date" office:date-value="${display}"`;
		else if (cell?.n === "percent") attributes = `office:value-type="percentage" office:value="${value}"`;
		else if (cell?.n === "currency" || cell?.n === "currencyRounded") attributes = `office:value-type="currency" office:currency="${escapeXml(currency)}" office:value="${value}"`;
		else attributes = `office:value-type="float" office:value="${value}"`;
	} else {
		const text = typeof value === "number" ? display : toText(value);
		attributes = `office:value-type="string" office:string-value="${escapeXml(text).replace(/\t/g, "&#9;").replace(/\n/g, "&#10;").replace(/\r/g, "&#13;")}"`;
	}
	return `<table:table-cell ${attributes}>${annotation}${paragraphs(display)}</table:table-cell>`;
}

function blankCells(count: number) {
	return count > 1 ? `<table:table-cell table:number-columns-repeated="${count}"/>` : count === 1 ? "<table:table-cell/>" : "";
}

/** Exports a snapshot of calculated values, including the results of spill formulas. */
export async function writeOdsValues(state: State): Promise<Uint8Array> {
	const { host, calc } = createEngine(state);
	const currency = state.doc.currency ?? "USD";
	const arrayTabs = new Set<string>();
	for (const [id, cells] of state.data) for (const [key, cell] of cells) {
		if (!isArrayFormula(cell.i, state.doc.namedFunctions)) continue;
		arrayTabs.add(id);
		calc.get(id, cellRow(key), cellCol(key));
	}
	const tables = state.doc.tabs.map((tab) => {
		const cells = state.data.get(tab.id)!;
		const entries = new Map<number, string>();
		for (const [id, cell] of cells) {
			const entry = valueCell(calc.get(tab.id, cellRow(id), cellCol(id)), cell, currency);
			if (entry) entries.set(id, entry);
		}
		if (arrayTabs.has(tab.id)) {
			const { rows, cols } = host.extent(tab.id);
			for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) {
				const id = cellId(r, c);
				if (entries.has(id)) continue;
				const entry = valueCell(calc.get(tab.id, r, c), cells.get(id), currency);
				if (entry) entries.set(id, entry);
			}
		}
		const rows: string[] = [];
		let row = -1;
		let column = -1;
		for (const [id, entry] of [...entries].sort(([left], [right]) => left - right)) {
			const r = cellRow(id);
			const c = cellCol(id);
			if (r !== row) {
				if (row >= 0) rows.push("</table:table-row>");
				if (r - row > 1) rows.push(`<table:table-row table:number-rows-repeated="${r - row - 1}"><table:table-cell/></table:table-row>`);
				rows.push("<table:table-row>");
				row = r;
				column = -1;
			}
			rows.push(blankCells(c - column - 1), entry);
			column = c;
		}
		if (row >= 0) rows.push("</table:table-row>");
		else rows.push("<table:table-row><table:table-cell/></table:table-row>");
		return `<table:table table:name="${escapeXml(tab.name)}"${tab.hidden ? ' table:style-name="hiddenSheet"' : ""}>${rows.join("")}</table:table>`;
	});
	const styles = '<office:automatic-styles><style:style style:name="hiddenSheet" style:family="table"><style:table-properties table:display="false"/></style:style></office:automatic-styles>';
	const content = `${XML}<office:document-content office:version="1.3" xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0">${styles}<office:body><office:spreadsheet>${tables.join("")}</office:spreadsheet></office:body></office:document-content>`;
	const manifest = `${XML}<manifest:manifest manifest:version="1.3" xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="${ODS_MIME}" manifest:version="1.3"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`;
	return writeZip([["mimetype", ODS_MIME], ["content.xml", content], ["META-INF/manifest.xml", manifest]], new Set(["mimetype"]));
}
