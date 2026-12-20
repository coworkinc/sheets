"use client";

import { useEffect, useRef, useState } from "react";
import { Button, cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger, Input, ToolbarButton } from "@mailflare/plugin-sdk/ui";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Copy, Eye, EyeOff, FileSpreadsheet, List, Palette, Pencil, Plus, Trash2 } from "@mailflare/plugin-sdk/host/components/icons";
import { cellCol, cellRow } from "../engine/address";
import { formatValue } from "../engine/format";
import { newTab, nextTabName } from "../model/state";
import type { Op, TabMeta } from "../model/types";
import { useT } from "./api";
import { ColourSwatches } from "./colour-swatches";
import { TEXT_TONE, TONES } from "./grid-utils";
import type { TabBarProps } from "./tab-bar-types";
import { useSelectionStats } from "./use-selection-stats";

export function TabBar({ wb, active, select, addTab, selection, selectionStatus }: TabBarProps) {
	const t = useT();
	const totals = useSelectionStats(wb, active, selection);
	const stats = totals?.count ? t("Sum {sum} · Average {avg} · Count {count}", { sum: formatValue(totals.sum, { fmt: "number" }).text, avg: formatValue(totals.sum / totals.count, { fmt: "number" }).text, count: totals.count }) : "";
	const [renaming, setRenaming] = useState<string | null>(null);
	const [name, setName] = useState("");
	const activeTab = useRef<HTMLDivElement>(null);
	const state = wb.state!;
	const tabs = state.doc.tabs;
	useEffect(() => {
		activeTab.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [active]);

	const rename = (tab: TabMeta) => {
		const next = name.trim();
		setRenaming(null);
		if (next && next !== tab.name) wb.commit([{ k: "tabMeta", id: tab.id, patch: { name: next } }], "Rename tab");
	};

	const duplicate = (tab: TabMeta) => {
		const copy = newTab(nextTabName(state.doc, tab.name + " copy "));
		copy.name = tab.name.slice(0, 24) + " copy";
		let n = 2;
		while (tabs.some((item) => item.name.toLowerCase() === copy.name.toLowerCase())) copy.name = tab.name.slice(0, 22) + " copy " + n++;
		const ops: Op[] = [{ k: "tabAdd", meta: { ...copy, ...(tab.colW ? { colW: { ...tab.colW } } : {}), ...(tab.style ? { style: { ...tab.style } } : {}) }, index: tabs.indexOf(tab) + 1 }];
		for (const [id, cell] of state.data.get(tab.id) ?? []) ops.push({ k: "set", tab: copy.id, r: cellRow(id), c: cellCol(id), p: { i: cell.i ?? null, n: cell.n ?? null, d: cell.d ?? null, s: cell.s ?? null, ...(cell.note && { note: cell.note }), ...(cell.image && { image: cell.image }) } });
		wb.commit(ops, "Duplicate tab");
		select(copy.id);
	};

	return (
		<div className="flex h-8 min-w-0 shrink-0 items-center gap-1 border-t border-line bg-surface-subtle px-2">
			{wb.editable && (
				<ToolbarButton label={t("Add tab")} icon={<Plus className="size-4" />} onClick={addTab} className="size-6 rounded-md" />
			)}
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<ToolbarButton label={t("All sheets")} icon={<List className="size-4" />} className="size-6 rounded-md data-[state=open]:bg-accent-tint" />
				</DropdownMenuTrigger>
				<DropdownMenuContent density="compact" align="start" side="top">
					{tabs.filter((tab) => !tab.hidden || tab.id === active).map((tab) => (
						<DropdownMenuItem
							key={tab.id}
							aria-current={tab.id === active ? "true" : undefined}
							icon={<FileSpreadsheet className="size-4" />}
							onSelect={() => { if (tab.id !== active) select(tab.id); }}
						>
							<span className="flex items-center justify-between gap-2"><span>{tab.name}</span><Check aria-hidden className={cn("size-4 shrink-0", tab.id === active ? "text-accent" : "invisible")} /></span>
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
			<div className="flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-0.5" role="tablist" aria-label={t("Tabs")}>
			{tabs.map((tab, index) => {
				const current = tab.id === active;
				if (tab.hidden && !current) return null;
				return (
					<div key={tab.id} ref={current ? activeTab : undefined} className={cn("flex shrink-0 items-center rounded-md pr-1", current ? "bg-accent-tint text-accent-strong hover:bg-accent-selected" : "hover:bg-surface-muted")}>
						{renaming === tab.id ? (
							<Input autoFocus className="h-6 w-28 rounded-md border-line bg-surface px-2 py-0 text-xs shadow-none focus-visible:border-focus" value={name} onChange={(event) => setName(event.target.value)} onBlur={() => rename(tab)} onKeyDown={(event) => { if (event.key === "Enter") rename(tab); if (event.key === "Escape") setRenaming(null); }} aria-label={t("Tab name")} />
						) : (
							<Button variant="ghost" size="sm" role="tab" aria-selected={current} className={cn("h-6 rounded-md px-2 text-xs hover:bg-transparent", current && "font-semibold", tab.color && TEXT_TONE[tab.color])} onClick={() => select(tab.id)} onDoubleClick={() => { if (wb.editable) { setName(tab.name); setRenaming(tab.id); } }}>{tab.name}</Button>
						)}
						{wb.editable && renaming !== tab.id && (
							<DropdownMenu>
								<DropdownMenuTrigger asChild><ToolbarButton label={t("Tab options")} icon={<ChevronDown className="size-2.5" strokeWidth={2.5} />} className="size-6 rounded-md p-0 hover:before:bg-transparent data-[state=open]:bg-accent-selected" /></DropdownMenuTrigger>
								<DropdownMenuContent density="compact" align="start" side="top">
									<DropdownMenuItem icon={<Pencil className="size-4" />} onSelect={() => { setName(tab.name); setRenaming(tab.id); }}>{t("Rename")}</DropdownMenuItem>
									<DropdownMenuItem icon={<Copy className="size-4" />} onSelect={() => duplicate(tab)}>{t("Duplicate")}</DropdownMenuItem>
									<DropdownMenuItem icon={<ArrowLeft className="size-4" />} disabled={index === 0} onSelect={() => wb.commit([{ k: "tabMove", id: tab.id, index: index - 1 }], "Move tab")}>{t("Move left")}</DropdownMenuItem>
									<DropdownMenuItem icon={<ArrowRight className="size-4" />} disabled={index === tabs.length - 1} onSelect={() => wb.commit([{ k: "tabMove", id: tab.id, index: index + 1 }], "Move tab")}>{t("Move right")}</DropdownMenuItem>
									<DropdownMenuItem icon={<EyeOff className="size-4" />} disabled={tabs.filter((item) => !item.hidden).length < 2} onSelect={() => { const other = current ? tabs.find((item) => item.id !== tab.id && !item.hidden) : undefined; wb.commit([{ k: "tabMeta", id: tab.id, patch: { hidden: 1 } }], "Hide tab"); if (other) select(other.id); }}>{t("Hide")}</DropdownMenuItem>
									<DropdownMenuSeparator />
									<DropdownMenuSub>
										<DropdownMenuSubTrigger icon={<Palette className="size-4" />}>{t("Tab colour")}</DropdownMenuSubTrigger>
										<DropdownMenuSubContent density="compact"><ColourSwatches options={TONES} mode="text" value={tab.color} resetLabel={t("No colour")} onSelect={(tone) => wb.commit([{ k: "tabMeta", id: tab.id, patch: { color: tone ?? null } }], "Colour tab")} /></DropdownMenuSubContent>
									</DropdownMenuSub>
									<DropdownMenuSeparator />
									<DropdownMenuItem icon={<Trash2 className="size-4" />} destructive disabled={tabs.length < 2} onSelect={() => { if (window.confirm(t("Delete the tab {name}? You can undo this.", { name: tab.name }))) { const other = current ? tabs.find((item) => item.id !== tab.id && !item.hidden) : undefined; wb.commit([{ k: "tabDel", id: tab.id }], "Delete tab"); if (other) select(other.id); } }}>{t("Delete")}</DropdownMenuItem>
								</DropdownMenuContent>
							</DropdownMenu>
						)}
					</div>
				);
			})}
			</div>
			{tabs.some((tab) => tab.hidden) && (
				<DropdownMenu>
					<DropdownMenuTrigger asChild><ToolbarButton label={t("Hidden sheets")} icon={<EyeOff className="size-4" />} className="size-6 rounded-md data-[state=open]:bg-accent-tint" /></DropdownMenuTrigger>
					<DropdownMenuContent density="compact" side="top">{tabs.filter((tab) => tab.hidden).map((tab) => <DropdownMenuItem key={tab.id} icon={<Eye className="size-4" />} onSelect={() => { wb.commit([{ k: "tabMeta", id: tab.id, patch: { hidden: null } }], "Show tab"); select(tab.id); }}>{tab.name}</DropdownMenuItem>)}</DropdownMenuContent>
				</DropdownMenu>
			)}
			<div role="status" className="flex max-w-1/2 items-center gap-2 whitespace-nowrap border-l border-line pl-2 text-xs tabular-nums" title={stats || selectionStatus}>
				<span className={cn("truncate", stats && "sr-only")}>{selectionStatus}</span>
				{stats && <span className="truncate font-medium">{stats}</span>}
			</div>
		</div>
	);
}
