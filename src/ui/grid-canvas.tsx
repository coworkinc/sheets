"use client";

import { memo, useMemo } from "react";
import { cellId } from "../engine/address";
import type { GridCanvasProps } from "./grid-canvas-types";
import { cellDisplay, cellLabel, collectCanvasGrid, isEdited } from "./grid-canvas-utils";
import { GridCellControl } from "./grid-cell";
import { useGridCanvas } from "./use-grid-canvas";

export const GridCanvas = memo(function GridCanvas(props: GridCanvasProps & { activeId: string }) {
	const { data, view, mergeAt, merges, editing, pending, active, activeId } = props;
	const grid = useMemo(() => collectCanvasGrid({ data, view, mergeAt, merges, editing, pending }), [data, view, mergeAt, merges, editing, pending]);
	const canvas = useGridCanvas(grid, props);
	const merge = mergeAt.get(cellId(active.r, active.c));
	const r = merge?.rect.r1 ?? active.r;
	const c = merge?.rect.c1 ?? active.c;
	const focused = pending ? undefined : cellDisplay(data, r, c, view.showFormulas, !!merge);

	return (
		<div className="pointer-events-none sticky left-0 top-0 h-0 w-0">
			<canvas ref={canvas} aria-hidden="true" className="absolute left-0 top-0 block" style={{ width: view.width, height: view.height }} />
			{focused && (
				<div role="row" aria-rowindex={r + 1} className="sr-only">
					<span id={activeId} role="gridcell" aria-colindex={c + 1} aria-selected="true" aria-label={cellLabel(r, c, focused)} aria-description={focused.cell?.note}
						aria-rowspan={merge ? merge.rect.r2 - r + 1 : undefined} aria-colspan={merge ? merge.rect.c2 - c + 1 : undefined}>
						{cellLabel(r, c, focused)}
					</span>
				</div>
			)}
			{grid.cells.map((cell) => {
				const display = cell.display;
				if (!display || isEdited(editing, cell.r, cell.c)) return null;
				if (!display.cell?.note && (display.cell?.image || !display.check && !display.link)) return null;
				return <GridCellControl key={cellId(cell.r, cell.c)} data={data} cell={cell} display={display} linkActive={cell.r === active.r && cell.c === active.c} />;
			})}
		</div>
	);
});
