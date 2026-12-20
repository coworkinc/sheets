import type { Style } from "../model/types";
import { MAX_COLS } from "../engine/address";

export function overflowColumns(column: number, frozen: number, align: "l" | "c" | "r", isBlocked: (c: number) => boolean) {
	const min = column < frozen ? 0 : frozen;
	const max = column < frozen ? frozen - 1 : MAX_COLS - 1;
	let start = column;
	let end = column;
	if (align !== "l") while (start > min && !isBlocked(start - 1)) start -= 1;
	if (align !== "r") while (end < max && !isBlocked(end + 1)) end += 1;
	return { start, end };
}

export function typographyClasses(style: Style | undefined): string[] {
	return [
		style?.b ? "font-semibold" : "",
		style?.i ? "italic" : "",
		style?.u && style.s ? "underline line-through" : style?.u ? "underline" : style?.s ? "line-through" : "",
		style?.ff === "serif" ? "font-serif" : style?.ff === "mono" ? "font-mono" : "",
	];
}
