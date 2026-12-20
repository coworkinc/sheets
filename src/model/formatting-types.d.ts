import type { PALETTE_COLOURS, BORDER_EDGES, BORDER_STROKES } from "./formatting";
import type { Tone } from "./types";

export type CellColour = Tone | keyof typeof PALETTE_COLOURS;
export type BorderEdge = typeof BORDER_EDGES[number];
export type BorderStroke = typeof BORDER_STROKES[number];
export type BorderLine = { stroke: BorderStroke; colour?: CellColour };
export type CellBorders = Partial<Record<BorderEdge, BorderLine>>;
export type BorderPreset = "all" | "outer" | "inner" | "horizontal" | "vertical" | BorderEdge | "clear";
export type WrapMode = "overflow" | "wrap" | "clip";
export type MergeMode = "all" | "horizontal" | "vertical";
