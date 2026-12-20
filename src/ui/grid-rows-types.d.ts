import type { RefObject } from "react";
import type { Calc } from "../engine/calc";
import type { Merge, Style, TabData, Validation } from "../model/types";

export type WrappedCell = {
	key: string;
	firstRow: number;
	lastRow: number;
	width: number;
	text: string;
	style: Style;
};

export type WrappedRowsInput = {
	tabId: string;
	cells: TabData;
	calc: Calc;
	version: number;
	locale: string;
	currency?: string;
	columns: number[];
	rows: number[] | null;
	mergeAt: Map<number, Merge>;
	validation?: Validation[];
	sheetStyle?: Style;
};

export type WrappedRowsOptions = WrappedRowsInput & { host: RefObject<HTMLDivElement | null>; pending: boolean };

export type RowScrollLayout = { tabId: string; rows: number[] | null; offsets: number[]; frozenCount: number };

export type GridRowNumbersProps = {
	rows: number[] | null;
	offsets: number[];
	first: number;
	last: number;
	selectedFirst: number;
	selectedLast: number;
};

export type SelectionAxisSegment = { start: number; size: number; startEdge: boolean; endEdge: boolean; pinned?: boolean };
