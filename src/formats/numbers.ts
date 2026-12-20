import { MAX_COLS, MAX_ROWS } from "../engine/address";
import { serialFromDate } from "../engine/values";
import type { FileBook, FileCell, FileTab } from "./model";
import { FormatError, readZip } from "./zip";

/**
 * Reads an Apple Numbers file (.numbers, current format). A Numbers file is a ZIP of "IWA" files: snappy-compressed
 * protocol buffers. Only what a spreadsheet needs is read: sheets, tables, and each cell's value. Formulas arrive as
 * their calculated values; styles, merged cells and charts are left out.
 */

function snappy(input: Uint8Array): Uint8Array {
	let pos = 0;
	let length = 0;
	for (let shift = 0; ; shift += 7) {
		const byte = input[pos++];
		length |= (byte & 0x7f) << shift;
		if (!(byte & 0x80)) break;
	}
	if (length > 200 * 1024 * 1024) throw new FormatError("This Numbers file is too large.");
	const out = new Uint8Array(length);
	let at = 0;
	while (pos < input.length && at < length) {
		const tag = input[pos++];
		const kind = tag & 3;
		if (kind === 0) {
			let size = tag >> 2;
			if (size >= 60) {
				const extra = size - 59;
				size = 0;
				for (let i = 0; i < extra; i += 1) size |= input[pos++] << (8 * i);
			}
			size += 1;
			out.set(input.subarray(pos, pos + size), at);
			pos += size;
			at += size;
		} else {
			let size: number;
			let offset: number;
			if (kind === 1) {
				size = ((tag >> 2) & 7) + 4;
				offset = ((tag >> 5) << 8) | input[pos++];
			} else if (kind === 2) {
				size = (tag >> 2) + 1;
				offset = input[pos] | (input[pos + 1] << 8);
				pos += 2;
			} else {
				size = (tag >> 2) + 1;
				offset = (input[pos] | (input[pos + 1] << 8) | (input[pos + 2] << 16) | (input[pos + 3] << 24)) >>> 0;
				pos += 4;
			}
			if (offset === 0 || offset > at) throw new FormatError("This Numbers file is damaged.");
			for (let i = 0; i < size; i += 1) out[at + i] = out[at - offset + i];
			at += size;
		}
	}
	return out.subarray(0, at);
}

