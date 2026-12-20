import type { RefObject } from "react";
import type { TabMeta } from "../model/types";
import type { WorkbookApi } from "./use-workbook";

export type SheetFindMatchOptions = {
	wb: WorkbookApi;
	tabId: string;
	query: string;
	enabled?: boolean;
	matchCase?: boolean;
	formulas?: boolean;
	rows?: number[] | null;
};

type SheetFindProps = {
	wb: WorkbookApi;
	query: string;
	setQuery: (query: string) => void;
	goTo: (r: number, c: number) => void;
	onClose: () => void;
};

export type FindInSheetProps = SheetFindProps & {
	tabId: string;
	ready: boolean;
	rows: number[] | null;
	inputRef: RefObject<HTMLInputElement | null>;
	onReplace: () => void;
};

export type FindDialogProps = SheetFindProps & { open: boolean; tab: TabMeta };
