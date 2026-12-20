import type { CSSProperties } from "react";
import type { BorderEdge, BorderLine } from "../model/formatting-types";
import type { TabData } from "../model/types";
import type { Rect } from "../engine/address";

export type GridBordersProps = { cells: TabData; rect: Rect; offsets: number[]; rowOffsets: number[]; rowIndex: number };
export type BorderSegment = { key: string; edge: BorderEdge; line: BorderLine; position: CSSProperties };
