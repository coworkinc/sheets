"use client";

import { cn, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger, ToolbarButton } from "@mailflare/plugin-sdk/ui";
import { ArrowRight, ArrowsDownUp, ArrowsLeftRight, CellMerge, CircleX, Columns2, CornerDownRight, Palette, Square, Table } from "@mailflare/plugin-sdk/host/components/icons";
import { BORDER_STROKES, borderEdgesAt } from "../model/formatting";
import { useT } from "./api";
import { ColourSwatches } from "./colour-swatches";
import { CELL_COLOURS, COLOUR_LABEL } from "./colour-swatches-utils";
import type { BorderItemsProps, FormattingMenuProps, FormattingMenuTriggerProps, MergeItemsProps, WrapItemsProps } from "./formatting-menus-types";
import { BORDER_LABEL, BORDER_PLACEMENTS, WRAP_OPTIONS } from "./formatting-menus-utils";
import { EDGE_WIDTH, LINE_STYLE } from "./grid-borders-utils";
import { TOOLBAR_BUTTON } from "./toolbar-utils";

export function FormattingMenu({ label, icon, disabled, className, children }: FormattingMenuTriggerProps) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild><ToolbarButton label={label} disabled={disabled} icon={icon} className={cn(TOOLBAR_BUTTON, className)} /></DropdownMenuTrigger>
			<DropdownMenuContent density="compact" align="start" itemLayout="check" highlight="neutral">{children}</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function FormattingSubmenu({ label, icon, disabled, children }: FormattingMenuProps) {
	return (
		<DropdownMenuSub>
			<DropdownMenuSubTrigger icon={icon} disabled={disabled}>{label}</DropdownMenuSubTrigger>
			<DropdownMenuSubContent density="compact">{children}</DropdownMenuSubContent>
		</DropdownMenuSub>
	);
}

export function BorderItems({ line, onPreset, onStroke, onColour, wide, tall }: BorderItemsProps) {
	const t = useT();
	const preview = { r1: 0, r2: 1, c1: 0, c2: 1 };
	return (
		<>
			<div className="grid grid-cols-3 gap-0.5 px-1 py-1">
				{BORDER_PLACEMENTS.map(({ value, label, needs }) => (
					<DropdownMenuItem key={value} inset={false} aria-label={t(label)} title={t(label)} textValue={t(label)} className="aspect-square justify-center !p-0" disabled={needs === "wide" ? !wide : needs === "tall" ? !tall : needs === "area" ? !wide && !tall : false} onSelect={() => onPreset(value)}>
						<span aria-hidden className="grid size-5 grid-cols-2 grid-rows-2 rounded-sm border border-dashed border-line-strong text-fg-body">
							{[0, 1, 2, 3].map((index) => <span key={index} className={cn("border-solid border-current", borderEdgesAt(value, preview, index >> 1, index % 2).map((edge) => EDGE_WIDTH[edge].thin))} />)}
						</span>
					</DropdownMenuItem>
				))}
			</div>
			<DropdownMenuItem icon={<CircleX className="size-4" />} onSelect={() => onPreset("clear")}>{t("Clear borders")}</DropdownMenuItem>
			<DropdownMenuSeparator />
			<FormattingSubmenu label={line.colour ? t("Border colour ({colour})", { colour: t(COLOUR_LABEL[line.colour]) }) : t("Border colour")} icon={<Palette className="size-4" />}>
				<ColourSwatches options={CELL_COLOURS} value={line.colour} mode="text" resetLabel={t("Default colour")} onSelect={onColour} keepOpen />
			</FormattingSubmenu>
			<FormattingSubmenu label={t("Line style")} icon={<Table className="size-4" />}>
				{BORDER_STROKES.map((stroke) => (
					<DropdownMenuCheckboxItem key={stroke} icon={<span className={cn("w-4 border-current", EDGE_WIDTH.top[stroke], LINE_STYLE[stroke])} />} checked={stroke === line.stroke} onSelect={(event) => { event.preventDefault(); onStroke(stroke); }}>
						{t(BORDER_LABEL[stroke])}
					</DropdownMenuCheckboxItem>
				))}
			</FormattingSubmenu>
		</>
	);
}

export function MergeItems({ onMerge, onUnmerge, tall, wide, hasMerge }: MergeItemsProps) {
	const t = useT();
	return (
		<>
			<DropdownMenuItem icon={<CellMerge className="size-4" />} disabled={!tall && !wide} onSelect={() => onMerge("all")}>{t("Merge all")}</DropdownMenuItem>
			<DropdownMenuItem icon={<ArrowsLeftRight className="size-4" />} disabled={!wide} onSelect={() => onMerge("horizontal")}>{t("Merge horizontally")}</DropdownMenuItem>
			<DropdownMenuItem icon={<ArrowsDownUp className="size-4" />} disabled={!tall} onSelect={() => onMerge("vertical")}>{t("Merge vertically")}</DropdownMenuItem>
			<DropdownMenuSeparator />
			<DropdownMenuItem icon={<Columns2 className="size-4" />} disabled={!hasMerge} onSelect={onUnmerge}>{t("Unmerge")}</DropdownMenuItem>
		</>
	);
}

export function WrapItems({ value, onSelect }: WrapItemsProps) {
	const t = useT();
	const icons = { overflow: ArrowRight, wrap: CornerDownRight, clip: Square };
	return WRAP_OPTIONS.map((option) => {
		const Icon = icons[option.value];
		return <DropdownMenuCheckboxItem key={option.value} icon={<Icon className="size-4" />} checked={value === option.value} onSelect={() => onSelect(option.value)}>{t(option.label)}</DropdownMenuCheckboxItem>;
	});
}
