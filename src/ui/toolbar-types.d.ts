import type { TabMeta } from "../model/types";
import type { FilterSpec } from "./dialogs";
import type { GridMenuTarget } from "./grid-context-menu-types";
import type { Sel } from "./grid-utils";
import type { SheetViewOptions } from "./menu-command-types";
import type { WorkbookApi } from "./use-workbook";
import type { ImageDialogRequest } from "./workbook-feature-dialog-types";

export type SheetDialog = "find" | "findInSheet" | "validation" | "condition" | "names" | "namedFunctions" | "filter" | "editFilter" | "filterViews" | "chart" | "pivot" | "protect" | "refresh" | "merge" | "link";

export type SheetsToolbarProps = {
	wb: WorkbookApi;
	tab: TabMeta;
	sel: Sel;
	setSel: (sel: Sel) => void;
	open: (dialog: SheetDialog) => void;
	hasFilter: boolean;
	clearFilter: () => void;
	focusGrid: () => void;
	gridMenu: GridMenuTarget | null;
	closeGridMenu: () => void;
	zoom: number;
	setZoom: (value: number) => void;
	showGridlines: boolean;
	setShowGridlines: (show: boolean) => void;
	addTab: () => void;
	renameWorkbook: () => void;
	openHistory: () => void;
	openShare: () => void;
	openComment: () => void;
	insertFunction: (name: string) => void;
	menusHidden: boolean;
	setMenusHidden: (hidden: boolean) => void;
	viewOptions: SheetViewOptions;
	setViewOption: (option: keyof SheetViewOptions, shown: boolean) => void;
	showComments: () => void;
	selectTab: (id: string) => void;
	onVersionNamed: () => void;
	onShowMailSource?: () => void;
	onEmailLink?: () => Promise<void>;
	onAsk?: (prompt: string) => void;
	onReview: () => void;
	openImage: (placement: ImageDialogRequest["placement"]) => void;
};
import type { ReactNode, RefObject } from "react";

export type SheetMenusProps = { label: string; children: ReactNode };

export type SheetMenusState = {
	openMenu: string | null;
	activeMenu: RefObject<string | null>;
	activateMenu: (menu: string | null) => void;
};

export type SheetToolbarAction = {
	id: string;
	label: string;
	icon: ReactNode;
	onSelect: () => void;
	disabled?: boolean;
	pressed?: boolean;
};

export type ToolbarOption = {
	id: string;
	label: string;
	icon: ReactNode;
	selected: boolean;
	onSelect: () => void;
	detail?: string;
	className?: string;
};

export type ToolbarPickerProps = {
	label: string;
	value: ReactNode;
	options: ToolbarOption[];
	disabled?: boolean;
	showChevron?: boolean;
	className?: string;
	children?: ReactNode;
};

export type ToolbarPickerSubmenuProps = Omit<ToolbarPickerProps, "className" | "showChevron"> & { icon: ReactNode };

export type ToolbarCommand = Pick<SheetToolbarAction, "id" | "label" | "disabled" | "onSelect" | "icon"> & { requiresGesture?: boolean };
export type SavedFilterView = { name: string; spec: FilterSpec };
