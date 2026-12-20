import { parseCsv } from "../model/csv";
import { stateFromRows } from "../server/templates";
import type { State } from "../model/types";
import { stateFromFile } from "./model";
import { readOds } from "./ods";
import { readXls } from "./xls";
import { readXlsx } from "./xlsx";
import { readNumbers } from "./numbers";
import { FormatError, readZip } from "./zip";

export { FormatError } from "./zip";
export { writeXlsx } from "./xlsx";

export type Imported = { state: State; notes: string[]; kind: string };
export const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

export { IMPORT_ACCEPT } from "./accept";

/** The id of a Google Sheets document named by a link, or null. */
export function googleSheetId(text: string): string | null {
	const match = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})/.exec(text.trim());
	return match ? match[1] : null;
}

function decodeText(bytes: Uint8Array): string {
	if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
	if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch {
		return new TextDecoder("windows-1252").decode(bytes);
	}
}

/** Opens a file's bytes as a workbook. The format is found from the content, not the name. */
export async function importFile(bytes: Uint8Array, fileName: string): Promise<Imported> {
	if (bytes.length === 0) throw new FormatError("This file is empty.");
	if (bytes.length > MAX_IMPORT_BYTES) throw new FormatError("This file is larger than 25 MB.");
	const title = fileName.replace(/\.[^.]+$/, "");
	if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
		const names = [...(await readZip(bytes)).keys()];
		if (names.includes("xl/workbook.xml")) {
			return { ...stateFromFile(await readXlsx(bytes)), kind: "xlsx" };
		}
		if (names.includes("content.xml")) return { ...stateFromFile(await readOds(bytes)), kind: "ods" };
		if (names.some((name) => name.startsWith("Index/") && name.endsWith(".iwa"))) return { ...stateFromFile(await readNumbers(bytes)), kind: "numbers" };
		throw new FormatError("Sheets could not open this ZIP file.");
	}
	if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return { ...stateFromFile(readXls(bytes)), kind: "xls" };
	if (/\.numbers$/i.test(fileName)) throw new FormatError("This Numbers file could not be read. In Numbers choose File → Export To → CSV or Excel.");
	const text = decodeText(bytes);
	if (/^\s*</.test(text) && /<(html|table)\b/i.test(text)) throw new FormatError("This file looks like a web page. Try a file Sheets can open.");
	if (/^\s*\{/.test(text) && /"(doc_id|url)"/.test(text)) throw new FormatError("This is a link to a Google Sheet, not the sheet itself. Paste the sheet's link instead, or download it from Google Sheets as .xlsx.");
	const rows = parseCsv(text, /\.tsv$/i.test(fileName) ? "\t" : undefined);
	if (!rows.length) throw new FormatError("This file is empty.");
	const notes = rows.length > 20_000 || rows.some((row) => row.length > 200) ? ["Rows or columns past the limits of the grid were left out."] : [];
	return { state: stateFromRows(rows.slice(0, 20_000).map((row) => row.slice(0, 200)), title), notes, kind: /\.tsv$/i.test(fileName) ? "tsv" : "csv" };
}
