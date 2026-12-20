import type { Calc } from "../engine/calc";
import type { Merge, TabData, TabMeta } from "../model/types";
import type { Editing } from "./grid-utils";

export type GridOverflowProps = {
	tab: TabMeta;
	cells: TabData;
	calc: Calc;
	/** Invalidates the rendered row after an in-place workbook update. */
	version: number;
	mergeAt: Map<number, Merge>;
	editing: Editing | null;
	row: number;
	top: number;
	height: number;
	firstCol: number;
	lastCol: number;
	offsets: number[];
	xOf: (c: number) => number;
	frozenRow: boolean;
};
