import type { Rect } from "../engine/address";
import type { V } from "../engine/values";
import type { CellColour } from "../model/formatting-types";
import type { Cell, Merge, Style } from "../model/types";
import type { GridCellData, GridCellLayout } from "./grid-cell-types";
import type { GridSelectionPreview } from "./grid-selection-types";
import type { Editing, Pos } from "./grid-utils";

export type CanvasView = GridCellLayout & {
	rows: number[] | null;
	rowIndexes: number[];
	colIndexes: number[];
	width: number;
	height: number;
	zoom: number;
	scroll: { top: number; left: number };
};

export type GridCanvasProps = {
	data: GridCellData;
	view: CanvasView;
	merges: Merge[];
	mergeAt: Map<number, Merge>;
	active: Pos;
	area: Rect | null;
	preview: GridSelectionPreview;
	editing: Editing | null;
	commented: ReadonlySet<number>;
	pending: boolean;
};

export type CanvasBox = { x: number; y: number; width: number; height: number; left: number; top: number; right: number; bottom: number };

export type CellDisplay = {
	cell: Cell | undefined;
	style: Style | undefined;
	value: V;
	text: string;
	align: "l" | "c" | "r";
	background: CellColour | undefined;
	ink: CellColour | undefined;
	check: boolean;
	link: string | undefined;
	clip: boolean;
	overflow: boolean;
};

export type CanvasCell = {
	r: number;
	c: number;
	index: number;
	bounds: Rect;
	box: CanvasBox;
	merge: boolean;
	frozen: boolean;
	display?: CellDisplay;
};

export type GridCellControlProps = {
	data: GridCellData;
	cell: CanvasCell;
	display: CellDisplay;
	linkActive: boolean;
};

export type CanvasOverflow = { box: CanvasBox; x: number; width: number; display: CellDisplay };

export type CanvasGrid = { cells: CanvasCell[]; overflow: CanvasOverflow[] };

export type CanvasTheme = {
	fill: Record<CellColour, string>;
	ink: Record<CellColour, string>;
	surface: string;
	line: string;
	muted: string;
	accent: string;
	link: string;
	warning: string;
	text: string;
	emphasis: string;
	foreground: string;
	font: string;
	serif: string;
	mono: string;
	fontSize: number;
	weight: string;
	heavy: string;
	lineHeight: number;
	paddingX: number;
	paddingY: number;
};
