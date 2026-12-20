import { cn } from "@mailflare/plugin-sdk/ui";
import { memo } from "react";
import { cellId, inRect, MAX_COLS } from "../engine/address";
import { mergedStyle } from "../model/edit";
import { CELL_INK } from "./colour-swatches-utils";
import type { GridOverflowProps } from "./grid-overflow-types";
import { overflowColumns, typographyClasses } from "./grid-overflow-utils";
import { pinOffset } from "./grid-rows-utils";
import { conditionTone } from "./grid-utils";
import "./grid-cell.css";

export const GridOverflow = memo(function GridOverflow({ tab, cells, calc, mergeAt, editing, row, top, height, firstCol, lastCol, offsets, xOf, frozenRow }: GridOverflowProps) {
	const frozen = tab.frozenC ?? 0;
	const nodes = [];
	for (let c = 0; c < MAX_COLS; c += 1) {
		const key = cellId(row, c);
		const cell = cells.get(key);
		const style = mergedStyle(tab.style, cell?.s);
		if (!style?.ov || style.w || style.rot || cell?.link || mergeAt.has(key) || (editing?.r === row && editing.c === c)) continue;
		const value = calc.get(tab.id, row, c);
		if (typeof value !== "string" || !value) continue;
		if (tab.valid?.some((item) => item.kind === "check" && inRect(item.rect, row, c))) continue;
		const align = style.a ?? "l";
		const { start, end } = overflowColumns(c, frozen, align, (column) => {
			const neighbor = cellId(row, column);
			return mergeAt.has(neighbor) || cells.get(neighbor)?.i !== undefined || calc.get(tab.id, row, column) !== null;
		});
		if (c >= frozen && (end < firstCol || start > lastCol)) continue;
		const width = offsets[end + 1] - offsets[start];
		const startOfCell = offsets[c] - offsets[start];
		const endOfCell = offsets[c + 1] - offsets[start];
		const tone = conditionTone(tab.cond, row, c, value)?.c ?? style.c;
		nodes.push(
			<div key={c} aria-hidden className={cn("pointer-events-none absolute overflow-hidden", frozenRow || c < frozen ? "z-10" : "z-0")} style={{ top: pinOffset(top, frozenRow, "y"), left: pinOffset(xOf(start), c < frozen, "x"), width, height }}>
				<span className={cn("sheet-pad absolute flex h-full whitespace-nowrap px-1 text-xs leading-5 text-fg", align === "c" && "-translate-x-1/2", style.va === "m" && "items-center", style.va === "b" && "items-end", tone && CELL_INK[tone], typographyClasses(style))} style={{
					...(align === "r" ? { right: width - endOfCell } : { left: align === "c" ? (startOfCell + endOfCell) / 2 : startOfCell }),
					...(style.fs ? { fontSize: Math.round((style.fs * 4) / 3) } : {}),
				}}>{value}</span>
			</div>,
		);
	}
	return nodes;
});
