import type { Rect } from "../engine/address";
import type { V } from "../engine/values";
import type { Cell, TabMeta } from "../model/types";
import type { WorkbookApi } from "./use-workbook";

export type PasteMode = "all" | "values" | "formats" | "formulas" | "conditional" | "validation" | "transpose" | "widths" | "withoutBorders";
export type SheetClipboardReader = Clipboard & { read(options: { unsanitized: string[] }): Promise<ClipboardItem[]> };
export type SheetClipboard = {
	r: number;
	c: number;
	grid: (Cell | undefined)[][];
	values: V[][];
	text: string;
	colW: TabMeta["colW"];
	sheetStyle: TabMeta["style"];
	validation: TabMeta["valid"];
	conditions: TabMeta["cond"];
};

export type SheetMenuSelection = { wb: WorkbookApi; tab: TabMeta; rect: Rect; locale: string };
export type SheetMenuDialog = "new" | "copy" | "import" | "version" | "details" | "settings" | "note" | "dropdown" | "emoji" | "spelling" | "sort" | "split" | "alternating" | "statistics" | "shortcuts" | "functions" | "help";

export type SheetMenuDialogProps = {
	action: SheetMenuDialog;
	selection: SheetMenuSelection;
	dataArea: Rect;
	activeCell: { r: number; c: number };
	onClose: () => void;
	onVersionNamed: () => void;
};
export type SheetViewOptions = {
	formulaBar: boolean;
	formulas: boolean;
	protectedRanges: boolean;
};
