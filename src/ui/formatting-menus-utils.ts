import type { BorderPreset, BorderStroke, WrapMode } from "../model/formatting-types";

export const BORDER_PLACEMENTS: { value: BorderPreset; label: string; needs?: "wide" | "tall" | "area" }[] = [
	{ value: "all", label: "All borders" },
	{ value: "outer", label: "Outer borders" },
	{ value: "inner", label: "Inner borders", needs: "area" },
	{ value: "horizontal", label: "Horizontal borders", needs: "tall" },
	{ value: "vertical", label: "Vertical borders", needs: "wide" },
	{ value: "top", label: "Top border" },
	{ value: "right", label: "Right border" },
	{ value: "bottom", label: "Bottom border" },
	{ value: "left", label: "Left border" },
];

export const BORDER_LABEL: Record<BorderStroke, string> = { thin: "Thin", medium: "Medium", dotted: "Dotted", dashed: "Dashed", double: "Double" };

export const WRAP_OPTIONS: { value: WrapMode; label: string }[] = [{ value: "overflow", label: "Overflow" }, { value: "wrap", label: "Wrap" }, { value: "clip", label: "Clip" }];
