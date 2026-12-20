import type { FilterSpec } from "./dialogs";

export type WorkbookPageProps = { params: { id: string } };
export type TabFilter = { tabId: string; spec: FilterSpec | null };
