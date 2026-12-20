import type { Calc } from "../engine/calc";
import type { Merge, TabData, TabMeta } from "../model/types";
import type { GridSelectionPreview } from "./grid-selection-types";
import type { WorkbookApi } from "./use-workbook";

export type GridCellData = {
	tab: TabMeta;
	cells: TabData;
	calc: Calc;
	/** Changes when the workbook mutates its cell map or calculator in place. */
	version: number;
	locale: string;
	currency: string | undefined;
	editable: boolean;
	commit: WorkbookApi["commit"];
};

export type GridCellLayout = {
	rowY: number[];
	offsets: number[];
	frozenR: number;
	frozenC: number;
	showGridlines: boolean;
	showFormulas: boolean;
};

export type GridCellProps = {
	data: GridCellData;
	layout: GridCellLayout;
	index: number;
	r: number;
	c: number;
	merge: Merge | undefined;
	active: boolean;
	linkActive: boolean;
	editing: boolean;
	commented: boolean;
	selected: boolean;
	tinted: boolean;
	preview: GridSelectionPreview;
};
