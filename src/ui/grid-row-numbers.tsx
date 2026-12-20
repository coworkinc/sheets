import { cn } from "@mailflare/plugin-sdk/ui";
import { memo } from "react";
import type { GridRowNumbersProps } from "./grid-rows-types";
import { HEADER_H, ROW_HEAD_W } from "./grid-utils";

export const GridRowNumbers = memo(function GridRowNumbers({ rows, offsets, first, last, selectedFirst, selectedLast }: GridRowNumbersProps) {
	return (
		<div aria-hidden className="sticky left-0 z-30" style={{ width: ROW_HEAD_W, height: HEADER_H + offsets[offsets.length - 1] }}>
			{Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => {
				const index = first + i;
				const height = offsets[index + 1] - offsets[index];
				if (!height) return null;
				const row = rows?.[index] ?? index;
				const selected = row >= selectedFirst && row <= selectedLast;
				return (
					<div key={index} className={cn("absolute flex items-center justify-center border-b border-r border-line-strong bg-surface-subtle text-2xs tabular-nums text-fg-muted", selected && "bg-accent-selected font-semibold text-accent-selected-fg")}
						style={{ top: HEADER_H + offsets[index], left: 0, width: ROW_HEAD_W, height }}>
						{row + 1}
					</div>
				);
			})}
		</div>
	);
});
