/** Reads and writes ZIP archives with the platform's own deflate, so no library is needed (browser, Worker and Node). */
export class FormatError extends Error {}

const MAX_TOTAL = 200 * 1024 * 1024;

async function inflate(data: Uint8Array, limit: number): Promise<Uint8Array> {
	const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
	const reader = stream.getReader();
	const parts: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.length;
		if (size > limit) {
			await reader.cancel();
			throw new FormatError("This file expands to more data than Sheets will open.");
		}
		parts.push(value);
	}
	return join(parts, size);
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
	const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"));
	const buffer = await new Response(stream).arrayBuffer();
	return new Uint8Array(buffer);
}

function join(parts: Uint8Array[], size: number) {
	const out = new Uint8Array(size);
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

/** Files of an archive by name. Entries that are directories are left out. */
export async function readZip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let end = -1;
	for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 65_557); at -= 1) {
		if (view.getUint32(at, true) === 0x06054b50) {
			end = at;
			break;
		}
	}
	if (end < 0) throw new FormatError("This is not a valid ZIP-based file.");
	const count = view.getUint16(end + 10, true);
	let at = view.getUint32(end + 16, true);
	const files = new Map<string, Uint8Array>();
	let total = 0;
	const decoder = new TextDecoder();
	for (let i = 0; i < count; i += 1) {
		if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new FormatError("This ZIP file is damaged.");
		const flags = view.getUint16(at + 8, true);
		const method = view.getUint16(at + 10, true);
		const packed = view.getUint32(at + 20, true);
		const size = view.getUint32(at + 24, true);
		const nameLength = view.getUint16(at + 28, true);
		const extraLength = view.getUint16(at + 30, true);
		const commentLength = view.getUint16(at + 32, true);
		const local = view.getUint32(at + 42, true);
		const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
		at += 46 + nameLength + extraLength + commentLength;
		if (name.endsWith("/")) continue;
		if (flags & 1) throw new FormatError("This file is password protected.");
		if (packed === 0xffffffff || size === 0xffffffff) throw new FormatError("ZIP64 files are not supported.");
		total += size;
		if (total > MAX_TOTAL) throw new FormatError("This file expands to more data than Sheets will open.");
		if (local + 30 > bytes.length) throw new FormatError("This ZIP file is damaged.");
		const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
		const raw = bytes.subarray(start, start + packed);
		if (method === 0) files.set(name, raw);
		else if (method === 8) files.set(name, await inflate(raw, Math.max(size, 1) + 1024));
		else throw new FormatError("This file uses a compression method Sheets does not support.");
	}
	return files;
}

const TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n += 1) {
		let c = n;
		for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		table[n] = c >>> 0;
	}
	return table;
})();

export function crc32(data: Uint8Array) {
	let c = 0xffffffff;
	for (let i = 0; i < data.length; i += 1) c = TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

/** Builds an archive from `[name, content]` pairs; text is stored as UTF-8. */
export async function writeZip(entries: [string, string | Uint8Array][], storedEntries?: ReadonlySet<string>): Promise<Uint8Array> {
	const encoder = new TextEncoder();
	const chunks: Uint8Array[] = [];
	const central: Uint8Array[] = [];
	let offset = 0;
	for (const [name, content] of entries) {
		const data = typeof content === "string" ? encoder.encode(content) : content;
		const method = storedEntries?.has(name) ? 0 : 8;
		const packed = method === 0 ? data : await deflate(data);
		const nameBytes = encoder.encode(name);
		const crc = crc32(data);
		const local = new Uint8Array(30 + nameBytes.length);
		const lv = new DataView(local.buffer);
		lv.setUint32(0, 0x04034b50, true);
		lv.setUint16(4, 20, true);
		lv.setUint16(6, 0x0800, true);
		lv.setUint16(8, method, true);
		lv.setUint16(10, 0, true);
		lv.setUint16(12, 0x21, true);
		lv.setUint32(14, crc, true);
		lv.setUint32(18, packed.length, true);
		lv.setUint32(22, data.length, true);
		lv.setUint16(26, nameBytes.length, true);
		local.set(nameBytes, 30);
		const head = new Uint8Array(46 + nameBytes.length);
		const hv = new DataView(head.buffer);
		hv.setUint32(0, 0x02014b50, true);
		hv.setUint16(4, 20, true);
		hv.setUint16(6, 20, true);
		hv.setUint16(8, 0x0800, true);
		hv.setUint16(10, method, true);
		hv.setUint16(14, 0x21, true);
		hv.setUint32(16, crc, true);
		hv.setUint32(20, packed.length, true);
		hv.setUint32(24, data.length, true);
		hv.setUint16(28, nameBytes.length, true);
		hv.setUint32(42, offset, true);
		head.set(nameBytes, 46);
		chunks.push(local, packed);
		central.push(head);
		offset += local.length + packed.length;
	}
	const directory = central.reduce((sum, part) => sum + part.length, 0);
	const end = new Uint8Array(22);
	const ev = new DataView(end.buffer);
	ev.setUint32(0, 0x06054b50, true);
	ev.setUint16(8, entries.length, true);
	ev.setUint16(10, entries.length, true);
	ev.setUint32(12, directory, true);
	ev.setUint32(16, offset, true);
	const all = [...chunks, ...central, end];
	return join(all, all.reduce((sum, part) => sum + part.length, 0));
}
