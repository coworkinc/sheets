"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button, cn, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger, Input, Toolbar, ToolbarButton, ToolbarGroups } from "@mailflare/plugin-sdk/ui";
import {
	AlignLeft, ArrowDown, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, Bold, CheckSquare2, ChevronDown, ChevronUp,
	ChevronsUpDown, Clock, Columns2, CornerDownRight, Download, FileCode, FileImage, FileText, FileType, FolderInput,
	Image, ImagePlus, Italic, Link2, ListFilter, LockKeyhole, Mail, MessageCircle, Minus, Palette, Pencil, Plus,
	RefreshCw, RemoveFormatting, RotateCw, Search, Share2, Strikethrough, Table, Trash2, Underline, Undo2, UploadCloud,
	AlignCenter, AlignRight, ArchiveRestore, ArrowsDownUp, ArrowsLeftRight, BadgeDollarSign, ChartBar, CircleX,
	ClipboardText, Copy, Eraser, Eye, EyeOff, FileSpreadsheet, Globe2, Hash, HelpCircle, Info, Keyboard, ListChecks,
	MathOperations, Maximize2, Note, PaintRoller, Printer, Redo2, Scissors, SelectionAll, Settings, Settings2, Shuffle,
	Sigma, Smiley, Sparkles, Square, Tag, TextAlignJustify, ZoomIn,
	GridFour,
	CellMerge,
} from "@mailflare/plugin-sdk/host/components/icons";
import { cellId, MAX_COLS, MAX_ROWS, rectArea, type Rect } from "../engine/address";
import { DEFAULT_NUMBER_DECIMALS, formatValue, NUMBER_FORMATS, type NumFmt } from "../engine/format";
import { FUNCTION_NAMES } from "../engine/functions";
import { parseInput } from "../engine/input";
import { parseCsv } from "../model/csv";
import { clearOps, dedupeOps, fillOps, formatOps, mergedStyle, selectionStyleOps, sortOps, styleOps } from "../model/edit";
import { checkboxOps, clearNoteOps, randomizeRangeOps, trimWhitespaceOps } from "../model/menu-edits";
import { borderOps, LEGACY_BORDER, mergeRanges, overlaps, withWrapMode, wrapMode } from "../model/formatting";
import type { BorderLine, BorderPreset, CellColour, MergeMode, WrapMode } from "../model/formatting-types";
import { usedExtent } from "../model/ops";
import { newId } from "../model/state";
import type { Style, TextRotation } from "../model/types";
import { axisGroups, axisLimit } from "../model/workbook-features";
import { issueText, sheetsApi, useLocale, useT } from "./api";
import { ColourSwatches } from "./colour-swatches";
import { CELL_COLOURS, CELL_INK, COLOUR_LABEL } from "./colour-swatches-utils";
import { exportCsv, exportHtml, exportOds, exportXlsx, printTab } from "./file-actions";
import { BorderItems, FormattingMenu, FormattingSubmenu, MergeItems, WrapItems } from "./formatting-menus";
import { BORDER_PLACEMENTS } from "./formatting-menus-utils";
import { GridContextMenu } from "./grid-context-menu";
import { rectOfSel, wholeSheet } from "./grid-utils";
import { SheetCommandDialog } from "./menu-command-dialogs";
import type { PasteMode, SheetMenuDialog } from "./menu-command-types";
import { copyFromMenu, pasteFromMenu, workbookLink } from "./menu-command-utils";
import { SheetMenus, useSheetMenu } from "./sheet-menus";
import type { WorkbookApi } from "./use-workbook";
import { stateFromCsv } from "./csv-import";
import { MenuCommandItems, ToolbarActionButtons, ToolbarActionItems, ToolbarOptionItems, ToolbarPicker, ToolbarPickerSubmenu } from "./toolbar-controls";
import { ToolbarNumberDialog, ToolbarSearchDialog } from "./toolbar-dialogs";
import { functionCategoryIcon, NUMBER_MENU_ICONS } from "./toolbar-menu-icons";
import type { SheetsToolbarProps, SheetToolbarAction, ToolbarCommand, ToolbarOption } from "./toolbar-types";
import { FUNCTION_CATEGORIES, NUMBER_FORMAT_EXAMPLES, NUMBER_FORMAT_LABELS, QUICK_FUNCTIONS, SHEET_CURRENCIES, SHEET_FONT_SIZES, SHEET_ZOOM_LEVELS, TOOLBAR_BUTTON } from "./toolbar-utils";
import { DecimalNuberIcon } from "./toolbarIcon";
import { PaintBucketIcon } from "@phosphor-icons/react/dist/ssr";

