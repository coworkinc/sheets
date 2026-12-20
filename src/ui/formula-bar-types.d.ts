import type { Sel } from "./grid-utils";

export type NamedRangeDestination = { name: string; tabId: string; selection: Sel };

export type FormulaBarProps = {
	sel: Sel;
	draft: string;
	editing: boolean;
	readOnly: boolean;
	hasSource: boolean;
	setDraft: (text: string) => void;
	beginBar: () => void;
	finish: (save: boolean, advance: boolean) => void;
	jumpTo: (sel: Sel, tabId?: string) => void;
	namedRanges: NamedRangeDestination[];
	manageNamedRanges?: () => void;
	showSource: () => void;
	display: string;
	summarize?: () => void;
};
