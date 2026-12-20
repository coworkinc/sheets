import type { ReactNode } from "react";
import type { BorderLine, BorderPreset, BorderStroke, CellColour, MergeMode, WrapMode } from "../model/formatting-types";

export type FormattingMenuProps = { label: string; icon?: ReactNode; disabled?: boolean; children: ReactNode };
export type FormattingMenuTriggerProps = FormattingMenuProps & { icon: ReactNode; className?: string };
export type BorderItemsProps = { line: BorderLine; onPreset: (preset: BorderPreset) => void; onStroke: (stroke: BorderStroke) => void; onColour: (colour: CellColour | undefined) => void; wide: boolean; tall: boolean };
export type MergeItemsProps = { onMerge: (mode: MergeMode) => void; onUnmerge: () => void; wide: boolean; tall: boolean; hasMerge: boolean };
export type WrapItemsProps = { value: WrapMode; onSelect: (mode: WrapMode) => void };
