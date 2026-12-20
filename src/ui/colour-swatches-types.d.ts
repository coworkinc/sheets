import type { CellColour } from "../model/formatting-types";

export type ColourSwatchesProps<T extends CellColour> = {
	value?: T;
	options: readonly T[];
	mode: "text" | "fill";
	resetLabel: string;
	keepOpen?: boolean;
	onSelect: (tone: T | undefined) => void;
};
