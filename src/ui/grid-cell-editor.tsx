"use client";

import type { ChangeEvent, FocusEvent, KeyboardEvent } from "react";
import { cn, Input, Textarea } from "@mailflare/plugin-sdk/ui";
import type { GridCellEditorProps } from "./grid-cell-editor-types";
import { typographyClasses } from "./grid-overflow-utils";
import { cellFontSize } from "./grid-rows-utils";
import { ROW_H } from "./grid-utils";
import "./grid-cell.css";

export function GridCellEditor({ address, value, style, top, left, width, height, onChange, finish }: GridCellEditorProps) {
	const wrapped = !!style?.w;
	const onKeyDown = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
		event.stopPropagation();
		if (event.key === "Enter" && !(wrapped && event.altKey)) {
			event.preventDefault();
			finish(true, event.shiftKey ? "up" : "down");
		} else if (event.key === "Tab") {
			event.preventDefault();
			finish(true, event.shiftKey ? "left" : "right");
		} else if (event.key === "Escape") {
			event.preventDefault();
			finish(false, null);
		}
	};
	const onBlur = (event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
		if (event.relatedTarget?.closest("[data-formula]")) return;
		finish(true, null);
	};
	const props = {
		autoFocus: true,
		"aria-label": "Edit " + address,
		"data-nopick": true,
		value,
		onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
		onKeyDown,
		onBlur,
		style: { top, left, width: wrapped ? width : Math.max(width, 140), height: wrapped ? height : ROW_H, fontSize: wrapped ? cellFontSize(style) : undefined },
	};
	const frame = "sheet-pad absolute z-40 rounded-none border-accent bg-surface px-1 py-0 text-xs shadow-none focus-visible:border-focus";
	return wrapped ? (
		<Textarea {...props} rows={1} className={cn(frame, "block min-h-0 resize-none whitespace-pre-wrap wrap-anywhere leading-tight focus-visible:ring-0", typographyClasses(style))} />
	) : (
		<Input {...props} className={cn(frame, "h-5")} />
	);
}
