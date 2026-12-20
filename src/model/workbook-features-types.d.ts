import type { Rect } from "../engine/address";

export type SheetAxis = "r" | "c";
export type AxisGroup = { id: string; start: number; end: number; collapsed?: boolean };
export type CellShift = { k: "shift"; tab: string; axis: SheetAxis; rect: Rect; deleting: boolean };
export type SheetImage = { src: string; alt: string };
export type FloatingImage = SheetImage & { id: string; at: { r: number; c: number }; width: number; height: number };
export type NamedFunction = { args: string[]; formula: string; description?: string };
