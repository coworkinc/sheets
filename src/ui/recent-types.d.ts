import type { WorkbookSummary } from "../server/types";

export type WorkbookView = "recent" | "starred" | "owned" | "shared" | "trash";

export type WorkbookOpenHistory = { userId: string; opened: Map<string, number> };

export type WorkbookSettingsPatch = { title?: string; starred?: boolean; trashed?: boolean };

export type WorkbookNameAction = "rename" | "duplicate";

export type WorkbookActionsProps = {
	book: WorkbookSummary;
	onChange: () => Promise<void>;
	onError: (message: string) => void;
};

export type RecentWorkbooksProps = Omit<WorkbookActionsProps, "book"> & {
	books: WorkbookSummary[] | null;
	search: string;
};
