import { Checkbox, cn } from "@mailflare/plugin-sdk/ui";
import { a1 } from "../engine/address";
import type { GridCellControlProps } from "./grid-canvas-types";
import { controlClip } from "./grid-canvas-utils";
import { typographyClasses } from "./grid-overflow-utils";
import { ANGLED_TEXT_CLASS, cellFontSize, rotationTextWidth, STACKED_TEXT_CLASS, WRAPPED_TEXT_CLASS, wrappedText } from "./grid-rows-utils";

/** Native controls sit over the canvas so links, checkboxes and note tooltips keep their browser behavior. */
export function GridCellControl({ data, cell, display, linkActive }: GridCellControlProps) {
	const { r, c, box, merge } = cell;
	const { cell: value, style, align, check, link, clip, text } = display;
	const rotation = style?.rot;
	const className = cn(
		"sheet-cell",
		value?.note && "pointer-events-auto",
		typographyClasses(style),
		align === "r" ? "sheet-right" : align === "c" && "sheet-center",
		clip && "sheet-clip",
		merge && clip && "sheet-merge",
		style?.va && (!merge || !clip) && (style.va === "m" ? "sheet-mid" : style.va === "b" ? "sheet-end" : "sheet-flex"),
	);
	const anchor = link && (
		<a data-nopick href={link} target="_blank" rel="noopener noreferrer" draggable={false} tabIndex={linkActive ? 0 : -1}
			className="pointer-events-auto text-transparent focus-visible:outline-accent" onKeyDown={(event) => event.stopPropagation()}>
			{!clip || rotation ? wrappedText(text) : text}
		</a>
	);
	return (
		<div title={value?.note} className={className}
			style={{ top: box.y, left: box.x, width: box.width, height: box.height, clipPath: controlClip(box), fontSize: cellFontSize(style) }}>
			{value?.image ? null : check ? (
				<span data-nopick className="pointer-events-auto flex h-full items-center justify-center">
					<Checkbox checked={display.value === true} disabled={!data.editable} aria-label={a1(r, c)}
						onChange={(event) => data.commit([{ k: "set", tab: data.tab.id, r, c, p: { i: event.target.checked ? "TRUE" : "FALSE" }, prev: value?.i ?? null }], "Toggle")} />
				</span>
			) : anchor && rotation ? (
				<span className={cn("absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2", rotation === "stack" ? STACKED_TEXT_CLASS : ANGLED_TEXT_CLASS)}
					style={{ maxWidth: rotationTextWidth(box.width, rotation), rotate: rotation === "stack" ? undefined : `${-rotation}deg` }}>{anchor}</span>
			) : anchor && !clip ? <span className={WRAPPED_TEXT_CLASS}>{anchor}</span> : anchor}
		</div>
	);
}
