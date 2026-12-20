import { colName, MAX_COLS, MAX_ROWS } from "../engine/address";
import type { Style } from "../model/types";
import { stateFromFile, type FileBook, type FileCell, type FileTab } from "./model";
import { numFmtFor } from "./numfmt";
import { FormatError } from "./zip";

/** Reads the legacy Excel binary format (.xls, BIFF8): values, number formats, bold/italic, merged cells and column widths. Formulas come in as their last calculated value. */

const FREE = 0xfffffffe;

function compound(bytes: Uint8Array): Map<string, Uint8Array> {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
	if (bytes.length < 512 || sig.some((byte, i) => bytes[i] !== byte)) throw new FormatError("This is not an Excel 97–2003 file.");
	const sectorSize = 1 << view.getUint16(30, true);
	const miniSize = 1 << view.getUint16(32, true);
	const cutoff = view.getUint32(56, true);
	const sectorAt = (index: number) => (index + 1) * sectorSize;
	const sector = (index: number) => {
		const start = sectorAt(index);
		if (start + sectorSize > bytes.length + sectorSize) throw new FormatError("This Excel file is damaged.");
		return bytes.subarray(start, Math.min(bytes.length, start + sectorSize));
	};
	const difat: number[] = [];
	for (let i = 0; i < 109; i += 1) difat.push(view.getUint32(76 + i * 4, true));
	let next = view.getUint32(68, true);
	for (let guard = 0; next < FREE && guard < 10_000; guard += 1) {
		const block = new DataView(sector(next).buffer, sector(next).byteOffset, sectorSize);
		for (let i = 0; i < sectorSize / 4 - 1; i += 1) difat.push(block.getUint32(i * 4, true));
		next = block.getUint32(sectorSize - 4, true);
	}
	const fat: number[] = [];
	for (const id of difat) {
		if (id >= FREE) continue;
		const block = sector(id);
		const dv = new DataView(block.buffer, block.byteOffset, block.byteLength);
		for (let i = 0; i + 4 <= block.length; i += 4) fat.push(dv.getUint32(i, true));
	}
	const chain = (start: number, table: number[]) => {
		const out: number[] = [];
		const seen = new Set<number>();
		for (let at = start; at < FREE && !seen.has(at) && out.length < 1_000_000; at = table[at] ?? FREE) {
			seen.add(at);
			out.push(at);
		}
		return out;
	};
	const read = (start: number, size: number) => {
		const parts = chain(start, fat).map(sector);
		const out = new Uint8Array(parts.length * sectorSize);
		parts.forEach((part, i) => out.set(part, i * sectorSize));
		return out.subarray(0, size);
	};
	const dirBytes = read(view.getUint32(48, true), chain(view.getUint32(48, true), fat).length * sectorSize);
	const dv = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
	const entries: { name: string; type: number; start: number; size: number }[] = [];
	for (let at = 0; at + 128 <= dirBytes.length; at += 128) {
		const length = dv.getUint16(at + 64, true);
		let name = "";
		for (let i = 0; i < Math.max(0, length / 2 - 1); i += 1) name += String.fromCharCode(dv.getUint16(at + i * 2, true));
		entries.push({ name, type: dirBytes[at + 66], start: dv.getUint32(at + 116, true), size: dv.getUint32(at + 120, true) });
	}
	const root = entries[0];
	let mini: Uint8Array | null = null;
	let miniFat: number[] | null = null;
	const readMini = (start: number, size: number) => {
		if (!mini) {
			mini = read(root.start, root.size);
			const raw = read(view.getUint32(60, true), view.getUint32(64, true) * sectorSize);
			const rv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
			miniFat = [];
			for (let i = 0; i + 4 <= raw.length; i += 4) miniFat.push(rv.getUint32(i, true));
		}
		const out = new Uint8Array(size);
		let written = 0;
		for (const id of chain(start, miniFat!)) {
			const piece = mini.subarray(id * miniSize, id * miniSize + miniSize);
			out.set(piece.subarray(0, Math.min(piece.length, size - written)), written);
			written += piece.length;
			if (written >= size) break;
		}
		return out;
	};
	const streams = new Map<string, Uint8Array>();
	for (const entry of entries) if (entry.type === 2) streams.set(entry.name, entry.size < cutoff ? readMini(entry.start, entry.size) : read(entry.start, entry.size));
	return streams;
}

type Rec = { id: number; at: number; data: Uint8Array; parts?: Uint8Array[] };

