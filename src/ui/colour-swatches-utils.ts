import { PALETTE_COLOURS } from "../model/formatting";
import type { CellColour } from "../model/formatting-types";
import type { Tone } from "../model/types";
import { FILL_TONE, TEXT_TONE, TONES } from "./grid-utils";

export const CELL_COLOURS: readonly CellColour[] = [...TONES, ...(Object.keys(PALETTE_COLOURS) as (keyof typeof PALETTE_COLOURS)[])];

const toneLabels: Record<Tone, string> = { danger: "Red", warning: "Amber", success: "Green", accent: "Blue", muted: "Grey" };

export const CELL_INK: Record<CellColour, string> = {
	...TEXT_TONE,
	graphite: "text-sheet-graphite", silver: "text-sheet-silver", coral: "text-sheet-coral", orange: "text-sheet-orange", lime: "text-sheet-lime",
	teal: "text-sheet-teal", cyan: "text-sheet-cyan", indigo: "text-sheet-indigo", violet: "text-sheet-violet", rose: "text-sheet-rose",
};

export const CELL_FILL: Record<CellColour, string> = {
	...FILL_TONE,
	graphite: "bg-sheet-graphite-fill", silver: "bg-sheet-silver-fill", coral: "bg-sheet-coral-fill", orange: "bg-sheet-orange-fill", lime: "bg-sheet-lime-fill",
	teal: "bg-sheet-teal-fill", cyan: "bg-sheet-cyan-fill", indigo: "bg-sheet-indigo-fill", violet: "bg-sheet-violet-fill", rose: "bg-sheet-rose-fill",
};

export const COLOUR_LABEL: Record<CellColour, string> = {
	...toneLabels,
	graphite: PALETTE_COLOURS.graphite.label, silver: PALETTE_COLOURS.silver.label, coral: PALETTE_COLOURS.coral.label, orange: PALETTE_COLOURS.orange.label, lime: PALETTE_COLOURS.lime.label,
	teal: PALETTE_COLOURS.teal.label, cyan: PALETTE_COLOURS.cyan.label, indigo: PALETTE_COLOURS.indigo.label, violet: PALETTE_COLOURS.violet.label, rose: PALETTE_COLOURS.rose.label,
};
