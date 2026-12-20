/** CSV and TSV reading and writing, with the delimiter guessed from the first lines. */
export function detectDelimiter(text: string): string {
	const head = text.split(/\r?\n/).slice(0, 5).join("\n");
	const counts = [",", ";", "\t", "|"].map((delimiter) => [delimiter, head.split(delimiter).length - 1] as const);
	return counts.sort((a, b) => b[1] - a[1])[0][1] > 0 ? counts.sort((a, b) => b[1] - a[1])[0][0] : ",";
}

export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = "";
	let quoted = false;
	const source = text.replace(/^﻿/, "");
	for (let i = 0; i < source.length; i += 1) {
		const char = source[i];
		if (quoted) {
			if (char === '"') {
				if (source[i + 1] === '"') {
					field += '"';
					i += 1;
				} else quoted = false;
			} else field += char;
		} else if (char === '"' && field === "") quoted = true;
		else if (char === delimiter) {
			row.push(field);
			field = "";
		} else if (char === "\n" || char === "\r") {
			if (char === "\r" && source[i + 1] === "\n") i += 1;
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
		} else field += char;
	}
	if (field !== "" || row.length) {
		row.push(field);
		rows.push(row);
	}
	return rows;
}

/** Text that a spreadsheet program would run as a formula is prefixed so an export cannot execute anything. */
function safeField(value: string) {
	return /^[=+\-@\t\r]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value) ? "'" + value : value;
}

export function toCsv(rows: string[][], delimiter = ","): string {
	return rows.map((row) => row.map((value) => {
		const text = safeField(value);
		return text.includes(delimiter) || /["\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
	}).join(delimiter)).join("\r\n");
}
