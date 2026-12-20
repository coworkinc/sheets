"use client";

import { cn, DropdownMenuItem, DropdownMenuSeparator } from "@mailflare/plugin-sdk/ui";
import { Check, CircleX } from "@mailflare/plugin-sdk/host/components/icons";
import type { CellColour } from "../model/formatting-types";
import { useT } from "./api";
import type { ColourSwatchesProps } from "./colour-swatches-types";
import { CELL_FILL, CELL_INK, COLOUR_LABEL } from "./colour-swatches-utils";

export function ColourSwatches<T extends CellColour>({ value, options, mode, resetLabel, onSelect, keepOpen }: ColourSwatchesProps<T>) {
	const t = useT();
	return (
		<>
			<DropdownMenuItem icon={<CircleX className="size-4" />} aria-current={value === undefined} onSelect={(event) => { if (keepOpen) event.preventDefault(); onSelect(undefined); }}>{resetLabel}</DropdownMenuItem>
			<DropdownMenuSeparator />
			<div className="grid grid-cols-5 gap-0.5 px-1 py-1">
				{options.map((tone) => (
					<DropdownMenuItem key={tone} inset={false} textValue={t(COLOUR_LABEL[tone])} aria-label={t(COLOUR_LABEL[tone])} title={t(COLOUR_LABEL[tone])} aria-current={tone === value} onSelect={(event) => { if (keepOpen) event.preventDefault(); onSelect(tone); }} className="aspect-square w-full justify-center !p-0">
						<span className={cn("relative grid size-5 place-items-center rounded-full border", CELL_INK[tone], mode === "fill" ? cn("border-current", CELL_FILL[tone]) : "border-line bg-surface")}>
							{mode === "text" && <span aria-hidden className="size-3 rounded-full bg-current" />}
							{tone === value && <Check aria-hidden className={cn("absolute size-3", mode === "fill" ? "text-fg" : "text-on-fill")} />}
						</span>
					</DropdownMenuItem>
				))}
			</div>
		</>
	);
}