export function SheetsToolbar({ wb, tab, sel, setSel, open, hasFilter, clearFilter, focusGrid, gridMenu, closeGridMenu, zoom, setZoom, showGridlines, setShowGridlines, addTab, renameWorkbook, openHistory, openShare, openComment, insertFunction, menusHidden, setMenusHidden, viewOptions, setViewOption, showComments, selectTab, onVersionNamed, onShowMailSource, onEmailLink, onAsk, onReview, openImage }: SheetsToolbarProps) {
	const t = useT();
	const locale = useLocale();
	const fileInput = useRef<HTMLInputElement>(null);
	const renameOnClose = useRef(false);
	const state = wb.state!;
	const cells = state.data.get(tab.id)!;
	const rect = rectOfSel(sel);
	const active = cells.get(cellId(sel.a.r, sel.a.c));
	const activeStyle = mergedStyle(tab.style, active?.s);
	const editable = wb.editable;
	const [picker, setPicker] = useState<"commands" | "functions" | "rotation" | "zoom" | null>(null);
	const [commandDialog, setCommandDialog] = useState<SheetMenuDialog | null>(null);
	const selection = { wb, tab, rect, locale };
	const selectionStamp = `${wb.id}:${wb.version}:${editable}:${tab.id}:${rect.r1}:${rect.c1}:${rect.r2}:${rect.c2}`;
	const latestSelection = useRef(selectionStamp);
	useEffect(() => { latestSelection.current = selectionStamp; }, [selectionStamp]);
	useEffect(() => {
		const shortcut = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.isComposing || (event.target instanceof Element && event.target.closest("[role=dialog], [role=menu]"))) return;
			const mod = event.metaKey || event.ctrlKey;
			if (event.altKey && !mod && event.code === "Slash") setPicker("commands");
			else if (mod && !event.altKey && !event.shiftKey && event.code === "Slash") setCommandDialog("shortcuts");
			else if (event.ctrlKey && !event.altKey && !event.shiftKey && event.code === "Backquote") setViewOption("formulas", !viewOptions.formulas);
			else if (event.shiftKey && !mod && !event.altKey && event.code === "F2" && (editable || active?.note)) setCommandDialog("note");
			else if (event.ctrlKey && event.shiftKey && event.code === "KeyF") setMenusHidden(!menusHidden);
			else if (mod && !event.altKey && !event.shiftKey && event.code === "KeyF") open("findInSheet");
			else if (mod && !event.altKey && !event.shiftKey && event.code === "KeyK" && editable) open("link");
			else if (mod && event.altKey && event.code === "KeyM" && wb.meta.role !== "viewer") openComment();
			else return;
			event.preventDefault();
			event.stopPropagation();
		};
		window.addEventListener("keydown", shortcut, true);
		return () => window.removeEventListener("keydown", shortcut, true);
	}, [active?.note, editable, menusHidden, open, openComment, setMenusHidden, setViewOption, viewOptions.formulas, wb.meta.role]);
	const run = (ops: Parameters<WorkbookApi["commit"]>[0], label: string) => {
		wb.commit(ops, label);
		focusGrid();
	};
	const notice = (message: string) => wb.setNotice(t(message));
	const runMenuEdit = (makeOps: () => Parameters<WorkbookApi["commit"]>[0], label: string) => {
		try {
			const ops = makeOps();
			if (ops.length) run(ops, label);
			else notice("No cells changed.");
		} catch (failure) {
			notice(issueText(failure));
		}
	};
	const copy = (cut: boolean) => {
		focusGrid();
		void copyFromMenu(selection, cut, () => latestSelection.current === selectionStamp, notice);
	};
	const paste = (mode: PasteMode, label: string) => {
		focusGrid();
		void pasteFromMenu(selection, mode, label, () => latestSelection.current === selectionStamp, notice);
	};
	const [painted, setPainted] = useState<Style | null>(null);
	const [sizeText, setSizeText] = useState("");
	const [borderLine, setBorderLine] = useState<BorderLine>(LEGACY_BORDER);
	const paint = () => {
		if (!painted) return setPainted({ ...(activeStyle ?? {}) });
		run(selectionStyleOps(tab, rect, cells, () => ({ ...painted })), t("Paint format"));
		setPainted(null);
	};
	const font = (ff: "serif" | "mono" | undefined) => run(selectionStyleOps(tab, rect, cells, (style) => ({ ...style, ff })), t("Font"));
	const setSize = (fs: number) => run(selectionStyleOps(tab, rect, cells, (style) => ({ ...style, fs: fs === 10 ? undefined : fs })), t("Font size"));
	const size = (delta: number) => setSize(Math.max(6, Math.min(72, (activeStyle?.fs ?? 10) + delta)));
	const valign = (va: "t" | "m" | "b" | undefined) => run(selectionStyleOps(tab, rect, cells, (style) => ({ ...style, va })), t("Align"));
	const toggle = (flag: "b" | "i" | "u" | "s" | "bd") => run(selectionStyleOps(tab, rect, cells, (style) => ({ ...style, [flag]: activeStyle?.[flag] ? undefined : 1 })), t("Format"));
	const align = (a: "l" | "c" | "r" | undefined) => run(selectionStyleOps(tab, rect, cells, (style) => ({ ...style, a })), t("Align"));
	const tone = (key: "c" | "bg", value: CellColour | undefined) => run(selectionStyleOps(tab, rect, cells, (style) => ({ ...style, [key]: value })), t("Colour"));
	const selectWrap = (mode: WrapMode) => {
		if (rectArea(rect) > 5000) return wb.setNotice(t("Select 5,000 cells or fewer to format at once."));
		run(styleOps(tab.id, rect, cells, (style) => withWrapMode(style, mode)), t("Text wrapping"));
	};
	const setRotation = (rot: TextRotation) => {
		if (rectArea(rect) > 5000) return wb.setNotice(t("Select 5,000 cells or fewer to format at once."));
		run(styleOps(tab.id, rect, cells, ({ rot: _previous, ...style }) => rot ? { ...style, rot } : style), t("Text rotation"));
	};
	const applyBorders = (preset: BorderPreset) => {
		if (rectArea(rect) > 5000) return wb.setNotice(t("Select 5,000 cells or fewer to format at once."));
		run(borderOps(tab.id, rect, cells, preset, borderLine), preset === "clear" ? t("Clear borders") : t("Borders"));
	};
	const decimals = (delta: number) => {
		const base = active?.d ?? DEFAULT_NUMBER_DECIMALS[active?.n ?? "general"] ?? 0;
		run(formatOps(tab.id, rect, { d: Math.max(0, Math.min(10, base + delta)) }), t("Decimals"));
	};
	const dataRect = (whole = false): Rect => {
		const single = rect.r1 === rect.r2 && rect.c1 === rect.c2;
		if (!whole && !single) return rect;
		const { rows, cols } = usedExtent(cells);
		return { r1: 0, c1: 0, r2: Math.max(0, rows - 1), c2: Math.max(0, cols - 1) };
	};
	const sort = (descending: boolean, area = dataRect(), keepSources = false) => {
		const rows = Array.from({ length: area.r2 - area.r1 + 1 }, (_, i) => area.r1 + i);
		const partial = area === rect && rows.some((r) => (area.c1 > 0 && cells.get(cellId(r, area.c1 - 1))?.i !== undefined) || cells.get(cellId(r, area.c2 + 1))?.i !== undefined);
		if (partial && !window.confirm(t("There is data next to your selection that will not be sorted with it. Sort only the selection?"))) return;
		const by = Math.min(Math.max(sel.a.c, area.c1), area.c2);
		const first = Array.from({ length: area.c2 - area.c1 + 1 }, (_, j) => wb.engine!.calc.get(tab.id, area.r1, area.c1 + j));
		const second = Array.from({ length: area.c2 - area.c1 + 1 }, (_, j) => wb.engine!.calc.get(tab.id, area.r1 + 1, area.c1 + j));
		const header = first.some((value) => typeof value === "string") && first.every((value) => typeof value !== "number") && second.some((value) => typeof value === "number" || (typeof value === "string" && value !== ""));
		run(sortOps(tab.id, area, by, descending, cells, wb.engine!.calc, header, keepSources), descending ? t("Sort Z to A") : t("Sort A to Z"));
	};
	// Selecting a whole column or row means "this one", not twenty thousand.
	const rowCount = rect.r2 - rect.r1 + 1 >= MAX_ROWS ? 1 : Math.min(1000, rect.r2 - rect.r1 + 1);
	const colCount = rect.c2 - rect.c1 + 1 >= MAX_COLS ? 1 : Math.min(1000, rect.c2 - rect.c1 + 1);
	const insert = (axis: "r" | "c", after: boolean) => run([{ k: "ins", tab: tab.id, axis, at: axis === "r" ? (after ? rect.r2 + 1 : rect.r1) : after ? rect.c2 + 1 : rect.c1, n: axis === "r" ? rowCount : colCount }], axis === "r" ? t("Insert rows") : t("Insert columns"));
	const remove = (axis: "r" | "c") => run([{ k: "del", tab: tab.id, axis, at: axis === "r" ? rect.r1 : rect.c1, n: axis === "r" ? rowCount : colCount }], axis === "r" ? t("Delete rows") : t("Delete columns"));

	const merge = (mode: MergeMode = "all") => {
		if (rect.r1 === rect.r2 && rect.c1 === rect.c2) return wb.setNotice(t("Select two or more cells to merge."));
		if (rect.r2 - rect.r1 > 400 || rect.c2 - rect.c1 > 60) return wb.setNotice(t("That area is too large to merge."));
		const others = (tab.merges ?? []).filter((item) => !overlaps(item.rect, rect));
		const added = mergeRanges(rect, mode);
		if (!added.length) return;
		if (others.length + added.length > 2000) return wb.setNotice(t("This sheet has reached the limit for merged ranges."));
		run([{ k: "tabMeta", id: tab.id, patch: { merges: [...others, ...added] } }], t("Merge cells"));
	};
	const unmerge = () => {
		const kept = (tab.merges ?? []).filter((item) => !overlaps(item.rect, rect));
		run([{ k: "tabMeta", id: tab.id, patch: { merges: kept.length ? kept : null } }], t("Unmerge cells"));
	};
	const importCsv = async (file: File) => {
		const text = await file.text();
		const rows = parseCsv(text);
		if (!rows.length) return wb.setNotice(t("This file is empty."));
		if (rows.length > MAX_ROWS || rows.some((row) => row.length > MAX_COLS)) return wb.setNotice(t("This file is larger than a tab can hold."));
		const name = file.name.replace(/\.[^.]+$/, "").replace(/[\\/?*[\]:']/g, " ").slice(0, 28) || "Imported";
		wb.commit(stateFromCsv(state, rows, name), t("Import {name}", { name: file.name }));
	};
	const numberFormat = active?.n ?? "general";
	const fontSize = activeStyle?.fs ?? 10;
	// Files are made in the browser, so the server is told separately. Failing to tell it never stops the export.
	const noteExport = (kind: "xlsx" | "ods" | "csv" | "tsv" | "html" | "print") => void sheetsApi("/" + encodeURIComponent(wb.id) + "/export", "POST", { kind }).catch(() => undefined);
	const saveXlsx = () => { noteExport("xlsx"); return exportXlsx(state, wb.engine!.calc, wb.meta.title); };
	const saveOds = () => { noteExport("ods"); return exportOds(state, wb.meta.title); };
	const saveCsv = (delimiter = ",") => { noteExport(delimiter === "\t" ? "tsv" : "csv"); exportCsv(state, wb.engine!.calc, tab.id, wb.meta.title, delimiter); };
	const saveHtml = () => { noteExport("html"); exportHtml(state, wb.engine!.calc, tab.id, wb.meta.title); };
	const print = () => { noteExport("print"); printTab(state, wb.engine!.calc, tab.id, wb.meta.title); };
	const formatNumber = (format: NumFmt) => run(formatOps(tab.id, rect, { n: format }), t("Format"));
	const zoomOptions = SHEET_ZOOM_LEVELS.map((level) => ({ id: String(level), label: `${level}%`, icon: <ZoomIn className="size-4" />, selected: level === zoom, onSelect: () => setZoom(level) }));
	const numberOptions = NUMBER_FORMATS.map((format) => {
		const Icon = NUMBER_MENU_ICONS[format];
		return {
			id: format,
			label: t(NUMBER_FORMAT_LABELS[format]),
			icon: <Icon className="size-4" />,
			selected: format === numberFormat,
			onSelect: () => formatNumber(format),
			detail: format === "general" ? undefined : formatValue(NUMBER_FORMAT_EXAMPLES[format] ?? 1234.5, { fmt: format, currency: state.doc.currency, locale }).text,
		};
	});
	const fontChoices = [{ id: "sans", label: t("Default"), className: "font-sans" }, { id: "serif", label: t("Serif"), className: "font-serif" }, { id: "mono", label: t("Monospace"), className: "font-mono" }] as const;
	const fontOptions: ToolbarOption[] = fontChoices.map(({ id, label, className }) => ({ id, label, className, icon: <FileType className="size-4" />, selected: id === (activeStyle?.ff ?? "sans"), onSelect: () => font(id === "sans" ? undefined : id) }));
	const fontLabel = fontOptions.find((item) => item.selected)?.label ?? t("Default");
	const sizeOptions = SHEET_FONT_SIZES.map((value) => ({ id: String(value), label: String(value), icon: <FileType className="size-4" />, selected: value === fontSize, onSelect: () => setSize(value) }));
	const alignOptions = [
		{ id: "left", label: t("Left"), icon: <AlignLeft className="size-4" />, selected: activeStyle?.a === "l", onSelect: () => align("l") },
		{ id: "centre", label: t("Centre"), icon: <AlignCenter className="size-4" />, selected: activeStyle?.a === "c", onSelect: () => align("c") },
		{ id: "right", label: t("Right"), icon: <AlignRight className="size-4" />, selected: activeStyle?.a === "r", onSelect: () => align("r") },
		{ id: "auto", label: t("Automatic"), icon: <TextAlignJustify className="size-4" />, selected: !activeStyle?.a, onSelect: () => align(undefined) },
	];
	const valignOptions = [
		{ id: "top", label: t("Top"), icon: <ArrowUp className="size-4" />, selected: activeStyle?.va === "t", onSelect: () => valign("t") },
		{ id: "middle", label: t("Middle"), icon: <ArrowsDownUp className="size-4" />, selected: activeStyle?.va === "m", onSelect: () => valign("m") },
		{ id: "bottom", label: t("Bottom"), icon: <ArrowDownToLine className="size-4" />, selected: activeStyle?.va === "b", onSelect: () => valign("b") },
		{ id: "auto", label: t("Automatic"), icon: <TextAlignJustify className="size-4" />, selected: !activeStyle?.va, onSelect: () => valign(undefined) },
	];
	const rotation = activeStyle?.rot ?? 0;
	const rotationOptions = ([
		[0, "None", CircleX], [45, "Tilt up", ArrowUp], [-45, "Tilt down", ArrowDown], ["stack", "Stack vertically", ArrowsDownUp], [90, "Rotate up", RotateCw], [-90, "Rotate down", RotateCw],
	] as const).map(([value, label, Icon]) => ({
		id: String(value), label: t(label), icon: <Icon className="size-4" />, selected: rotation === value, onSelect: () => setRotation(value),
		detail: value ? typeof value === "number" ? `${value}°` : undefined : undefined,
	}));
	const rotationCustomItem = <DropdownMenuItem icon={<Settings2 className="size-4" />} onSelect={() => setPicker("rotation")}>{t("Custom angle…")}</DropdownMenuItem>;
	const zoomCustomItem = <DropdownMenuItem icon={<ZoomIn className="size-4" />} onSelect={() => setPicker("zoom")}>{t("Custom zoom…")}</DropdownMenuItem>;
	const menusLabel = menusHidden ? t("Show menus") : t("Hide menus");
	const findCommand: ToolbarCommand = { id: "find-in-sheet", label: t("Find in sheet"), icon: <Search className="size-4" />, onSelect: () => open("findInSheet") };
	const replaceCommand: ToolbarCommand = { id: "find", label: t("Find and replace"), icon: <Search className="size-4" />, onSelect: () => open("find") };
	const editActions: SheetToolbarAction[] = [
		{ id: "undo", label: t("Undo"), icon: <Undo2 className="size-4" />, onSelect: wb.undo, disabled: !wb.canUndo },
		{ id: "redo", label: t("Redo"), icon: <Redo2 className="size-4" />, onSelect: wb.redo, disabled: !wb.canRedo },
		{ id: "print", label: t("Print tab"), icon: <Printer className="size-4" />, onSelect: print },
		{ id: "paint", label: painted ? t("Apply copied format") : t("Paint format"), icon: <PaintRoller className={cn("size-4", painted && "text-accent")} />, onSelect: paint, disabled: !editable },
	];


	const numberActions: SheetToolbarAction[] = [
		{ id: "currency", label: t("Format as currency"), icon: "$", disabled: !editable, onSelect: () => formatNumber("currency") },
		{ id: "percent", label: t("Format as percent"), icon: "%", disabled: !editable, onSelect: () => formatNumber("percent") },
		{ id: "fewer", label: t("Fewer decimals"), icon: <DecimalNuberIcon top=".0" bottom="←" />, disabled: !editable, onSelect: () => decimals(-1) },
		{ id: "more", label: t("More decimals"), icon: <DecimalNuberIcon top=".00" bottom="→" />, disabled: !editable, onSelect: () => decimals(1) },
	];
	const emphasisActions: SheetToolbarAction[] = [
		{ id: "bold", label: t("Bold"), icon: <Bold className="size-4" />, disabled: !editable, pressed: !!activeStyle?.b, onSelect: () => toggle("b") },
		{ id: "italic", label: t("Italic"), icon: <Italic className="size-4" />, disabled: !editable, pressed: !!activeStyle?.i, onSelect: () => toggle("i") },
		{ id: "strikethrough", label: t("Strikethrough"), icon: <Strikethrough className="size-4" />, disabled: !editable, pressed: !!activeStyle?.s, onSelect: () => toggle("s") },
		{ id: "underline", label: t("Underline"), icon: <Underline className="size-4" />, disabled: !editable, pressed: !!activeStyle?.u, onSelect: () => toggle("u") },
	];
	const borderActions: SheetToolbarAction[] = [
		{ id: "border", label: activeStyle?.bd || activeStyle?.edges ? t("Remove borders") : t("Borders"), icon: <GridFour className={cn("size-4", (activeStyle?.bd || activeStyle?.edges) && "text-accent")} />, disabled: !editable, onSelect: () => activeStyle?.edges ? applyBorders("clear") : toggle("bd") },
		{ id: "merge", label: t("Merge cells"), icon: <CellMerge className="size-4" />, disabled: !editable, onSelect: () => (active && (tab.merges ?? []).some((item) => overlaps(item.rect, rect)) ? unmerge() : merge()) },
	];
	const wrapActions: SheetToolbarAction[] = [
		{ id: "wrap", label: activeStyle?.w ? t("Do not wrap text") : t("Wrap text"), icon: <CornerDownRight className={cn("size-4", activeStyle?.w && "text-accent")} />, disabled: !editable, onSelect: () => selectWrap(activeStyle?.w ? "clip" : "wrap") },
	];
	const textSwatches = <ColourSwatches options={CELL_COLOURS} value={activeStyle?.c} mode="text" resetLabel={t("Default text")} onSelect={(item) => tone("c", item)} />;
	const fillSwatches = <ColourSwatches options={CELL_COLOURS} value={activeStyle?.bg} mode="fill" resetLabel={t("No fill")} onSelect={(item) => tone("bg", item)} />;
	const wide = rect.c2 > rect.c1;
	const tall = rect.r2 > rect.r1;
	const borderItems = <BorderItems line={borderLine} wide={wide} tall={tall} onPreset={applyBorders} onStroke={(stroke) => setBorderLine((current) => ({ ...current, stroke }))} onColour={(colour) => setBorderLine((current) => ({ ...current, colour }))} />;
	const mergeItems = <MergeItems wide={wide} tall={tall} hasMerge={(tab.merges ?? []).some((item) => overlaps(item.rect, rect))} onMerge={merge} onUnmerge={unmerge} />;
	const wrapItems = <WrapItems value={wrapMode(activeStyle)} onSelect={selectWrap} />;
	const insertActions: SheetToolbarAction[] = [
		{ id: "link", label: active?.link ? t("Edit link") : t("Insert link"), icon: <Link2 className="size-4" />, onSelect: () => open("link"), disabled: !editable },
		{ id: "comment", label: t("Insert comment"), icon: <MessageCircle className="size-4" />, onSelect: openComment, disabled: wb.meta.role === "viewer" },
		{ id: "chart", label: t("Insert chart"), icon: <ChartBar className="size-4" />, onSelect: () => open("chart"), disabled: !editable },
	];
	const filterActions: SheetToolbarAction[] = [
		{ id: "filter", label: hasFilter ? t("Edit column filter") : t("Create a filter"), icon: <ListFilter className="size-4" />, pressed: hasFilter, onSelect: () => open(hasFilter ? "editFilter" : "filter") },
		{ id: "filter-views", label: t("Filter views"), icon: <ListFilter className="size-4" />, onSelect: () => open("filterViews") },
	];
	const definedFunctions = Object.keys(state.doc.namedFunctions ?? {}).sort();
	const namedFunctionCommand: ToolbarCommand = { id: "named-functions", label: t("Named functions…"), icon: <FileCode className="size-4" />, onSelect: () => open("namedFunctions") };
	const imageCommands: ToolbarCommand[] = [
		{ id: "image-in-cell", label: t(active?.image ? "Edit image in cell…" : "Insert image in cell…"), icon: <FileImage className="size-4" />, disabled: !editable, onSelect: () => openImage("cell") },
		{ id: "image-over-cells", label: t("Insert image over cells…"), icon: <ImagePlus className="size-4" />, disabled: !editable, onSelect: () => openImage("floating") },
	];
	const shiftCommands: ToolbarCommand[] = ([
		["r", false, "Insert cells and shift down", ArrowDown], ["c", false, "Insert cells and shift right", ArrowRight],
		["r", true, "Delete cells and shift up", ArrowUp], ["c", true, "Delete cells and shift left", ArrowLeft],
	] as const).map(([axis, deleting, label, Icon]) => ({ id: `shift-${axis}-${deleting}`, label: t(label), icon: <Icon className="size-4" />, disabled: !editable, onSelect: () => run([{ k: "shift", tab: tab.id, axis, rect, deleting }], t(label)) }));
	const groupCommands = ([
		["r", rect.r1, rect.r2, "Group rows", "Ungroup rows", "Collapse rows", "Expand rows", AlignLeft],
		["c", rect.c1, rect.c2, "Group columns", "Ungroup columns", "Collapse columns", "Expand columns", Columns2],
	] as const).flatMap(([axis, start, end, add, remove, collapse, expand, Icon]): ToolbarCommand[] => {
		const groups = axisGroups(tab, axis);
		const exact = groups.find((group) => group.start === start && group.end === end);
		const activeGroup = exact ?? groups.filter((group) => group.start <= start && group.end >= end).sort((a, b) => a.end - a.start - (b.end - b.start))[0];
		return [
			{ id: `group-${axis}`, label: t(add), icon: <Icon className="size-4" />, disabled: !editable || !!exact || end - start + 1 >= axisLimit(axis), onSelect: () => {
				const id = newId("group");
				run([{ k: "axisGroup", tab: tab.id, id, axis, group: { id, start, end } }], t(add));
			} },
			{ id: `toggle-group-${axis}`, label: t(activeGroup?.collapsed ? expand : collapse), icon: activeGroup?.collapsed ? <Plus className="size-4" /> : <Minus className="size-4" />, disabled: !editable || !activeGroup, onSelect: () => {
				if (activeGroup) run([{ k: "axisGroup", tab: tab.id, id: activeGroup.id, axis, group: { ...activeGroup, collapsed: !activeGroup.collapsed } }], t(activeGroup.collapsed ? expand : collapse));
			} },
			{ id: `ungroup-${axis}`, label: t(remove), icon: <Trash2 className="size-4" />, disabled: !editable || !activeGroup, onSelect: () => {
				if (activeGroup) run([{ k: "axisGroup", tab: tab.id, id: activeGroup.id, axis, group: null }], t(remove));
			} },
		];
	});
	const functionItems = (
		<>
			{QUICK_FUNCTIONS.map((name) => <DropdownMenuItem key={name} icon={<Sigma className="size-4" />} onSelect={() => requestAnimationFrame(() => insertFunction(name))}>{name}</DropdownMenuItem>)}
			<DropdownMenuSeparator />
			{Object.entries(FUNCTION_CATEGORIES).map(([label, names]) => {
				const Icon = functionCategoryIcon(label);
				return (
					<DropdownMenuSub key={label}>
						<DropdownMenuSubTrigger icon={<Icon className="size-4" />}>{t(label)}</DropdownMenuSubTrigger>
						<DropdownMenuSubContent density="compact">
							{names.split(" ").sort().map((name) => <DropdownMenuItem key={name} icon={<Icon className="size-4" />} onSelect={() => requestAnimationFrame(() => insertFunction(name))}>{name}</DropdownMenuItem>)}
						</DropdownMenuSubContent>
					</DropdownMenuSub>
				);
			})}
			{definedFunctions.length > 0 && <FormattingSubmenu label={t("Workbook functions")} icon={<FileCode className="size-4" />}>
				{definedFunctions.map((name) => <DropdownMenuItem key={name} icon={<FileCode className="size-4" />} onSelect={() => requestAnimationFrame(() => insertFunction(name))}>{name}</DropdownMenuItem>)}
			</FormattingSubmenu>}
			<DropdownMenuSeparator />
			<DropdownMenuItem icon={<Search className="size-4" />} onSelect={() => setPicker("functions")}>{t("Search functions…")}</DropdownMenuItem>
		</>
	);
	const fileCommands: ToolbarCommand[] = [
		{ id: "new-workbook", icon: <FileSpreadsheet className="size-4" />, label: t("New workbook…"), disabled: wb.saving !== "saved", onSelect: () => setCommandDialog("new") },
		{ id: "copy-workbook", icon: <Copy className="size-4" />, label: t("Make a copy…"), disabled: wb.meta.trashed || wb.saving !== "saved", onSelect: () => setCommandDialog("copy") },
		{ id: "name-version", icon: <Tag className="size-4" />, label: t("Name current version…"), disabled: !editable || wb.revision === 0 || wb.saving !== "saved", onSelect: () => setCommandDialog("version") },
		{ id: "export-html", icon: <Globe2 className="size-4" />, label: t("Web page (.html)"), onSelect: saveHtml },
		{ id: "export-pdf", icon: <FileText className="size-4" />, label: t("Save as PDF…"), onSelect: print },
		{ id: "export-ods", icon: <FileSpreadsheet className="size-4" />, label: t("OpenDocument values (.ods)"), onSelect: () => void saveOds().catch((error) => notice(issueText(error))) },
	];
	const fileImportCommand: ToolbarCommand = { id: "import-workbook", icon: <UploadCloud className="size-4" />, label: t("Import workbook…"), disabled: wb.saving !== "saved", onSelect: () => setCommandDialog("import") };
	const detailsCommand: ToolbarCommand = { id: "workbook-details", icon: <Info className="size-4" />, label: t("Workbook details…"), onSelect: () => setCommandDialog("details") };
	const settingsCommand: ToolbarCommand = { id: "workbook-settings", icon: <Settings className="size-4" />, label: t("Workbook settings…"), disabled: !editable, onSelect: () => setCommandDialog("settings") };
	const printSelectionCommand: ToolbarCommand = { id: "print-selection", icon: <Printer className="size-4" />, label: t("Print selection…"), onSelect: () => { noteExport("print"); printTab(state, wb.engine!.calc, tab.id, wb.meta.title, rect); } };
	const copyLinkCommand: ToolbarCommand = { id: "copy-workbook-link", icon: <Link2 className="size-4" />, label: t("Copy workbook link"), requiresGesture: true, onSelect: async () => {
		try { await navigator.clipboard.writeText(workbookLink(wb.id)); notice("Workbook link copied."); }
		catch { notice("Clipboard access is unavailable."); }
	} };
	const emailLinkCommand: ToolbarCommand = { id: "email-workbook-link", icon: <Mail className="size-4" />, label: t("Email a workbook link…"), disabled: !onEmailLink, onSelect: () => void onEmailLink?.() };
	const trashCommand: ToolbarCommand = { id: "trash-workbook", icon: wb.meta.trashed ? <ArchiveRestore className="size-4" /> : <Trash2 className="size-4" />, label: t(wb.meta.trashed ? "Restore workbook" : "Move to trash"), disabled: wb.meta.role !== "owner", onSelect: () => void wb.settings({ trashed: !wb.meta.trashed }) };
	const clipboardCommands: ToolbarCommand[] = [
		{ id: "cut", icon: <Scissors className="size-4" />, label: t("Cut"), disabled: !editable, requiresGesture: true, onSelect: () => copy(true) },
		{ id: "copy", icon: <Copy className="size-4" />, label: t("Copy"), requiresGesture: true, onSelect: () => copy(false) },
		{ id: "paste", icon: <ClipboardText className="size-4" />, label: t("Paste"), disabled: !editable, requiresGesture: true, onSelect: () => paste("all", t("Paste")) },
	];
	const specialPastes: ToolbarCommand[] = ([
		["values", "Paste values only", Hash], ["formats", "Paste formatting only", PaintRoller], ["formulas", "Paste formulas only", Sigma],
		["conditional", "Paste conditional formatting only", Palette], ["validation", "Paste data validation only", ListChecks],
		["transpose", "Paste transposed", RotateCw], ["widths", "Paste column widths only", ArrowsLeftRight], ["withoutBorders", "Paste all except borders", Square],
	] as const).map(([mode, label, Icon]) => ({ id: `paste-${mode}`, label: t(label), icon: <Icon className="size-4" />, disabled: !editable, requiresGesture: true, onSelect: () => paste(mode, t(label)) }));
	const rowAndColumnDeletion: ToolbarCommand[] = [
		{ id: "menu-delete-rows", icon: <Trash2 className="size-4" />, label: t("Delete selected rows"), disabled: !editable, onSelect: () => remove("r") },
		{ id: "menu-delete-columns", icon: <Trash2 className="size-4" />, label: t("Delete selected columns"), disabled: !editable, onSelect: () => remove("c") },
		{ id: "menu-delete-notes", icon: <Trash2 className="size-4" />, label: t("Delete selected notes"), disabled: !editable, onSelect: () => runMenuEdit(() => clearNoteOps(tab.id, rect, cells), t("Delete selected notes")) },
	];
	const fillCommands: ToolbarCommand[] = [
		{ id: "fill-down", icon: <ArrowDown className="size-4" />, label: t("Fill down"), disabled: !editable || !tall, onSelect: () => run(fillOps(tab.id, { ...rect, r2: rect.r1 }, rect, cells), t("Fill down")) },
		{ id: "fill-right", icon: <ArrowRight className="size-4" />, label: t("Fill right"), disabled: !editable || !wide, onSelect: () => run(fillOps(tab.id, { ...rect, c2: rect.c1 }, rect, cells), t("Fill right")) },
	];
	const viewCommands: ToolbarCommand[] = [
		{ id: "view-comments", icon: <MessageCircle className="size-4" />, label: t("Show comments"), onSelect: showComments },
		{ id: "fullscreen", icon: <Maximize2 className="size-4" />, label: t("Toggle full screen"), requiresGesture: true, onSelect: () => {
			if (!document.fullscreenEnabled) return notice("Full screen is unavailable in this browser.");
			void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => notice("Full screen is unavailable in this browser."));
		} },
	];
	const viewToggles = ([
		["formulaBar", "Formula bar", Sigma], ["formulas", "Formulas", MathOperations], ["protectedRanges", "Protected range outlines", LockKeyhole],
	] as const).map(([option, label, Icon]) => ({ option, label: t(label), icon: <Icon className="size-4" />, checked: viewOptions[option], onChange: (shown: boolean) => setViewOption(option, shown) }));
	const freezeCommands: ToolbarCommand[] = ([
		["frozenR", null, "No frozen rows"], ["frozenR", 1, "Freeze 1 row"], ["frozenR", 2, "Freeze 2 rows"],
		["frozenC", null, "No frozen columns"], ["frozenC", 1, "Freeze 1 column"], ["frozenC", 2, "Freeze 2 columns"],
	] as const).map(([key, count, label]) => ({ id: `${key}-${count}`, label: t(label), icon: count === null ? <CircleX className="size-4" /> : key === "frozenR" ? <ArrowDownToLine className="size-4" /> : <Columns2 className="size-4" />, disabled: !editable || (tab[key] ?? 0) === (count ?? 0), onSelect: () => run([{ k: "tabMeta", id: tab.id, patch: { [key]: count } }], t(label)) }));
	const hiddenSheets = state.doc.tabs.filter((item) => item.hidden);
	const validationProtected = wb.meta.role !== "owner" && tab.locks?.some((item) => overlaps(item.rect, rect));
	const checkboxCommand: ToolbarCommand = { id: "insert-checkbox", icon: <CheckSquare2 className="size-4" />, label: t("Insert checkbox"), disabled: !editable || !!validationProtected, onSelect: () => runMenuEdit(() => checkboxOps(tab, rect), t("Insert checkbox")) };
	const dropdownCommand: ToolbarCommand = { id: "insert-dropdown", icon: <ChevronDown className="size-4" />, label: t("Insert dropdown…"), disabled: !editable || !!validationProtected, onSelect: () => setCommandDialog("dropdown") };
	const noteCommand: ToolbarCommand = { id: "cell-note", icon: <Note className="size-4" />, label: t(active?.note ? "Open note…" : "Insert note…"), disabled: !active?.note && !editable, onSelect: () => setCommandDialog("note") };
	const parsedCell = parseInput(active?.i ?? "");
	const emojiCommand: ToolbarCommand = { id: "insert-emoji", icon: <Smiley className="size-4" />, label: t("Insert emoji…"), disabled: !editable || !!parsedCell.formula, onSelect: () => setCommandDialog("emoji") };
	const spellingCommand: ToolbarCommand = { id: "check-spelling", icon: <ListChecks className="size-4" />, label: t("Check spelling in cell…"), disabled: !editable || typeof parsedCell.value !== "string", onSelect: () => setCommandDialog("spelling") };
	const recalculateCommand: ToolbarCommand = { id: "recalculate", icon: <RefreshCw className="size-4" />, label: t("Recalculate workbook"), onSelect: () => { wb.recalculate(); focusGrid(); } };
	const alternateCommand: ToolbarCommand = { id: "alternating-fills", icon: <Palette className="size-4" />, label: t("Alternating colors…"), disabled: !editable, onSelect: () => setCommandDialog("alternating") };
	const sortWholeSheet = (descending: boolean) => {
		const area = dataRect(true);
		if (sel.a.c > area.c2) return notice("There is no data in the selected sort column.");
		sort(descending, area, true);
	};
	const sortCommands: ToolbarCommand[] = [
		{ id: "sort-sheet-asc", icon: <ArrowDown className="size-4" />, label: t("Sort sheet A to Z by this column"), disabled: !editable, onSelect: () => sortWholeSheet(false) },
		{ id: "sort-sheet-desc", icon: <ArrowUp className="size-4" />, label: t("Sort sheet Z to A by this column"), disabled: !editable, onSelect: () => sortWholeSheet(true) },
		{ id: "sort-range-asc", icon: <ArrowDown className="size-4" />, label: t("Sort selected range A to Z"), disabled: !editable || !tall, onSelect: () => sort(false, rect, true) },
		{ id: "sort-range-desc", icon: <ArrowUp className="size-4" />, label: t("Sort selected range Z to A"), disabled: !editable || !tall, onSelect: () => sort(true, rect, true) },
		{ id: "sort-range-options", icon: <Settings2 className="size-4" />, label: t("Sort range options…"), disabled: !editable || !tall, onSelect: () => setCommandDialog("sort") },
	];
	const dataCommands: ToolbarCommand[] = [
		{ id: "randomize", icon: <Shuffle className="size-4" />, label: t("Randomize selected rows"), disabled: !editable || !tall, onSelect: () => {
			if (window.confirm(t("Randomize the order of the selected cells by row?"))) runMenuEdit(() => randomizeRangeOps(tab, rect, cells), t("Randomize selected rows"));
		} },
		{ id: "trim-whitespace", icon: <Eraser className="size-4" />, label: t("Trim whitespace"), disabled: !editable, onSelect: () => runMenuEdit(() => trimWhitespaceOps(tab.id, rect, cells), t("Trim whitespace")) },
		{ id: "split-text", icon: <Columns2 className="size-4" />, label: t("Split text to columns…"), disabled: !editable || wide, onSelect: () => setCommandDialog("split") },
		{ id: "column-stats", icon: <ChartBar className="size-4" />, label: t("Column statistics…"), onSelect: () => setCommandDialog("statistics") },
	];
	const helpCommands: ToolbarCommand[] = [
		{ id: "sheet-help", icon: <HelpCircle className="size-4" />, label: t("Sheets help"), onSelect: () => setCommandDialog("help") },
		{ id: "function-reference", icon: <Sigma className="size-4" />, label: t("Function list"), onSelect: () => setCommandDialog("functions") },
		{ id: "shortcut-reference", icon: <Keyboard className="size-4" />, label: t("Keyboard shortcuts"), onSelect: () => setCommandDialog("shortcuts") },
	];
	const assistantCommands: ToolbarCommand[] = onAsk ? ([
		["analyze", "Analyze data", "Analyze the selected cells. Cite the ranges behind each finding.", Search],
		["chart", "Suggest a chart", "Recommend a chart for the selection and explain its source range and axes.", ChartBar],
		["pivot", "Suggest a pivot table", "Recommend a pivot table for the selection. Include fields for rows, columns, and values.", Columns2],
		["table", "Generate a table", "Help me design a table for this workbook. Ask what the table should contain if the selection does not provide enough context.", Table],
		["formula", "Generate a formula", "Help me write a formula for this selection. Ask what I want it to calculate if that is unclear.", Sigma],
		["summarize", "Summarize text", "Summarize the text in the selected cells and cite the relevant ranges.", FileText],
		["categorize", "Categorize text", "Suggest categories for the text in the selection and preview the assignments for review.", Tag],
		["sentiment", "Analyze sentiment", "Suggest a sentiment label for each text entry in the selection and preview the results for review.", Smiley],
		["text", "Generate text", "Help me generate text for the selected cells. Ask what kind of text I need if that is unclear.", Pencil],
		["ask", "Ask a question", "", MessageCircle],
	] as const).map(([id, label, prompt, Icon]) => ({ id: `assistant-${id}`, label: t(label), icon: <Icon className="size-4" />, onSelect: () => onAsk(t(prompt)) })) : [];
	const cleanupCommand: ToolbarCommand | undefined = onAsk && { id: "cleanup-suggestions", icon: <Sparkles className="size-4" />, label: t("Get cleanup suggestions"), onSelect: () => onAsk(t("Review the selected cells for inconsistent formats, whitespace, duplicates, and missing values. Suggest changes for my review.")) };
	const reviewCommand: ToolbarCommand = { id: "assistant-review", icon: <ListChecks className="size-4" />, label: t("Review suggestions"), onSelect: onReview };
	const commands: ToolbarCommand[] = [
		...shiftCommands, ...groupCommands, ...imageCommands, namedFunctionCommand,
		...fileCommands, fileImportCommand, detailsCommand, settingsCommand, copyLinkCommand, emailLinkCommand, trashCommand, printSelectionCommand, ...clipboardCommands, ...specialPastes, ...rowAndColumnDeletion, ...fillCommands, ...viewCommands, ...freezeCommands,
		...viewToggles.map(({ option, label, icon, checked, onChange }) => ({ id: option, label: t(checked ? "Hide {item}" : "Show {item}", { item: label }), icon, onSelect: () => onChange(!checked) })),
		checkboxCommand, dropdownCommand, emojiCommand, noteCommand, alternateCommand, spellingCommand, recalculateCommand, ...sortCommands, ...dataCommands, ...helpCommands, ...assistantCommands, ...(cleanupCommand ? [cleanupCommand] : []), reviewCommand,
		findCommand, replaceCommand, ...editActions, ...insertActions, ...filterActions, ...numberActions, ...emphasisActions, borderActions[0], ...wrapActions,
		...numberOptions.map((option) => ({ ...option, id: `number-${option.id}`, label: t("Number format: {format}", { format: option.label }), disabled: !editable })),
		...fontOptions.map((option) => ({ ...option, id: `font-${option.id}`, label: t("Font: {font}", { font: option.label }), disabled: !editable })),
		...sizeOptions.map((option) => ({ ...option, id: `font-size-${option.id}`, label: t("Font size: {size}", { size: option.label }), disabled: !editable })),
		...alignOptions.map((option) => ({ ...option, id: `align-${option.id}`, label: t("Horizontal align: {alignment}", { alignment: option.label }), disabled: !editable })),
		...valignOptions.map((option) => ({ ...option, id: `valign-${option.id}`, label: t("Vertical align: {alignment}", { alignment: option.label }), disabled: !editable })),
		...rotationOptions.map((option) => ({ ...option, id: `rotation-${option.id}`, label: t("Text rotation: {rotation}", { rotation: option.label }), disabled: !editable })),
		...zoomOptions.map((option) => ({ ...option, id: `zoom-${option.id}`, label: t("Zoom: {zoom}", { zoom: option.label }) })),
		...BORDER_PLACEMENTS.map(({ value, label, needs }) => ({ id: `border-${value}`, label: t(label), icon: <Table className="size-4" />, disabled: !editable || (needs === "wide" && !wide) || (needs === "tall" && !tall) || (needs === "area" && !wide && !tall), onSelect: () => applyBorders(value) })),
		...CELL_COLOURS.flatMap((colour) => [
			{ id: `ink-${colour}`, label: t("Text colour: {colour}", { colour: t(COLOUR_LABEL[colour]) }), icon: <FileType className={cn("size-4", CELL_INK[colour])} />, onSelect: () => tone("c", colour), disabled: !editable },
			{ id: `fill-${colour}`, label: t("Fill colour: {colour}", { colour: t(COLOUR_LABEL[colour]) }), icon: <PaintBucketIcon className={cn("size-4", CELL_INK[colour])} />, onSelect: () => tone("bg", colour), disabled: !editable },
		]),
		{ id: "ink-default", icon: <FileType className="size-4" />, label: t("Default text colour"), onSelect: () => tone("c", undefined), disabled: !editable },
		{ id: "fill-none", icon: <CircleX className="size-4" />, label: t("No fill colour"), onSelect: () => tone("bg", undefined), disabled: !editable },
		{ id: "zoom-custom", icon: <ZoomIn className="size-4" />, label: t("Custom zoom"), onSelect: () => setPicker("zoom") },
		{ id: "rotation-custom", icon: <Settings2 className="size-4" />, label: t("Custom text rotation angle"), disabled: !editable, onSelect: () => setPicker("rotation") },
		{ id: "gridlines", icon: <Table className="size-4" />, label: showGridlines ? t("Hide gridlines") : t("Show gridlines"), onSelect: () => setShowGridlines(!showGridlines) },
		{ id: "menus", icon: <EyeOff className="size-4" />, label: menusLabel, onSelect: () => setMenusHidden(!menusHidden) },
		{ id: "functions", icon: <Sigma className="size-4" />, label: t("Insert function"), disabled: !editable, onSelect: () => setPicker("functions") },
		{ id: "add-sheet", icon: <Plus className="size-4" />, label: t("Add sheet"), disabled: !editable, onSelect: addTab },
		{ id: "open-workbook", icon: <FolderInput className="size-4" />, label: t("Open workbook"), onSelect: () => { window.location.href = "/sheets"; } },
		{ id: "rename", icon: <Pencil className="size-4" />, label: t("Rename workbook"), disabled: !editable, onSelect: () => { setMenusHidden(false); requestAnimationFrame(renameWorkbook); } },
		{ id: "import", icon: <UploadCloud className="size-4" />, label: t("Import CSV or TSV as a new tab"), disabled: !editable, onSelect: () => fileInput.current?.click() },
		{ id: "download-xlsx", icon: <FileSpreadsheet className="size-4" />, label: t("Download Excel workbook (.xlsx)"), onSelect: () => void saveXlsx() },
		{ id: "download-csv", icon: <FileText className="size-4" />, label: t("Download current sheet (.csv)"), onSelect: () => saveCsv() },
		{ id: "download-tsv", icon: <FileText className="size-4" />, label: t("Download current sheet (.tsv)"), onSelect: () => saveCsv("\t") },
		{ id: "select-all", icon: <SelectionAll className="size-4" />, label: t("Select all"), onSelect: () => { setSel(wholeSheet()); focusGrid(); } },
		{ id: "clear-values", icon: <Eraser className="size-4" />, label: t("Clear values"), disabled: !editable, onSelect: () => run(clearOps(tab.id, rect, cells), t("Clear")) },
		{ id: "clear-formatting", icon: <RemoveFormatting className="size-4" />, label: t("Clear formatting"), disabled: !editable, onSelect: () => run(formatOps(tab.id, rect, { s: null, n: null, d: null }), t("Clear formatting")) },
		{ id: "insert-above", icon: <ArrowUp className="size-4" />, label: t("Insert rows above"), disabled: !editable, onSelect: () => insert("r", false) },
		{ id: "insert-below", icon: <ArrowDown className="size-4" />, label: t("Insert rows below"), disabled: !editable, onSelect: () => insert("r", true) },
		{ id: "insert-left", icon: <ArrowLeft className="size-4" />, label: t("Insert columns left"), disabled: !editable, onSelect: () => insert("c", false) },
		{ id: "insert-right", icon: <ArrowRight className="size-4" />, label: t("Insert columns right"), disabled: !editable, onSelect: () => insert("c", true) },
		{ id: "freeze-rows", icon: <ArrowDownToLine className="size-4" />, label: t("Freeze rows up to {n}", { n: sel.a.r + 1 }), disabled: !editable, onSelect: () => run([{ k: "tabMeta", id: tab.id, patch: { frozenR: sel.a.r + 1 } }], t("Freeze rows")) },
		{ id: "freeze-cols", icon: <Columns2 className="size-4" />, label: t("Freeze columns up to {n}", { n: sel.a.c + 1 }), disabled: !editable, onSelect: () => run([{ k: "tabMeta", id: tab.id, patch: { frozenC: sel.a.c + 1 } }], t("Freeze columns")) },
		{ id: "unfreeze", icon: <CircleX className="size-4" />, label: t("Unfreeze"), disabled: !editable || (!tab.frozenR && !tab.frozenC), onSelect: () => run([{ k: "tabMeta", id: tab.id, patch: { frozenR: null, frozenC: null } }], t("Unfreeze")) },
		{ id: "share", icon: <Share2 className="size-4" />, label: t("Share"), onSelect: openShare },
		{ id: "history", icon: <Clock className="size-4" />, label: t("Version history"), onSelect: openHistory },
		{ id: "clear-filter", icon: <CircleX className="size-4" />, label: t("Clear filter"), disabled: !hasFilter, onSelect: clearFilter },
		{ id: "sort-ascending", icon: <ArrowDown className="size-4" />, label: t("Sort A to Z by this column"), disabled: !editable, onSelect: () => sort(false) },
		{ id: "sort-descending", icon: <ArrowUp className="size-4" />, label: t("Sort Z to A by this column"), disabled: !editable, onSelect: () => sort(true) },
		{ id: "merge-all", icon: <CellMerge className="size-4" />, label: t("Merge all"), disabled: !editable || (!wide && !tall), onSelect: () => merge() },
		{ id: "merge-horizontally", icon: <ArrowsLeftRight className="size-4" />, label: t("Merge horizontally"), disabled: !editable || !wide, onSelect: () => merge("horizontal") },
		{ id: "merge-vertically", icon: <ArrowsDownUp className="size-4" />, label: t("Merge vertically"), disabled: !editable || !tall, onSelect: () => merge("vertical") },
		{ id: "unmerge", icon: <Columns2 className="size-4" />, label: t("Unmerge cells"), disabled: !editable || !(tab.merges ?? []).some((item) => overlaps(item.rect, rect)), onSelect: unmerge },
		{ id: "wrap-always", icon: <CornerDownRight className="size-4" />, label: t("Text wrapping: Wrap"), disabled: !editable, onSelect: () => selectWrap("wrap") },
		{ id: "wrap-overflow", icon: <ArrowRight className="size-4" />, label: t("Text wrapping: Overflow"), disabled: !editable, onSelect: () => selectWrap("overflow") },
		{ id: "wrap-clip", icon: <Square className="size-4" />, label: t("Text wrapping: Clip"), disabled: !editable, onSelect: () => selectWrap("clip") },
		{ id: "clear-borders", icon: <CircleX className="size-4" />, label: t("Clear borders"), disabled: !editable, onSelect: () => applyBorders("clear") },
		{ id: "set-names", icon: <Tag className="size-4" />, label: t("Named ranges"), disabled: !editable, onSelect: () => open("names") },
		{ id: "conditional", icon: <Palette className="size-4" />, label: t("Conditional formatting"), disabled: !editable, onSelect: () => open("condition") },
		{ id: "validation", icon: <ListChecks className="size-4" />, label: t("Dropdowns and checkboxes"), disabled: !editable, onSelect: () => open("validation") },
		{ id: "pivot", icon: <Columns2 className="size-4" />, label: t("Pivot table"), disabled: !editable, onSelect: () => open("pivot") },
		{ id: "protect", icon: <LockKeyhole className="size-4" />, label: t("Protected ranges"), onSelect: () => open("protect") },
		{ id: "refresh", icon: <RefreshCw className="size-4" />, label: t("Refresh values from mail"), disabled: !editable, onSelect: () => open("refresh") },
		{ id: "mail-merge", icon: <Mail className="size-4" />, label: t("Mail merge"), onSelect: () => open("merge") },
	];

	return (
		<div className={cn("shrink-0 bg-surface-subtle pb-1 text-sm", menusHidden && "pt-1")}>
			<GridContextMenu target={gridMenu} commands={commands} close={closeGridMenu} focusGrid={focusGrid} />
			{!menusHidden && <SheetMenus label={t("Sheet menus")}>
				<Menu label={t("File")} onCloseAutoFocus={(event) => {
					if (!renameOnClose.current) return;
					renameOnClose.current = false;
					event.preventDefault();
					renameWorkbook();
				}}>
					<FormattingSubmenu label={t("New")} icon={<Plus className="size-4" />}>
						<MenuCommandItems commands={[fileCommands[0]]} />
						<DropdownMenuItem asChild><Link href="/sheets"><FileSpreadsheet aria-hidden className="size-4 shrink-0" />{t("Workbook templates")}</Link></DropdownMenuItem>
					</FormattingSubmenu>
					<MenuCommandItems commands={[fileCommands[1]]} />
					<DropdownMenuItem asChild><Link href="/sheets"><FolderInput aria-hidden className="size-4 shrink-0" />{t("Open workbook")}</Link></DropdownMenuItem>
					<MenuCommandItems commands={[fileImportCommand]} />
					<DropdownMenuItem icon={<UploadCloud className="size-4" />} disabled={!editable} onSelect={() => fileInput.current?.click()}>{t("Import CSV or TSV as a new tab")}</DropdownMenuItem>
					<DropdownMenuSub>
						<DropdownMenuSubTrigger icon={<Download className="size-4" />}>{t("Download")}</DropdownMenuSubTrigger>
						<DropdownMenuSubContent density="compact">
							<DropdownMenuItem icon={<FileSpreadsheet className="size-4" />} onSelect={() => void saveXlsx()}>{t("Excel workbook (.xlsx)")}</DropdownMenuItem>
							<DropdownMenuItem icon={<FileText className="size-4" />} onSelect={() => saveCsv()}>{t("Current sheet (.csv)")}</DropdownMenuItem>
							<DropdownMenuItem icon={<FileText className="size-4" />} onSelect={() => saveCsv("\t")}>{t("Current sheet (.tsv)")}</DropdownMenuItem>
							<MenuCommandItems commands={fileCommands.slice(3)} />
						</DropdownMenuSubContent>
					</DropdownMenuSub>
					<DropdownMenuSeparator />
					<DropdownMenuItem icon={<Pencil className="size-4" />} disabled={!editable} onSelect={() => { renameOnClose.current = true; }}>{t("Rename")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Share2 className="size-4" />} onSelect={openShare}>{t("Share")}</DropdownMenuItem>
					<MenuCommandItems commands={[copyLinkCommand]} />
					{onEmailLink && <MenuCommandItems commands={[emailLinkCommand]} />}
					<DropdownMenuItem icon={<Clock className="size-4" />} onSelect={openHistory}>{t("Version history")}</DropdownMenuItem>
					<MenuCommandItems commands={[fileCommands[2]]} />
					<MenuCommandItems commands={[detailsCommand, settingsCommand]} />
					{wb.meta.role === "owner" && <DropdownMenuItem icon={trashCommand.icon} destructive={!wb.meta.trashed} onSelect={trashCommand.onSelect}>{trashCommand.label}</DropdownMenuItem>}
					<DropdownMenuSeparator />
					<DropdownMenuItem icon={<Printer className="size-4" />} onSelect={print}>{t("Print tab")}</DropdownMenuItem>
					<MenuCommandItems commands={[printSelectionCommand]} />
				</Menu>
				<Menu label={t("Edit")}>
					<DropdownMenuItem icon={<Undo2 className="size-4" />} disabled={!wb.canUndo} onSelect={wb.undo}>{t("Undo")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Redo2 className="size-4" />} disabled={!wb.canRedo} onSelect={wb.redo}>{t("Redo")}</DropdownMenuItem>
					<DropdownMenuSeparator />
					<MenuCommandItems commands={clipboardCommands} />
					<FormattingSubmenu label={t("Paste special")} icon={<ClipboardText className="size-4" />} disabled={!editable}><MenuCommandItems commands={specialPastes} /></FormattingSubmenu>
					<FormattingSubmenu label={t("Fill")} icon={<ArrowDownToLine className="size-4" />} disabled={!editable}><MenuCommandItems commands={fillCommands} /></FormattingSubmenu>
					<FormattingSubmenu label={t("Delete")} icon={<Trash2 className="size-4" />} disabled={!editable}><MenuCommandItems commands={[...rowAndColumnDeletion, ...shiftCommands.slice(2)]} /></FormattingSubmenu>
					<DropdownMenuSeparator />
					<MenuCommandItems commands={[findCommand, replaceCommand]} />
					<DropdownMenuItem icon={<SelectionAll className="size-4" />} onSelect={() => { setSel(wholeSheet()); focusGrid(); }}>{t("Select all")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Eraser className="size-4" />} disabled={!editable} onSelect={() => run(clearOps(tab.id, rect, cells), t("Clear"))}>{t("Clear values")}</DropdownMenuItem>
					<DropdownMenuItem icon={<RemoveFormatting className="size-4" />} disabled={!editable} onSelect={() => run(formatOps(tab.id, rect, { s: null, n: null, d: null }), t("Clear formatting"))}>{t("Clear formatting")}</DropdownMenuItem>
				</Menu>
				<Menu label={t("View")}>
					<DropdownMenuCheckboxItem icon={<Table className="size-4" />} checked={showGridlines} onCheckedChange={setShowGridlines}>{t("Gridlines")}</DropdownMenuCheckboxItem>
					<FormattingSubmenu label={t("Show")} icon={<Eye className="size-4" />}>
						{viewToggles.map(({ option, label, checked, onChange, icon }) => <DropdownMenuCheckboxItem key={option} icon={icon} checked={checked} onCheckedChange={onChange}>{label}</DropdownMenuCheckboxItem>)}
						<MenuCommandItems commands={viewCommands.slice(0, 1)} />
					</FormattingSubmenu>
					{hiddenSheets.length > 0 && <FormattingSubmenu label={t("Hidden sheets")} icon={<EyeOff className="size-4" />} disabled={!editable}>
						{hiddenSheets.map((item) => <DropdownMenuItem key={item.id} icon={<Eye className="size-4" />} onSelect={() => {
							if (wb.commit([{ k: "tabMeta", id: item.id, patch: { hidden: null } }], t("Show hidden sheet"))) selectTab(item.id);
						}}>{item.name}</DropdownMenuItem>)}
					</FormattingSubmenu>}
					<MenuCommandItems commands={viewCommands.slice(1)} />
					<DropdownMenuItem icon={<ChevronUp className="size-4" />} onSelect={() => setMenusHidden(true)}>{t("Hide menus")}</DropdownMenuItem>
					<DropdownMenuSub>
						<DropdownMenuSubTrigger icon={<ZoomIn className="size-4" />}>{t("Zoom")}</DropdownMenuSubTrigger>
						<DropdownMenuSubContent density="compact">
							<ToolbarOptionItems options={zoomOptions} />
							{zoomCustomItem}
						</DropdownMenuSubContent>
					</DropdownMenuSub>
					<DropdownMenuSeparator />
					<DropdownMenuItem icon={<ArrowDownToLine className="size-4" />} disabled={!editable} onSelect={() => run([{ k: "tabMeta", id: tab.id, patch: { frozenR: sel.a.r + 1 } }], t("Freeze rows"))}>{t("Freeze rows up to {n}", { n: sel.a.r + 1 })}</DropdownMenuItem>
					<DropdownMenuItem icon={<Columns2 className="size-4" />} disabled={!editable} onSelect={() => run([{ k: "tabMeta", id: tab.id, patch: { frozenC: sel.a.c + 1 } }], t("Freeze columns"))}>{t("Freeze columns up to {n}", { n: sel.a.c + 1 })}</DropdownMenuItem>
					<DropdownMenuItem icon={<CircleX className="size-4" />} disabled={!editable || (!tab.frozenR && !tab.frozenC)} onSelect={() => run([{ k: "tabMeta", id: tab.id, patch: { frozenR: null, frozenC: null } }], t("Unfreeze"))}>{t("Unfreeze")}</DropdownMenuItem>
					<FormattingSubmenu label={t("Freeze panes")} icon={<Table className="size-4" />} disabled={!editable}><MenuCommandItems commands={freezeCommands} /></FormattingSubmenu>
					<FormattingSubmenu label={t("Group rows and columns")} icon={<ChevronsUpDown className="size-4" />} disabled={!editable}><MenuCommandItems commands={groupCommands} /></FormattingSubmenu>
				</Menu>
				<Menu label={t("Insert")}>
					<FormattingSubmenu label={t("Cells")} icon={<Table className="size-4" />} disabled={!editable}><MenuCommandItems commands={shiftCommands.slice(0, 2)} /></FormattingSubmenu>
					<DropdownMenuItem icon={<ArrowUp className="size-4" />} disabled={!editable} onSelect={() => insert("r", false)}>{t("{n} row(s) above", { n: rowCount })}</DropdownMenuItem>
					<DropdownMenuItem icon={<ArrowDown className="size-4" />} disabled={!editable} onSelect={() => insert("r", true)}>{t("{n} row(s) below", { n: rowCount })}</DropdownMenuItem>
					<DropdownMenuItem icon={<ArrowLeft className="size-4" />} disabled={!editable} onSelect={() => insert("c", false)}>{t("{n} column(s) left", { n: colCount })}</DropdownMenuItem>
					<DropdownMenuItem icon={<ArrowRight className="size-4" />} disabled={!editable} onSelect={() => insert("c", true)}>{t("{n} column(s) right", { n: colCount })}</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem icon={<Trash2 className="size-4" />} disabled={!editable} onSelect={() => remove("r")}>{t("Delete selected rows")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Trash2 className="size-4" />} disabled={!editable} onSelect={() => remove("c")}>{t("Delete selected columns")}</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem icon={<Plus className="size-4" />} disabled={!editable} onSelect={addTab}>{t("Sheet")}</DropdownMenuItem>
					<ToolbarActionItems actions={insertActions} />
					<FormattingSubmenu label={t("Image")} icon={<Image className="size-4" />} disabled={!editable}><MenuCommandItems commands={imageCommands} /></FormattingSubmenu>
					<FormattingSubmenu label={t("Functions")} icon={<Sigma className="size-4" />} disabled={!editable}>{functionItems}</FormattingSubmenu>
					<DropdownMenuItem icon={<Columns2 className="size-4" />} disabled={!editable} onSelect={() => open("pivot")}>{t("Pivot table…")}</DropdownMenuItem>
					<DropdownMenuItem icon={<ListChecks className="size-4" />} disabled={!editable} onSelect={() => open("validation")}>{t("Dropdowns and checkboxes…")}</DropdownMenuItem>
					<MenuCommandItems commands={[checkboxCommand, dropdownCommand, emojiCommand, noteCommand]} />
				</Menu>
				<Menu label={t("Format")}>
					<ToolbarActionItems actions={emphasisActions} />
					<DropdownMenuSeparator />
					<DropdownMenuSub>
						<DropdownMenuSubTrigger icon={<Hash className="size-4" />} disabled={!editable}>{t("Number")}</DropdownMenuSubTrigger>
						<DropdownMenuSubContent density="compact"><ToolbarOptionItems options={numberOptions} /></DropdownMenuSubContent>
					</DropdownMenuSub>
					<DropdownMenuSub>
						<DropdownMenuSubTrigger icon={<AlignLeft className="size-4" />} disabled={!editable}>{t("Alignment")}</DropdownMenuSubTrigger>
						<DropdownMenuSubContent density="compact">
							<DropdownMenuLabel>{t("Horizontal")}</DropdownMenuLabel>
							<ToolbarOptionItems options={alignOptions} />
							<DropdownMenuSeparator />
							<DropdownMenuLabel>{t("Vertical")}</DropdownMenuLabel>
							<ToolbarOptionItems options={valignOptions} />
						</DropdownMenuSubContent>
					</DropdownMenuSub>
					<FormattingSubmenu label={t("Text wrapping")} icon={<CornerDownRight className="size-4" />} disabled={!editable}>{wrapItems}</FormattingSubmenu>
					<FormattingSubmenu label={t("Text rotation")} icon={<RotateCw className="size-4" />} disabled={!editable}><ToolbarOptionItems options={rotationOptions} />{rotationCustomItem}</FormattingSubmenu>
					<FormattingSubmenu label={t("Borders")} icon={<GridFour className="size-4" />} disabled={!editable}>{borderItems}</FormattingSubmenu>
					<FormattingSubmenu label={t("Merge cells")} icon={<CellMerge className="size-4" />} disabled={!editable}>{mergeItems}</FormattingSubmenu>
					<DropdownMenuSeparator />
					<DropdownMenuItem icon={<Palette className="size-4" />} disabled={!editable} onSelect={() => open("condition")}>{t("Conditional formatting…")}</DropdownMenuItem>
					<FormattingSubmenu label={t("Font size")} icon={<FileType className="size-4" />} disabled={!editable}><ToolbarOptionItems options={sizeOptions} /></FormattingSubmenu>
					<MenuCommandItems commands={[alternateCommand]} />
					<DropdownMenuItem icon={<RemoveFormatting className="size-4" />} disabled={!editable} onSelect={() => run(formatOps(tab.id, rect, { s: null, n: null, d: null }), t("Clear formatting"))}>{t("Clear formatting")}</DropdownMenuItem>
				</Menu>
				<Menu label={t("Data")}>
					<DropdownMenuItem icon={<ArrowDown className="size-4" />} disabled={!editable} onSelect={() => sort(false)}>{t("Sort A to Z by this column")}</DropdownMenuItem>
					<DropdownMenuItem icon={<ArrowUp className="size-4" />} disabled={!editable} onSelect={() => sort(true)}>{t("Sort Z to A by this column")}</DropdownMenuItem>
					<FormattingSubmenu label={t("Sort sheet")} icon={<FileSpreadsheet className="size-4" />} disabled={!editable}><MenuCommandItems commands={sortCommands.slice(0, 2)} /></FormattingSubmenu>
					<FormattingSubmenu label={t("Sort range")} icon={<ArrowsDownUp className="size-4" />} disabled={!editable || !tall}><MenuCommandItems commands={sortCommands.slice(2)} /></FormattingSubmenu>
					<MenuCommandItems commands={dataCommands} />
					{cleanupCommand && <MenuCommandItems commands={[cleanupCommand]} />}
					<DropdownMenuSeparator />
					<DropdownMenuItem icon={<ListFilter className="size-4" />} onSelect={() => open("filter")}>{t("Filter this column (only you see it)")}</DropdownMenuItem>
					<DropdownMenuItem icon={<ListFilter className="size-4" />} onSelect={() => open("filterViews")}>{t("Filter views")}</DropdownMenuItem>
					<DropdownMenuItem icon={<CircleX className="size-4" />} disabled={!hasFilter} onSelect={clearFilter}>{t("Clear filter")}</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem icon={<ListChecks className="size-4" />} disabled={!editable} onSelect={() => open("validation")}>{t("Dropdowns and checkboxes…")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Palette className="size-4" />} disabled={!editable} onSelect={() => open("condition")}>{t("Conditional formatting…")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Tag className="size-4" />} disabled={!editable} onSelect={() => open("names")}>{t("Named ranges…")}</DropdownMenuItem>
					<MenuCommandItems commands={[namedFunctionCommand]} />
					<DropdownMenuItem icon={<SelectionAll className="size-4" />} disabled={!editable} onSelect={() => merge()}>{t("Merge cells")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Columns2 className="size-4" />} disabled={!editable || !(tab.merges ?? []).some((item) => overlaps(item.rect, rect))} onSelect={unmerge}>{t("Unmerge cells")}</DropdownMenuItem>
					<DropdownMenuItem icon={<LockKeyhole className="size-4" />} onSelect={() => open("protect")}>{t("Protected ranges…")}</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem icon={<RefreshCw className="size-4" />} disabled={!editable} onSelect={() => open("refresh")}>{t("Refresh values from mail…")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Mail className="size-4" />} onSelect={() => open("merge")}>{t("Mail merge…")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Eraser className="size-4" />} disabled={!editable} onSelect={() => { const area = dataRect(); if (window.confirm(t("Remove repeated rows in {n} rows?", { n: area.r2 - area.r1 + 1 }))) run(dedupeOps(tab.id, area, cells, wb.engine!.calc), t("Remove duplicates")); }}>{t("Remove duplicates")}</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuSub>
						<DropdownMenuSubTrigger icon={<BadgeDollarSign className="size-4" />}>{t("Currency")}: {state.doc.currency ?? "USD"}</DropdownMenuSubTrigger>
						<DropdownMenuSubContent density="compact">{SHEET_CURRENCIES.map((code) => <DropdownMenuCheckboxItem key={code} icon={<BadgeDollarSign className="size-4" />} checked={code === (state.doc.currency ?? "USD")} disabled={!editable} onSelect={() => run([{ k: "currency", code }], t("Currency"))}>{code}</DropdownMenuCheckboxItem>)}</DropdownMenuSubContent>
					</DropdownMenuSub>
				</Menu>
				<Menu label={t("Tools")}>
					<MenuCommandItems commands={[spellingCommand, recalculateCommand]} />
					<DropdownMenuItem icon={<Search className="size-4" />} onSelect={() => open("find")}>{t("Find and replace")}</DropdownMenuItem>
					<DropdownMenuItem icon={<CheckSquare2 className="size-4" />} disabled={!editable} onSelect={() => open("validation")}>{t("Dropdowns and checkboxes…")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Tag className="size-4" />} disabled={!editable} onSelect={() => open("names")}>{t("Named ranges…")}</DropdownMenuItem>
					<DropdownMenuItem icon={<LockKeyhole className="size-4" />} onSelect={() => open("protect")}>{t("Protected ranges…")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Keyboard className="size-4" />} onSelect={() => setCommandDialog("shortcuts")}>{t("Keyboard and accessibility help")}</DropdownMenuItem>
				</Menu>
				{onAsk && <Menu label={t("Assistant")}>
					<MenuCommandItems commands={assistantCommands} />
					<DropdownMenuSeparator />
					<MenuCommandItems commands={[reviewCommand]} />
				</Menu>}
				<Menu label={t("Extensions")}>
					<DropdownMenuItem icon={<RefreshCw className="size-4" />} disabled={!editable} onSelect={() => open("refresh")}>{t("Refresh values from mail…")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Mail className="size-4" />} onSelect={() => open("merge")}>{t("Mail merge…")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Mail className="size-4" />} disabled={!onShowMailSource} onSelect={onShowMailSource}>{t("View source email")}</DropdownMenuItem>
				</Menu>
				<Menu label={t("Help")}>
					<DropdownMenuItem icon={<Search className="size-4" />} onSelect={() => setPicker("commands")}>{t("Search the menus")}</DropdownMenuItem>
					<MenuCommandItems commands={helpCommands} />
					<DropdownMenuLabel>{t("Keyboard shortcuts")}</DropdownMenuLabel>
					{([
						["Alt + /", "Search the menus", Search], ["Ctrl + Shift + F", "Hide or show menus", EyeOff], ["Ctrl/⌘ + K", "Insert link", Link2],
						["Ctrl/⌘ + Alt + M", "Insert comment", MessageCircle], ["Ctrl/⌘ + B / I / U", "Bold, italic, underline", FileType], ["Ctrl/⌘ + F", "Find", Search],
						["Ctrl/⌘ + D / R", "Fill down / right", ArrowDownToLine], ["Ctrl/⌘ + Z", "Undo", Undo2], ["F2", "Edit cell", Pencil], ["Tab / Enter", "Move right / down", ArrowRight],
					] as const).map(([keys, what, Icon]) => (
						<DropdownMenuItem key={keys} icon={<Icon className="size-4" />} disabled className="data-[disabled]:text-fg-body">
							<span className="flex items-center justify-between gap-4"><span>{t(what)}</span><kbd className="shrink-0 rounded-sm bg-surface-muted px-1 font-sans text-xs text-fg-muted">{keys}</kbd></span>
						</DropdownMenuItem>
					))}
				</Menu>
			</SheetMenus>}
			<Toolbar aria-label={t("Formatting")} className="mx-2 rounded-lg bg-surface-muted px-1 py-0.5">
				<ToolbarGroups moreLabel={t("More")} moreButtonClassName={TOOLBAR_BUTTON} menuItemLayout="check" menuHighlight="neutral" groups={[
					{
						id: "commands",
						controls: <ToolbarButton label={t("Search the menus")} icon={<Search className="size-4" />} className={TOOLBAR_BUTTON} onClick={() => setPicker("commands")} />,
						menuItems: <DropdownMenuItem icon={<Search className="size-4" />} onSelect={() => setPicker("commands")}>{t("Search the menus")}</DropdownMenuItem>,
					},
					{ id: "edit", controls: <ToolbarActionButtons actions={editActions} />, menuItems: <ToolbarActionItems actions={editActions} /> },
					{
						id: "zoom",
						controls: <ToolbarPicker label={t("Zoom")} value={zoom + "%"} options={zoomOptions} showChevron className="w-18 tabular-nums">{zoomCustomItem}</ToolbarPicker>,
						menuItems: <ToolbarPickerSubmenu label={t("Zoom")} icon={<ZoomIn className="size-4" />} value={zoom + "%"} options={zoomOptions}>{zoomCustomItem}</ToolbarPickerSubmenu>,
					},
					{
						id: "numbers",
						controls: <><ToolbarActionButtons actions={numberActions} /><ToolbarPicker label={t("Number format")} value={<span className="tabular-nums">123</span>} options={numberOptions} disabled={!editable} /></>,
						menuItems: <><ToolbarActionItems actions={numberActions} /><ToolbarPickerSubmenu label={t("Number format")} icon={<Hash className="size-4" />} value={t(NUMBER_FORMAT_LABELS[numberFormat])} options={numberOptions} disabled={!editable} /></>,
					},
					{
						id: "font",
						controls: (
							<>
								<ToolbarPicker label={t("Font")} value={<span className="truncate">{fontLabel}</span>} options={fontOptions} disabled={!editable} showChevron className="w-26" />
								<ToolbarButton label={t("Smaller text")} icon={<Minus className="size-4" />} className={TOOLBAR_BUTTON} disabled={!editable} onClick={() => size(-1)} />
								<Input
									aria-label={t("Font size")}
									className="h-6 w-9 rounded-sm border-line bg-surface px-0.5 py-0 text-center text-xs tabular-nums shadow-none placeholder:text-fg-body focus-visible:border-focus"
									disabled={!editable}
									inputMode="numeric"
									value={sizeText}
									onFocus={() => setSizeText(String(fontSize))}
									onChange={(event) => setSizeText(event.target.value.replace(/\D/g, "").slice(0, 2))}
									onBlur={() => {
										const value = Number(sizeText);
										if (value >= 6 && value <= 72 && value !== fontSize) setSize(value);
										setSizeText("");
									}}
									onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
									placeholder={String(fontSize)}
								/>
								<ToolbarButton label={t("Larger text")} icon={<Plus className="size-4" />} className={TOOLBAR_BUTTON} disabled={!editable} onClick={() => size(1)} />
							</>
						),
						menuItems: (
							<>
								<ToolbarPickerSubmenu label={t("Font")} icon={<FileType className="size-4" />} value={fontLabel} options={fontOptions} disabled={!editable} />
								<ToolbarPickerSubmenu label={t("Font size")} icon={<FileType className="size-4" />} value={fontSize} options={sizeOptions} disabled={!editable} />
								<DropdownMenuItem icon={<Minus className="size-4" />} disabled={!editable} onSelect={() => size(-1)}>{t("Smaller text")}</DropdownMenuItem>
								<DropdownMenuItem icon={<Plus className="size-4" />} disabled={!editable} onSelect={() => size(1)}>{t("Larger text")}</DropdownMenuItem>
							</>
						),
					},
					{ id: "emphasis", controls: <ToolbarActionButtons actions={emphasisActions} />, menuItems: <ToolbarActionItems actions={emphasisActions} /> },
					{
						id: "colour",
						controls: (
							<>
								<ColourMenu label={t("Text colour")} icon={<FileType className={cn("size-4", activeStyle?.c && CELL_INK[activeStyle.c])} />} disabled={!editable}>{textSwatches}</ColourMenu>
								<ColourMenu label={t("Fill colour")} icon={<PaintBucketIcon className={cn("size-4", activeStyle?.bg && CELL_INK[activeStyle.bg])} />} disabled={!editable}>{fillSwatches}</ColourMenu>
							</>
						),
						menuItems: (
							<>
								<DropdownMenuSub>
									<DropdownMenuSubTrigger icon={<FileType className="size-4" />} disabled={!editable}>{t("Text colour")}</DropdownMenuSubTrigger>
									<DropdownMenuSubContent density="compact">{textSwatches}</DropdownMenuSubContent>
								</DropdownMenuSub>
								<DropdownMenuSub>
									<DropdownMenuSubTrigger icon={<PaintBucketIcon className="size-4" />} disabled={!editable}>{t("Fill colour")}</DropdownMenuSubTrigger>
									<DropdownMenuSubContent density="compact">{fillSwatches}</DropdownMenuSubContent>
								</DropdownMenuSub>
							</>
						),
					},
					{
						id: "borders",
						controls: (
							<>
								<FormattingMenu label={t("Border options")} icon={borderActions[0].icon} disabled={!editable}>{borderItems}</FormattingMenu>
								<ToolbarActionButtons actions={borderActions.slice(1)} />
								<FormattingMenu label={t("Merge options")} icon={<ChevronDown size={10} weight="fill" />} disabled={!editable} className="w-5">{mergeItems}</FormattingMenu>
							</>
						),
						menuItems: (
							<>
								<FormattingSubmenu label={t("Borders")} icon={<GridFour className="size-4" />} disabled={!editable}>{borderItems}</FormattingSubmenu>
								<FormattingSubmenu label={t("Merge cells")} icon={<CellMerge className="size-4" />} disabled={!editable}>{mergeItems}</FormattingSubmenu>
							</>
						),
					},
					{
						id: "alignment",
						controls: (
							<>
								<ToolbarPicker label={t("Horizontal align")} value={<AlignLeft className="size-4" />} options={alignOptions} disabled={!editable} />
								<ToolbarPicker label={t("Vertical align")} value={<ArrowDownToLine className="size-4" />} options={valignOptions} disabled={!editable} />
								<FormattingMenu label={t("Text wrapping")} icon={wrapActions[0].icon} disabled={!editable}>{wrapItems}</FormattingMenu>
							</>
						),
						menuItems: (
							<>
								<ToolbarPickerSubmenu label={t("Horizontal align")} icon={<AlignLeft className="size-4" />} value={alignOptions.find((item) => item.selected)?.label} options={alignOptions} disabled={!editable} />
								<ToolbarPickerSubmenu label={t("Vertical align")} icon={<ArrowsDownUp className="size-4" />} value={valignOptions.find((item) => item.selected)?.label} options={valignOptions} disabled={!editable} />
								<FormattingSubmenu label={t("Text wrapping")} icon={<CornerDownRight className="size-4" />} disabled={!editable}>{wrapItems}</FormattingSubmenu>
							</>
						),
					},
					{
						id: "rotation",
						controls: <ToolbarPicker label={t("Text rotation")} value={<RotateCw className={cn("size-4", rotation && "text-accent")} />} options={rotationOptions} disabled={!editable}>{rotationCustomItem}</ToolbarPicker>,
						menuItems: <FormattingSubmenu label={t("Text rotation")} icon={<RotateCw className="size-4" />} disabled={!editable}><ToolbarOptionItems options={rotationOptions} />{rotationCustomItem}</FormattingSubmenu>,
					},
				]}>
					<ToolbarActionItems actions={insertActions} />
					<ToolbarActionItems actions={filterActions} />
					{hasFilter && <DropdownMenuItem icon={<CircleX className="size-4" />} onSelect={clearFilter}>{t("Clear filter")}</DropdownMenuItem>}
					<FormattingSubmenu label={t("Functions")} icon={<Sigma className="size-4" />} disabled={!editable}>{functionItems}</FormattingSubmenu>
					<DropdownMenuSeparator />
					<DropdownMenuItem icon={<ArrowDown className="size-4" />} disabled={!editable} onSelect={() => sort(false)}>{t("Sort A to Z by this column")}</DropdownMenuItem>
					<DropdownMenuItem icon={<ArrowUp className="size-4" />} disabled={!editable} onSelect={() => sort(true)}>{t("Sort Z to A by this column")}</DropdownMenuItem>
				</ToolbarGroups>
				<ToolbarButton label={menusLabel} className={TOOLBAR_BUTTON} icon={menusHidden ? <Eye className="size-4" /> : <ChevronUp className="size-4" />} aria-expanded={!menusHidden} onClick={() => setMenusHidden(!menusHidden)} />
				<Input ref={fileInput} type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" className="hidden" aria-label={t("Choose a file")} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importCsv(file); }} />
			</Toolbar>
			{picker === "commands" && <ToolbarSearchDialog title={t("Search the menus")} placeholder={t("Search menu commands")} commands={commands} onClose={() => setPicker(null)} />}
			{picker === "functions" && <ToolbarSearchDialog title={t("Functions")} placeholder={t("Search functions")} commands={[...FUNCTION_NAMES, ...definedFunctions].map((name) => ({ id: name, label: name, icon: definedFunctions.includes(name) ? <FileCode className="size-4" /> : <Sigma className="size-4" />, onSelect: () => insertFunction(name) }))} onClose={() => setPicker(null)} />}
			{picker === "rotation" && <ToolbarNumberDialog title={t("Custom text rotation")} label={t("Angle in degrees")} value={typeof rotation === "number" ? rotation : 0} min={-90} max={90} onClose={() => setPicker(null)} onSave={(value) => { setPicker(null); setRotation(value); }} />}
			{picker === "zoom" && <ToolbarNumberDialog title={t("Custom zoom")} label={t("Zoom percentage")} value={zoom} min={50} max={200} onClose={() => setPicker(null)} onSave={(value) => { setPicker(null); setZoom(value); focusGrid(); }} />}
			{commandDialog && <SheetCommandDialog key={commandDialog} action={commandDialog} selection={selection} activeCell={sel.a} dataArea={dataRect()} onClose={() => { setCommandDialog(null); focusGrid(); }} onVersionNamed={onVersionNamed} />}
		</div>
	);
}