function records(stream: Uint8Array): Rec[] {
	const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
	const out: Rec[] = [];
	for (let at = 0; at + 4 <= stream.length;) {
		const id = view.getUint16(at, true);
		const size = view.getUint16(at + 2, true);
		if (at + 4 + size > stream.length) break;
		const data = stream.subarray(at + 4, at + 4 + size);
		if (id === 0x3c && out.length) {
			const last = out[out.length - 1];
			(last.parts ??= [last.data]).push(data);
		} else out.push({ id, at, data });
		at += 4 + size;
	}
	return out;
}

/** Reads text that may continue into later segments, where each continuation restarts with its own flag byte. */
class Segments {
	private part = 0;
	private pos = 0;
	constructor(private parts: Uint8Array[]) {}
	private move() {
		while (this.part < this.parts.length && this.pos >= this.parts[this.part].length) {
			this.part += 1;
			this.pos = 0;
		}
	}
	get done() {
		this.move();
		return this.part >= this.parts.length;
	}
	/** True when the next byte is the first of a continuation segment. */
	get atStart() {
		return this.pos === 0 && this.part > 0;
	}
	byte() {
		this.move();
		if (this.part >= this.parts.length) throw new FormatError("This Excel file is damaged.");
		return this.parts[this.part][this.pos++];
	}
	u16() {
		return this.byte() | (this.byte() << 8);
	}
	u32() {
		return (this.u16() | (this.u16() << 16)) >>> 0;
	}
	skip(count: number) {
		for (let i = 0; i < count; i += 1) this.byte();
	}
	chars(count: number, wide: boolean) {
		let out = "";
		for (let i = 0; i < count; i += 1) {
			this.move();
			if (this.atStart) wide = (this.byte() & 1) === 1;
			out += wide ? String.fromCharCode(this.u16()) : String.fromCharCode(this.byte());
		}
		return out;
	}
}

function sharedStrings(record: Rec): string[] {
	const reader = new Segments(record.parts ?? [record.data]);
	reader.skip(4);
	const unique = reader.u32();
	const out: string[] = [];
	for (let i = 0; i < unique && !reader.done; i += 1) {
		const count = reader.u16();
		const flags = reader.byte();
		const runs = flags & 8 ? reader.u16() : 0;
		const extra = flags & 4 ? reader.u32() : 0;
		out.push(reader.chars(count, (flags & 1) === 1));
		reader.skip(runs * 4 + extra);
	}
	return out;
}

function unicodeAt(data: Uint8Array, at: number, lengthBytes: 1 | 2): { text: string; end: number } {
	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	const count = lengthBytes === 1 ? data[at] : view.getUint16(at, true);
	const flags = data[at + lengthBytes];
	let pos = at + lengthBytes + 1;
	if (flags & 8) pos += 2;
	if (flags & 4) pos += 4;
	const wide = (flags & 1) === 1;
	let text = "";
	for (let i = 0; i < count && pos < data.length; i += 1) {
		text += wide ? String.fromCharCode(view.getUint16(pos, true)) : String.fromCharCode(data[pos]);
		pos += wide ? 2 : 1;
	}
	return { text, end: pos };
}

function rk(raw: number) {
	let value: number;
	if (raw & 2) value = raw >> 2;
	else {
		const buffer = new DataView(new ArrayBuffer(8));
		buffer.setUint32(4, (raw & 0xfffffffc) >>> 0, true);
		value = buffer.getFloat64(0, true);
	}
	return raw & 1 ? value / 100 : value;
}


