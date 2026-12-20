import type { GridPointer } from "./grid-selection-types";
import type { ToolbarCommand } from "./toolbar-types";

export type GridMenuKind = "cell" | "r" | "c" | "sheet";

export type GridMenuTarget = GridPointer & { tabId: string; kind: GridMenuKind };

export type GridContextMenuProps = {
	target: GridMenuTarget | null;
	commands: ToolbarCommand[];
	close: () => void;
	focusGrid: () => void;
};
