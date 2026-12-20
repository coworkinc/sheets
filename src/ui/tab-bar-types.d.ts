import type { Sel } from "./grid-utils";
import type { WorkbookApi } from "./use-workbook";

export type TabBarProps = {
	wb: WorkbookApi;
	active: string;
	select: (id: string) => void;
	addTab: () => void;
	selection: Sel;
	selectionStatus: string;
};
