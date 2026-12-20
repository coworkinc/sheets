import type { ComponentPropsWithoutRef } from "react";
import type { Rect } from "../engine/address";
import type { Pos, Sel } from "./grid-utils";

export type GridPointer = { clientX: number; clientY: number };

export type GridSelectionDrag = {
	kind: "select" | "col" | "row";
	pointerId: number;
	from: Pos;
	to: Pos;
	point: GridPointer;
	selection: Sel;
};

export type GridDrag = GridSelectionDrag | { kind: "fill"; pointerId: number } | { kind: "all"; pointerId: number };

export type GridSelectionLayout = {
	rows: number[] | null;
	rowY: number[];
	offsets: number[];
	frozenR: number;
	frozenC: number;
	scroll: { top: number; left: number };
};

export type GridSelectionProps = {
	layout: GridSelectionLayout;
	active: Rect;
	area: Rect | null;
	showFillHandle: boolean;
};

export type GridSelectionPreview = {
	getSnapshot: () => Rect | null;
	subscribe: (listener: () => void) => () => void;
	show: (area: Rect | null) => void;
};

export type GridSelectionCellProps = ComponentPropsWithoutRef<"div"> & {
	className: string;
	bounds: Rect;
	active: boolean;
	selected: boolean;
	preview: GridSelectionPreview;
};
