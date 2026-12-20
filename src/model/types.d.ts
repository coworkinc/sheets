import type { Rect } from "../engine/address";
import type { NumFmt } from "../engine/format";
import type { CellBorders, CellColour } from "./formatting-types";
import type { AxisGroup, CellShift, FloatingImage, NamedFunction, SheetAxis, SheetImage } from "./workbook-features-types";
import type { SheetDrawing } from "./drawing-types";
import type { FunctionImportEntry } from "./function-import-types";

/** Colours are names, drawn with the app's own tokens, so a workbook follows the theme. */
export type Tone = "danger" | "warning" | "success" | "accent" | "muted";
export type TextRotation = number | "stack";
export type Style = { b?: 1; i?: 1; u?: 1; s?: 1; c?: CellColour; bg?: CellColour; a?: "l" | "c" | "r"; va?: "t" | "m" | "b"; w?: 1; ov?: 1; bd?: 1; edges?: CellBorders; fs?: number; ff?: "serif" | "mono"; rot?: TextRotation };
/** Where a value came from: a message and the line of its text. */
export type SourceField = "number" | "unitPrice" | "shipping" | "currency";
export type Source = { m: string; l: number; f?: SourceField };
export type Cell = { i?: string; n?: NumFmt; d?: number; s?: Style; src?: Source; link?: string; note?: string; image?: SheetImage };

export type Validation = { id: string; rect: Rect; kind: "list" | "check"; items?: string[] };
export type Condition = { id: string; rect: Rect; rule: "gt" | "lt" | "eq" | "ne" | "contains" | "empty"; a: string; bg?: Tone; c?: Tone };
export type Merge = { id: string; rect: Rect };
/** A range only its owner (and the people listed) may change. */
export type Lock = { id: string; rect: Rect; note?: string };
export type ChartKind = "column" | "bar" | "line" | "area" | "pie" | "scatter" | "combo" | "histogram" | "donut";
/** Where the legend sits. Omitted means along the bottom when there is more than one series. */
export type LegendPlace = "none" | "bottom" | "top" | "left" | "right";
/** `rect` is the data; its first row and column are labels when `header` is set. `at` is the cell the chart's top-left sits on. */
export type Chart = {
	id: string;
	rect: Rect;
	kind: ChartKind;
	title?: string;
	subtitle?: string;
	header: boolean;
	byRow?: boolean;
	stacked?: boolean;
	/** 100% stacked. A negative value turns this off and the chart stacks the raw numbers. */
	percent?: boolean;
	legend?: LegendPlace;
	smooth?: boolean;
	/** Line and area: steps across, then up, instead of a straight segment. */
	step?: boolean;
	labels?: boolean;
	/** false hides gridlines and keeps the axis labels. Omitted means shown. */
	grid?: boolean;
	/** Combo: the last series is a line on its own axis at the right. */
	dual?: boolean;
	xTitle?: string;
	yTitle?: string;
	yMin?: number;
	yMax?: number;
	at: { r: number; c: number };
	w: number;
	h: number;
};
export type TabMeta = {
	id: string;
	name: string;
	color?: Tone;
	hidden?: 1;
	colW?: Record<string, number>;
	frozenR?: number;
	frozenC?: number;
	valid?: Validation[];
	cond?: Condition[];
	merges?: Merge[];
	locks?: Lock[];
	charts?: Chart[];
	rowGroups?: AxisGroup[];
	columnGroups?: AxisGroup[];
	images?: FloatingImage[];
	drawings?: SheetDrawing[];
	/** Formatting for cells that do not set their own. A whole-sheet change is stored here. */
	style?: Style;
};
export type Doc = { tabs: TabMeta[]; names: Record<string, string>; currency?: string; namedFunctions?: Record<string, NamedFunction> };
export type TabData = Map<number, Cell>;
export type State = { doc: Doc; data: Map<string, TabData> };

export type CellPatch = { i?: string | null; n?: NumFmt | null; d?: number | null; s?: Style | null; src?: Source | null; link?: string | null; note?: string | null; image?: SheetImage | null };
export type TabPatch = { name?: string; color?: Tone | null; hidden?: 1 | null; colW?: Record<string, number> | null; frozenR?: number | null; frozenC?: number | null; valid?: Validation[] | null; cond?: Condition[] | null; merges?: Merge[] | null; locks?: Lock[] | null; charts?: Chart[] | null; style?: Style | null; rowGroups?: AxisGroup[] | null; columnGroups?: AxisGroup[] | null; images?: FloatingImage[] | null; drawings?: SheetDrawing[] | null };

export type Op =
	| { k: "set"; tab: string; r: number; c: number; p: CellPatch; prev?: string | null }
	| { k: "ins" | "del"; tab: string; axis: "r" | "c"; at: number; n: number }
	| CellShift
	| { k: "axisGroup"; tab: string; axis: SheetAxis; id: string; group: AxisGroup | null }
	| { k: "floatingImage"; tab: string; id: string; image: FloatingImage | null }
	| { k: "drawing"; tab: string; id: string; drawing: SheetDrawing | null }
	| { k: "namedFunction"; name: string; definition: NamedFunction | null }
	| { k: "importFunctions"; entries: FunctionImportEntry[] }
	| { k: "tabAdd"; meta: TabMeta; index: number }
	| { k: "tabDel"; id: string }
	| { k: "tabMeta"; id: string; patch: TabPatch }
	| { k: "tabMove"; id: string; index: number }
	| { k: "names"; names: Record<string, string> }
	| { k: "currency"; code: string };

export type Conflict = { tab: string; r: number; c: number; theirs: Cell | null };
export type ApplyResult = {
	/** Operations that took effect, in order. */
	applied: Op[];
	/** Operations that restore the earlier state, ready to apply in this order. */
	inverse: Op[];
	conflicts: Conflict[];
	structural: boolean;
	/** `[tab, row, col]` of every cell whose value or formula may have changed; empty for structural changes. */
	changed: [string, number, number][];
	/** Set when rows or columns moved, tabs changed or names changed, so cached results are unusable. */
	reset: boolean;
};

/** A batch of operations a person made in one step. */
export type Batch = { id: string; base: number; label: string; ops: Op[]; proposal?: string };
export type RemoteBatch = { revision: number; opId: string; actorId: string; actorName: string; label: string; ops: Op[]; at: number };
