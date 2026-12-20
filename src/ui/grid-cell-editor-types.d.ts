import type { Style } from "../model/types";

export type GridCellEditorProps = {
	address: string;
	value: string;
	style: Style | undefined;
	top: number | string;
	left: number | string;
	width: number;
	height: number;
	onChange: (value: string) => void;
	finish: (save: boolean, move?: "down" | "right" | "left" | "up" | null) => void;
};