const FUNC_NAMES: Record<number, [string, number]> = {
	0: ["COUNT", -1], 1: ["IF", -1], 2: ["ISNA", 1], 3: ["ISERROR", 1], 4: ["SUM", -1], 5: ["AVERAGE", -1], 6: ["MIN", -1], 7: ["MAX", -1], 8: ["ROW", -1], 9: ["COLUMN", -1], 10: ["NA", 0], 12: ["STDEV", -1],
	15: ["SIN", 1], 16: ["COS", 1], 17: ["TAN", 1], 18: ["ATAN", 1], 19: ["PI", 0], 20: ["SQRT", 1], 21: ["EXP", 1], 22: ["LN", 1], 23: ["LOG10", 1], 24: ["ABS", 1], 25: ["INT", 1], 26: ["SIGN", 1], 27: ["ROUND", 2],
	28: ["LOOKUP", -1], 29: ["INDEX", -1], 30: ["REPT", 2], 31: ["MID", 3], 32: ["LEN", 1], 33: ["VALUE", 1], 34: ["TRUE", 0], 35: ["FALSE", 0], 36: ["AND", -1], 37: ["OR", -1], 38: ["NOT", 1], 39: ["MOD", 2],
	48: ["TEXT", 2], 63: ["RAND", 0], 64: ["MATCH", -1], 65: ["DATE", 3], 67: ["DAY", 1], 68: ["MONTH", 1], 69: ["YEAR", 1], 70: ["WEEKDAY", -1], 74: ["NOW", 0], 76: ["ROWS", 1], 77: ["COLUMNS", 1], 82: ["SEARCH", -1], 83: ["TRANSPOSE", 1],
	97: ["ATAN2", 2], 98: ["ASIN", 1], 99: ["ACOS", 1], 100: ["CHOOSE", -1], 101: ["HLOOKUP", -1], 102: ["VLOOKUP", -1], 109: ["LOG", -1], 111: ["CHAR", 1], 112: ["LOWER", 1], 113: ["UPPER", 1], 114: ["PROPER", 1],
	115: ["LEFT", -1], 116: ["RIGHT", -1], 117: ["EXACT", 2], 118: ["TRIM", 1], 120: ["SUBSTITUTE", -1], 121: ["CODE", 1], 124: ["FIND", -1], 126: ["ISERR", 1], 127: ["ISTEXT", 1], 128: ["ISNUMBER", 1], 129: ["ISBLANK", 1],
	183: ["PRODUCT", -1], 184: ["FACT", 1], 197: ["TRUNC", -1], 198: ["ISLOGICAL", 1], 212: ["ROUNDUP", 2], 213: ["ROUNDDOWN", 2], 221: ["TODAY", 0], 227: ["MEDIAN", -1], 345: ["SUMIF", -1], 346: ["COUNTIF", 2], 347: ["COUNTBLANK", 1],
	336: ["CONCATENATE", -1],
};
const BINARY: Record<number, string> = { 3: "+", 4: "-", 5: "*", 6: "/", 7: "^", 8: "&", 9: "<", 10: "<=", 11: "=", 12: ">=", 13: ">", 14: "<>", 17: ":" };
const ERROR_TEXT: Record<number, string> = { 0: "#NULL!", 7: "#DIV/0!", 15: "#VALUE!", 23: "#REF!", 29: "#NAME?", 36: "#NUM!", 42: "#N/A" };