function inflateIwa(data: Uint8Array): Uint8Array {
	const parts: Uint8Array[] = [];
	let total = 0;
	for (let at = 0; at + 4 <= data.length;) {
		if (data[at] !== 0) throw new FormatError("This Numbers file is damaged.");
		const size = data[at + 1] | (data[at + 2] << 8) | (data[at + 3] << 16);
		const part = snappy(data.subarray(at + 4, at + 4 + size));
		parts.push(part);
		total += part.length;
		at += 4 + size;
	}
	const out = new Uint8Array(total);
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

type Field = number | Uint8Array;
type Fields = Map<number, Field[]>;

function varint(buffer: Uint8Array, start: number): [number, number] {
	let value = 0;
	let scale = 1;
	let pos = start;
	for (;;) {
		const byte = buffer[pos++];
		if (byte === undefined) throw new FormatError("This Numbers file is damaged.");
		value += (byte & 0x7f) * scale;
		scale *= 128;
		if (!(byte & 0x80)) break;
	}
	return [value, pos];
}

/** Reads the fields of one protocol buffer message without a schema. Varints and fixed values are numbers, the rest bytes. */
function fields(buffer: Uint8Array): Fields {
	const out: Fields = new Map();
	let pos = 0;
	const add = (key: number, value: Field) => {
		const list = out.get(key);
		if (list) list.push(value);
		else out.set(key, [value]);
	};
	while (pos < buffer.length) {
		const [tag, next] = varint(buffer, pos);
		pos = next;
		const key = Math.floor(tag / 8);
		const wire = tag & 7;
		if (wire === 0) {
			const [value, after] = varint(buffer, pos);
			pos = after;
			add(key, value);
		} else if (wire === 2) {
			const [size, after] = varint(buffer, pos);
			add(key, buffer.subarray(after, after + size));
			pos = after + size;
		} else if (wire === 1) {
			add(key, new DataView(buffer.buffer, buffer.byteOffset + pos, 8).getFloat64(0, true));
			pos += 8;
		} else if (wire === 5) {
			add(key, new DataView(buffer.buffer, buffer.byteOffset + pos, 4).getUint32(0, true));
			pos += 4;
		} else throw new FormatError("This Numbers file is damaged.");
	}
	return out;
}

const num = (f: Fields, key: number) => (typeof f.get(key)?.[0] === "number" ? (f.get(key)![0] as number) : undefined);
const bytes = (f: Fields, key: number) => (f.get(key)?.[0] instanceof Uint8Array ? (f.get(key)![0] as Uint8Array) : undefined);
const text = (f: Fields, key: number) => {
	const value = bytes(f, key);
	return value ? new TextDecoder().decode(value) : undefined;
};
const ref = (f: Fields, key: number) => {
	const value = bytes(f, key);
	return value ? num(fields(value), 1) : undefined;
};
const refs = (f: Fields, key: number) => (f.get(key) ?? []).flatMap((value) => (value instanceof Uint8Array ? [num(fields(value), 1)!] : []));

type Archive = { type: number; data: Uint8Array };

function readArchives(buffer: Uint8Array, into: Map<number, Archive>) {
	let pos = 0;
	while (pos < buffer.length) {
		const [size, after] = varint(buffer, pos);
		const info = fields(buffer.subarray(after, after + size));
		pos = after + size;
		const id = num(info, 1)!;
		for (const raw of info.get(2) ?? []) {
			const message = fields(raw as Uint8Array);
			const length = num(message, 3) ?? 0;
			const type = num(message, 1) ?? 0;
			if (!into.has(id)) into.set(id, { type, data: buffer.subarray(pos, pos + length) });
			pos += length;
		}
	}
}

function decimal(buffer: Uint8Array): number {
	const exponent = (((buffer[15] & 0x7f) << 7) | (buffer[14] >> 1)) - 0x1820;
	let mantissa = BigInt(buffer[14] & 1);
	for (let i = 13; i >= 0; i -= 1) mantissa = mantissa * 256n + BigInt(buffer[i]);
	const value = Number(`${mantissa}e${exponent}`);
	return buffer[15] & 0x80 ? -value : value;
}

const EPOCH_SERIAL = serialFromDate(2001, 1, 1);

export async function readNumbers(archive: Uint8Array): Promise<FileBook> {
	const files = await readZip(archive);
	const objects = new Map<number, Archive>();
	for (const [name, data] of files) if (name.startsWith("Index/") && name.endsWith(".iwa")) readArchives(inflateIwa(data), objects);
	const document = [...objects.values()].find((object) => object.type === 1);
	if (!document) throw new FormatError("This does not look like a Numbers document.");
	const book: FileBook = { tabs: [], notes: ["Numbers files are imported as values: formulas, styles, merged cells and charts are left out."] };
	const object = (id: number | undefined, type: number) => {
		const found = id === undefined ? undefined : objects.get(id);
		return found && found.type === type ? fields(found.data) : undefined;
	};
	let unsupported = false;
	for (const sheetId of refs(fields(document.data), 1)) {
		const sheet = object(sheetId, 2);
		if (!sheet) continue;
		const sheetName = text(sheet, 1) ?? "Sheet";
		const tables = refs(sheet, 2).flatMap((id) => {
			const info = object(id, 6000);
			const model = info ? object(ref(info, 2), 6001) : undefined;
			return model ? [model] : [];
		});
		for (const model of tables) {
			const tab: FileTab = { name: tables.length > 1 ? `${sheetName} - ${text(model, 8) ?? "Table"}` : sheetName, cells: [], merges: [], colW: {} };
			const rows = num(model, 6) ?? 0;
			const cols = num(model, 7) ?? 0;
			const store = bytes(model, 4) ? fields(bytes(model, 4)!) : undefined;
			if (!store) continue;
			const strings = new Map<number, string>();
			const list = object(ref(store, 4), 6005) ?? (objects.get(ref(store, 4) ?? -1)?.type === 6201 ? fields(objects.get(ref(store, 4)!)!.data) : undefined);
			for (const entry of list?.get(3) ?? []) {
				const item = fields(entry as Uint8Array);
				strings.set(num(item, 1)!, text(item, 3) ?? "");
			}
			const tiles = bytes(store, 3) ? fields(bytes(store, 3)!) : new Map();
			const tileSize = num(tiles, 2) ?? 256;
			for (const tileEntry of tiles.get(1) ?? []) {
				const entry = fields(tileEntry as Uint8Array);
				const tile = object(ref(entry, 2), 6002);
				if (!tile) continue;
				if (!(num(tile, 7) ?? 0)) {
					unsupported = true;
					continue;
				}
				for (const rowRaw of tile.get(5) ?? []) {
					const info = fields(rowRaw as Uint8Array);
					const row = (num(entry, 1) ?? 0) * tileSize + (num(info, 1) ?? 0);
					const buffer = bytes(info, 6);
					const offsetBytes = bytes(info, 7);
					if (!buffer || !offsetBytes || row >= Math.min(rows, MAX_ROWS)) continue;
					const view = new DataView(offsetBytes.buffer, offsetBytes.byteOffset, offsetBytes.byteLength);
					const wide = (num(info, 8) ?? 0) === 1;
					const offsets: number[] = [];
					for (let i = 0; i + 2 <= offsetBytes.length; i += 2) offsets.push(view.getInt16(i, true) * (wide ? 4 : 1));
					const starts = offsets.filter((offset) => offset >= 0).sort((a, b) => a - b);
					for (let col = 0; col < Math.min(cols, offsets.length, MAX_COLS); col += 1) {
						const start = offsets[col];
						if (start < 0) continue;
						const end = starts.find((value) => value > start) ?? buffer.length;
						const cell = decodeCell(buffer.subarray(start, end), row, col, strings);
						if (cell) tab.cells.push(cell);
					}
				}
			}
			book.tabs.push(tab);
		}
	}
	if (!book.tabs.length) throw new FormatError(unsupported ? "This Numbers file was saved by an old version of Numbers. Open it in Numbers and save it again." : "This Numbers document has no tables.");
	return book;
}

function decodeCell(buffer: Uint8Array, r: number, c: number, strings: Map<number, string>): FileCell | null {
	if (buffer.length < 12 || buffer[0] !== 5) return null;
	const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
	const kind = buffer[1];
	const flags = view.getInt32(8, true);
	let offset = 12;
	let d128: number | undefined;
	let double: number | undefined;
	let seconds: number | undefined;
	let stringId: number | undefined;
	if (flags & 0x1) {
		d128 = decimal(buffer.subarray(offset, offset + 16));
		offset += 16;
	}
	if (flags & 0x2) {
		double = view.getFloat64(offset, true);
		offset += 8;
	}
	if (flags & 0x4) {
		seconds = view.getFloat64(offset, true);
		offset += 8;
	}
	if (flags & 0x8) stringId = view.getInt32(offset, true);
	switch (kind) {
		case 2: return { r, c, v: d128 ?? 0 };
		case 10: return { r, c, v: d128 ?? 0, fmt: "currency" };
		case 3: return { r, c, v: strings.get(stringId ?? 0) ?? "" };
		case 5: return { r, c, v: EPOCH_SERIAL + (seconds ?? 0) / 86_400, fmt: "date" };
		case 6: return { r, c, v: (double ?? 0) > 0 };
		case 7: return { r, c, v: (double ?? 0) / 86_400 };
		case 8: return { r, c, v: null, err: "#VALUE!" };
		default: return null;
	}
}