function Menu({ label, children, onCloseAutoFocus }: { label: string; children: React.ReactNode; onCloseAutoFocus?: (event: Event) => void }) {
	const menu = useSheetMenu(onCloseAutoFocus);
	return (
		<DropdownMenu open={menu.open} onOpenChange={menu.onOpenChange} modal={false}>
			<DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-auto shrink-0 rounded-md px-2 py-0.5 text-[13px] text-fg-body hover:bg-surface-muted data-[state=open]:bg-surface-muted" onPointerEnter={menu.onPointerEnter}>{label}</Button></DropdownMenuTrigger>
			<DropdownMenuContent density="compact" align="start" highlight="neutral" className="min-w-52" onCloseAutoFocus={menu.onCloseAutoFocus}>{children}</DropdownMenuContent>
		</DropdownMenu>
	);
}

function ColourMenu({ label, icon, disabled, children }: { label: string; icon: React.ReactNode; disabled: boolean; children: React.ReactNode }) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild><ToolbarButton label={label} icon={icon} disabled={disabled} className={TOOLBAR_BUTTON} /></DropdownMenuTrigger>
			<DropdownMenuContent density="compact" align="start" itemLayout="check" highlight="neutral">{children}</DropdownMenuContent>
		</DropdownMenu>
	);
}