type Decode = { sheets: string[]; xti: number[]; };
const quoteSheet = (name: string) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ? name : "'" + name.replace(/'/g, "''") + "'");

/** Turns the stored token list of a formula into text, or null when it uses something this reader does not know. */
function decodeFormula(rgce: Uint8Array, at: { r: number; c: number }, info: Decode): string | null {
	const view = new DataView(rgce.buffer, rgce.byteOffset, rgce.byteLength);
	const stack: string[] = [];
	const ref = (row: number, colWord: number, relative: boolean, prefix: string) => {
		let r = row;
		let c = colWord & 0x3fff;
		const rowRel = (colWord & 0x8000) !== 0;
		const colRel = (colWord & 0x4000) !== 0;
		if (relative) {
			r = rowRel ? at.r + (row > 0x7fff ? row - 0x10000 : row) : row;
			c = colRel ? at.c + ((colWord & 0xff) > 127 ? (colWord & 0xff) - 256 : colWord & 0xff) : colWord & 0xff;
		}
		if (r < 0 || c < 0) return null;
		return prefix + (colRel ? "" : "$") + colName(c) + (rowRel ? "" : "$") + (r + 1);
	};
	let pos = 0;
	try {
		while (pos < rgce.length) {
			const id = rgce[pos++];
			const base = id >= 0x20 ? (id & 0x1f) | 0x20 : id;
			if (id === 0x01) return null;
			if (BINARY[id]) {
				const b = stack.pop();
				const a = stack.pop();
				if (a === undefined || b === undefined) return null;
				stack.push(a + BINARY[id] + b);
			} else if (id === 0x10) {
				const b = stack.pop();
				const a = stack.pop();
				if (a === undefined || b === undefined) return null;
				stack.push(a + "," + b);
			} else if (id === 0x12) stack.push("+" + (stack.pop() ?? ""));
			else if (id === 0x13) stack.push("-" + (stack.pop() ?? ""));
			else if (id === 0x14) stack.push((stack.pop() ?? "") + "%");
			else if (id === 0x15) stack.push("(" + (stack.pop() ?? "") + ")");
			else if (id === 0x16) stack.push("");
			else if (id === 0x17) {
				const count = rgce[pos];
				const wide = (rgce[pos + 1] & 1) === 1;
				pos += 2;
				let text = "";
				for (let i = 0; i < count; i += 1) {
					text += wide ? String.fromCharCode(view.getUint16(pos, true)) : String.fromCharCode(rgce[pos]);
					pos += wide ? 2 : 1;
				}
				stack.push('"' + text.replace(/"/g, '""') + '"');
			} else if (id === 0x19) {
				const flags = rgce[pos++];
				if (flags & 0x10) stack.push("SUM(" + (stack.pop() ?? "") + ")");
				else if (flags & 0x04) pos += 2 + (view.getUint16(pos, true) + 1) * 2;
				else pos += 2;
			} else if (id === 0x1c) stack.push(ERROR_TEXT[rgce[pos++]] ?? "#VALUE!");
			else if (id === 0x1d) stack.push(rgce[pos++] ? "TRUE" : "FALSE");
			else if (id === 0x1e) {
				stack.push(String(view.getUint16(pos, true)));
				pos += 2;
			} else if (id === 0x1f) {
				stack.push(String(view.getFloat64(pos, true)));
				pos += 8;
			} else if (base === 0x21 || base === 0x22) {
				let count: number;
				let index: number;
				if (base === 0x21) {
					index = view.getUint16(pos, true);
					pos += 2;
					const known = FUNC_NAMES[index];
					if (!known || known[1] < 0) return null;
					count = known[1];
				} else {
					count = rgce[pos] & 0x7f;
					index = view.getUint16(pos + 1, true) & 0x7fff;
					pos += 3;
				}
				const known = FUNC_NAMES[index];
				if (!known) return null;
				if (stack.length < count) return null;
				const args = stack.splice(stack.length - count, count);
				stack.push(known[0] + "(" + args.join(",") + ")");
			} else if (base === 0x24) {
				const text = ref(view.getUint16(pos, true), view.getUint16(pos + 2, true), false, "");
				pos += 4;
				if (!text) return null;
				stack.push(text);
			} else if (base === 0x25) {
				const first = ref(view.getUint16(pos, true), view.getUint16(pos + 4, true), false, "");
				const last = ref(view.getUint16(pos + 2, true), view.getUint16(pos + 6, true), false, "");
				pos += 8;
				if (!first || !last) return null;
				stack.push(first + ":" + last);
			} else if (base === 0x2c) {
				const text = ref(view.getUint16(pos, true), view.getUint16(pos + 2, true), true, "");
				pos += 4;
				if (!text) return null;
				stack.push(text);
			} else if (base === 0x2d) {
				const first = ref(view.getUint16(pos, true), view.getUint16(pos + 4, true), true, "");
				const last = ref(view.getUint16(pos + 2, true), view.getUint16(pos + 6, true), true, "");
				pos += 8;
				if (!first || !last) return null;
				stack.push(first + ":" + last);
			} else if (base === 0x2a) {
				pos += 4;
				stack.push("#REF!");
			} else if (base === 0x2b) {
				pos += 8;
				stack.push("#REF!");
			} else if (base === 0x29 || base === 0x26 || base === 0x28) pos += 2;
			else if (base === 0x3a || base === 0x3b) {
				const sheet = info.sheets[info.xti[view.getUint16(pos, true)]];
				if (sheet === undefined) return null;
				const prefix = quoteSheet(sheet) + "!";
				pos += 2;
				if (base === 0x3a) {
					const text = ref(view.getUint16(pos, true), view.getUint16(pos + 2, true), false, prefix);
					pos += 4;
					if (!text) return null;
					stack.push(text);
				} else {
					const first = ref(view.getUint16(pos, true), view.getUint16(pos + 4, true), false, prefix);
					const last = ref(view.getUint16(pos + 2, true), view.getUint16(pos + 6, true), false, "");
					pos += 8;
					if (!first || !last) return null;
					stack.push(first + ":" + last);
				}
			} else return null;
		}
	} catch {
		return null;
	}
	return stack.length === 1 ? stack[0] : null;
}

const ERROR_NAMES: Record<number, string> = { 0: "#NULL!", 7: "#DIV/0!", 15: "#VALUE!", 23: "#REF!", 29: "#NAME?", 36: "#NUM!", 42: "#N/A" };

export function readXls(bytes: Uint8Array): FileBook {
	const streams = compound(bytes);
	const stream = streams.get("Workbook") ?? streams.get("Book");
	if (!stream) throw new FormatError("This Excel file has no data.");
	const all = records(stream);
	const first = all[0];
	if (!first || first.id !== 0x809) throw new FormatError("This is not an Excel file.");
	const version = new DataView(first.data.buffer, first.data.byteOffset).getUint16(0, true);
	if (version !== 0x600) throw new FormatError("Excel 5.0 and older files are not supported. Open the file in Excel and save it as .xlsx first.");
	if (all.some((record) => record.id === 0x2f)) throw new FormatError("This file is password protected.");
	let shared: string[] = [];
	const formats = new Map<number, string>();
	const xfFormat: number[] = [];
	const xfStyle: Style[] = [];
	const fonts: { b: boolean; i: boolean; u: boolean }[] = [];
	let date1904 = false;
	const sheets: { name: string; offset: number; hidden: boolean }[] = [];
	const xti: number[] = [];
	for (const record of all) {
		const view = new DataView(record.data.buffer, record.data.byteOffset, record.data.byteLength);
		if (record.id === 0x809 && record !== first) break;
		if (record.id === 0xfc) shared = sharedStrings(record);
		else if (record.id === 0x22) date1904 = view.getUint16(0, true) === 1;
		else if (record.id === 0x41e) formats.set(view.getUint16(0, true), unicodeAt(record.data, 2, 2).text);
		else if (record.id === 0x31) {
			const flags = view.getUint16(2, true);
			fonts.push({ b: view.getUint16(6, true) >= 700, i: (flags & 2) !== 0, u: record.data[10] !== 0 });
			if (fonts.length === 4) fonts.push({ b: false, i: false, u: false });
		} else if (record.id === 0xe0) {
			xfFormat.push(view.getUint16(2, true));
			const style: Style = {};
			const font = fonts[view.getUint16(0, true)];
			if (font?.b) style.b = 1;
			if (font?.i) style.i = 1;
			if (font?.u) style.u = 1;
			const align = record.data[6] & 7;
			if (align === 2) style.a = "c";
			else if (align === 3) style.a = "r";
			else if (align === 1) style.a = "l";
			if (record.data[6] & 8) style.w = 1;
			xfStyle.push(style);
		} else if (record.id === 0x85) {
			const name = unicodeAt(record.data, 6, 1).text;
			sheets.push({ name, offset: view.getUint32(0, true), hidden: (record.data[4] & 3) !== 0 });
		}
	}
	const info = { sheets: sheets.map((sheet) => sheet.name), xti };
	const byOffset = new Map<number, number>();
	all.forEach((record, index) => byOffset.set(record.at, index));
	const book: FileBook = { tabs: [], notes: [] };
	for (const sheet of sheets) {
		const start = byOffset.get(sheet.offset);
		if (start === undefined) continue;
		const tab: FileTab = { name: sheet.name, cells: [], merges: [], colW: {}, hidden: sheet.hidden };
		let depth = 0;
		let pending: FileCell | null = null;
		const blocks: { r1: number; r2: number; c1: number; c2: number; rgce: Uint8Array }[] = [];
		for (let scan = start, level = 0; scan < all.length; scan += 1) {
			const rec = all[scan];
			if (rec.id === 0x809) level += 1;
			else if (rec.id === 0x0a && --level <= 0) break;
			else if (rec.id === 0x4bc && level === 1) {
				const sv = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);
				const length = sv.getUint16(8, true);
				blocks.push({ r1: sv.getUint16(0, true), r2: sv.getUint16(2, true), c1: rec.data[4], c2: rec.data[5], rgce: rec.data.subarray(10, 10 + length) });
			}
		}
		const put = (r: number, c: number, xf: number, v: FileCell["v"], extra: Partial<FileCell> = {}) => {
			if (r >= MAX_ROWS || c >= MAX_COLS) return;
			const id = xfFormat[xf];
			const fmt = numFmtFor(id, formats.get(id));
			const cell: FileCell = { r, c, v, ...extra };
			if (fmt !== "general") cell.fmt = fmt;
			const style = xfStyle[xf];
			if (style && Object.keys(style).length) cell.style = style;
			if (fmt === "date" && typeof v === "number" && date1904) cell.v = v + 1462;
			tab.cells.push(cell);
		};
		for (let index = start; index < all.length; index += 1) {
			const record = all[index];
			const view = new DataView(record.data.buffer, record.data.byteOffset, record.data.byteLength);
			if (record.id === 0x809) {
				depth += 1;
				continue;
			}
			if (record.id === 0x0a) {
				depth -= 1;
				if (depth <= 0) break;
				continue;
			}
			if (depth !== 1) continue;
			switch (record.id) {
				case 0xfd: put(view.getUint16(0, true), view.getUint16(2, true), view.getUint16(4, true), shared[view.getUint32(6, true)] ?? ""); break;
				case 0x204: {
					put(view.getUint16(0, true), view.getUint16(2, true), view.getUint16(4, true), unicodeAt(record.data, 6, 2).text);
					break;
				}
				case 0x203: put(view.getUint16(0, true), view.getUint16(2, true), view.getUint16(4, true), view.getFloat64(6, true)); break;
				case 0x27e: put(view.getUint16(0, true), view.getUint16(2, true), view.getUint16(4, true), rk(view.getUint32(6, true))); break;
				case 0xbd: {
					const row = view.getUint16(0, true);
					const col = view.getUint16(2, true);
					const count = (record.data.length - 6) / 6;
					for (let i = 0; i < count; i += 1) put(row, col + i, view.getUint16(4 + i * 6, true), rk(view.getUint32(6 + i * 6, true)));
					break;
				}
				case 0x205: {
					const r = view.getUint16(0, true);
					const c = view.getUint16(2, true);
					const xf = view.getUint16(4, true);
					if (record.data[7] === 0) put(r, c, xf, record.data[6] !== 0);
					else put(r, c, xf, null, { err: ERROR_NAMES[record.data[6]] ?? "#VALUE!" });
					break;
				}
				case 0x06: {
					const r = view.getUint16(0, true);
					const c = view.getUint16(2, true);
					const xf = view.getUint16(4, true);
					const length = view.getUint16(20, true);
					let rgce = record.data.subarray(22, 22 + length);
					if (rgce[0] === 0x01 && length === 5) {
						const match = blocks.find((item) => r >= item.r1 && r <= item.r2 && c >= item.c1 && c <= item.c2);
						rgce = match ? match.rgce : rgce;
					}
					const formula = decodeFormula(rgce, { r, c }, info);
					const extra: Partial<FileCell> = formula ? { f: formula } : {};
					if (view.getUint16(12, true) === 0xffff) {
						const kind = record.data[6];
						if (kind === 0) {
							pending = { r, c, v: "", ...extra };
							const id = xfFormat[xf];
							const fmt = numFmtFor(id, formats.get(id));
							if (fmt !== "general") pending.fmt = fmt;
							if (xfStyle[xf] && Object.keys(xfStyle[xf]).length) pending.style = xfStyle[xf];
						} else if (kind === 1) put(r, c, xf, record.data[8] === 1, extra);
						else if (kind === 2) put(r, c, xf, null, formula ? extra : { err: ERROR_NAMES[record.data[8]] ?? "#VALUE!" });
						else if (formula) put(r, c, xf, null, extra);
					} else put(r, c, xf, view.getFloat64(6, true), extra);
					break;
				}
				case 0x207:
					if (pending) {
						pending.v = unicodeAt(record.data, 0, 2).text;
						if (pending.r < MAX_ROWS && pending.c < MAX_COLS) tab.cells.push(pending);
						pending = null;
					}
					break;
				case 0xe5: {
					const count = view.getUint16(0, true);
					for (let i = 0; i < count && 2 + i * 8 + 8 <= record.data.length; i += 1) {
						tab.merges.push({ r1: view.getUint16(2 + i * 8, true), r2: view.getUint16(4 + i * 8, true), c1: view.getUint16(6 + i * 8, true), c2: view.getUint16(8 + i * 8, true) });
					}
					break;
				}
				case 0x7d: {
					const width = view.getUint16(6, true) / 256;
					for (let c = view.getUint16(0, true); c <= Math.min(view.getUint16(2, true), MAX_COLS - 1); c += 1) tab.colW[c] = Math.round(width * 7 + 5);
					break;
				}
			}
		}
		book.tabs.push(tab);
	}
	if (!book.tabs.length) throw new FormatError("This file has no sheets.");
	return book;
}

export const xlsToState = (bytes: Uint8Array) => stateFromFile(readXls(bytes));
