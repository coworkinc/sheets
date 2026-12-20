import type { RemoteBatch } from "../model/types";
import type { Meta, Person } from "./use-workbook";

export type WorkbookSyncResponse = Meta & {
	revision: number;
	ops: RemoteBatch[];
	reload: boolean;
	presence: Person[];
};

export type WorkbookSyncOutcome = "defer" | "stop" | void;

export type WorkbookSyncOptions = {
	workbookId: string;
	getRevision: () => number;
	isSaving: () => boolean;
	sync: (signal: AbortSignal) => Promise<WorkbookSyncOutcome>;
};
