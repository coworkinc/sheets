import type { FloatingImage } from "../model/workbook-features-types";
import type { TabMeta } from "../model/types";
import type { Pos } from "./grid-utils";
import type { WorkbookApi } from "./use-workbook";

export type ImageDialogRequest = { placement: "cell" | "floating"; at: Pos; existing?: FloatingImage };
export type FeatureDialogProps = { wb: WorkbookApi; tab: TabMeta; onClose: () => void };
export type ImageDialogProps = FeatureDialogProps & { request: ImageDialogRequest };
