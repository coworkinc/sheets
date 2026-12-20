import { memo, useMemo } from "react";
import { Checkbox, cn } from "@mailflare/plugin-sdk/ui";
import { a1, cellId } from "../engine/address";
import { formatValue } from "../engine/format";
import { parseInput } from "../engine/input";
import { mergedStyle } from "../model/edit";
import { wrapMode } from "../model/formatting";
import { sheetLink } from "../model/links";
import { CELL_FILL, CELL_INK } from "./colour-swatches-utils";
import { GridBorders } from "./grid-borders";
import type { GridCellProps } from "./grid-cell-types";
import { typographyClasses } from "./grid-overflow-utils";
import { ANGLED_TEXT_CLASS, cellFontSize, pinOffset, rotationTextWidth, STACKED_TEXT_CLASS, WRAPPED_TEXT_CLASS, wrappedText } from "./grid-rows-utils";
import { GridSelectionCell } from "./grid-selection";
import { SheetPicture } from "./grid-workbook-features";
import { conditionTone, HEADER_H, ROW_HEAD_W } from "./grid-utils";

export const GridCell = memo(function GridCell({ data, layout, index, r, c, merge, active, linkActive, editing, commented, selected, tinted, preview }: GridCellProps) {
	const presentation = useMemo(() => {
		const { tab, cells, calc, locale, currency, editable, commit } = data;
		const { rowY, offsets, frozenR, frozenC, showGridlines, showFormulas } = layout;
		const bounds = merge?.rect ?? { r1: r, r2: r, c1: c, c2: c };
		const cell = cells.get(cellId(r, c));
		const style = mergedStyle(tab.style, cell?.s);
		const value = calc.get(tab.id, r, c);
		const rule = conditionTone(tab.cond, r, c, value);
		const formula = showFormulas && cell?.i && parseInput(cell.i).formula ? cell.i : null;
		const shownValue = formula ? { text: formula, align: "l" as const } : formatValue(value, { fmt: cell?.n, decimals: cell?.d, currency, locale });
		const check = !formula && tab.valid?.some((item) => item.kind === "check" && r >= item.rect.r1 && r <= item.rect.r2 && c >= item.rect.c1 && c <= item.rect.c2);
		const align = style?.a ?? shownValue.align;
		const frozenCell = index < frozenR || c < frozenC;
		const bg = rule?.bg ?? style?.bg;
		const tone = rule?.c ?? style?.c;
		const width = offsets[bounds.c2 + 1] - offsets[c];
		const height = merge ? rowY[bounds.r2 + 1] - rowY[index] : rowY[index + 1] - rowY[index];
		const mode = wrapMode(style);
		const rotation = style?.rot;
		const link = !formula && cell?.i !== undefined ? sheetLink(cell.link) : undefined;
		const overflows = !showFormulas && mode === "overflow" && typeof value === "string" && !merge && !check && !rotation && !link;
		const text = link ? (
			<a data-nopick href={link} target="_blank" rel="noopener noreferrer" draggable={false} tabIndex={linkActive && !editing ? 0 : -1} className={cn("underline underline-offset-2", !tone && "text-accent-strong")} onKeyDown={(event) => event.stopPropagation()}>{mode === "wrap" || rotation ? wrappedText(shownValue.text) : shownValue.text}</a>
		) : mode === "wrap" || rotation ? wrappedText(shownValue.text) : shownValue.text;
		return {
			bounds,
			"aria-label": a1(r, c) + ": " + (cell?.image ? cell.image.alt || "Image" : shownValue.text),
			"aria-description": cell?.note,
			title: cell?.note,
			"aria-colspan": merge ? bounds.c2 - bounds.c1 + 1 : undefined,
			"aria-rowspan": merge ? bounds.r2 - bounds.r1 + 1 : undefined,
			className: cn("sheet-cell", showGridlines && "sheet-grid", (frozenCell || merge) && "sheet-front", (frozenCell || merge) && !bg && "bg-surface", bg && CELL_FILL[bg], tone && CELL_INK[tone], typographyClasses(style), style?.bd && "sheet-strong", align === "r" ? "sheet-right" : align === "c" && "sheet-center", mode !== "wrap" && "sheet-clip", merge && mode !== "wrap" && "sheet-merge", style?.va && (!merge || mode === "wrap") && (style.va === "m" ? "sheet-mid" : style.va === "b" ? "sheet-end" : "sheet-flex"), editing && "sheet-editing"),
			style: { top: pinOffset(HEADER_H + rowY[index], index < frozenR, "y"), left: pinOffset(ROW_HEAD_W + offsets[c], c < frozenC, "x"), width, height, fontSize: cellFontSize(style) },
			children: (
				<>
					{cell?.image ? <SheetPicture image={cell.image} className="block size-full object-contain" /> : check ? <span data-nopick className="flex h-full items-center justify-center"><Checkbox checked={value === true} disabled={!editable} onChange={(event) => commit([{ k: "set", tab: tab.id, r, c, p: { i: event.target.checked ? "TRUE" : "FALSE" }, prev: cell?.i ?? null }], "Toggle")} aria-label={a1(r, c)} /></span> : rotation ? (
						<span className={cn("absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2", rotation === "stack" ? STACKED_TEXT_CLASS : ANGLED_TEXT_CLASS)} style={{ maxWidth: rotationTextWidth(width, rotation), rotate: rotation === "stack" ? undefined : `${-rotation}deg` }}>{text}</span>
					) : mode === "wrap" ? <span className={WRAPPED_TEXT_CLASS}>{text}</span> : overflows ? null : text}
					{(style?.edges || merge) && <GridBorders cells={cells} rect={bounds} offsets={offsets} rowOffsets={rowY} rowIndex={index} />}
					{commented && <span aria-hidden className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-warning" />}
					{cell?.src && <span aria-hidden className="absolute bottom-0.5 right-0.5 size-1.5 rounded-sm bg-accent" />}
					{cell?.note && <span aria-hidden className="absolute left-0.5 top-0.5 size-1.5 rounded-sm bg-fg-muted" />}
				</>
			),
		};
	}, [data, layout, index, r, c, merge, linkActive, editing, commented]);

	return (
		<GridSelectionCell
			{...presentation}
			role="gridcell"
			active={active}
			selected={tinted}
			preview={preview}
			aria-selected={active || selected}
		/>
	);
});
