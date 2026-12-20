import { a1, cellId, inRect, MAX_COLS, MAX_ROWS, type Rect } from "../engine/address";
import type { NumFmt } from "../engine/format";
import type { TabData, TabMeta } from "../model/types";
import type { SavedFilterView } from "./toolbar-types";

export const SHEET_ZOOM_LEVELS = [50, 75, 90, 100, 125, 150, 200] as const;
export const SHEET_CURRENCIES = ["USD", "EUR", "GBP", "JPY", "CAD", "AUD", "CHF", "VND"] as const;
export const SHEET_FONT_SIZES = Array.from({ length: 67 }, (_, index) => index + 6);

export const TOOLBAR_BUTTON = "size-7 rounded-md text-fg-body before:content-none hover:bg-surface-strong aria-pressed:bg-accent-selected aria-pressed:text-accent-strong data-[state=open]:bg-accent-tint";

export const NUMBER_FORMAT_LABELS = {
	general: "Automatic",
	number: "Number",
	integer: "Integer",
	percent: "Percent",
	scientific: "Scientific",
	accounting: "Accounting",
	financial: "Financial",
	currency: "Currency",
	currencyRounded: "Currency (rounded)",
	date: "Date",
	time: "Time",
	datetime: "Date and time",
	duration: "Duration",
	text: "Plain text",
} as const;

export const NUMBER_FORMAT_EXAMPLES: Partial<Record<NumFmt, number>> = { percent: 0.25, date: 46030, time: 0.625, datetime: 46030.625, duration: 1.625, accounting: -1234.5, financial: -1234.5 };

export const QUICK_FUNCTIONS = ["SUM", "AVERAGE", "COUNT", "MAX", "MIN"];
export const FUNCTION_CATEGORIES = {
	"Array": "FILTER SORT SORTBY UNIQUE SEQUENCE TRANSPOSE HSTACK VSTACK TEXTSPLIT PIVOT",
	"Date and time": "DATE TODAY NOW YEAR MONTH DAY WEEKDAY DAYS EDATE EOMONTH",
	"Information": "NA ISBLANK ISNUMBER ISTEXT ISERROR ISNA",
	"Logical": "AND OR NOT TRUE FALSE IF IFERROR IFNA IFS",
	"Lookup": "VLOOKUP HLOOKUP XLOOKUP MATCH INDEX CHOOSE ROW COLUMN ROWS COLUMNS",
	"Math": "SUM PRODUCT SUMPRODUCT ROUND ROUNDUP ROUNDDOWN MOD POWER SUMIF SUMIFS",
	"Statistical": "AVERAGE MIN MAX MEDIAN COUNT COUNTA COUNTBLANK LARGE SMALL AVERAGEIF COUNTIF COUNTIFS",
	"Text": "CONCAT CONCATENATE TEXTJOIN LEFT RIGHT MID LEN LOWER UPPER PROPER TRIM SUBSTITUTE FIND SEARCH REPT VALUE TEXT",
} as const;

export function functionDestination(rect: Rect, cells: TabData, tab: TabMeta, visibleRows: number[] | null, occupied: (r: number, c: number) => boolean) {
	const first = { r: rect.r1, c: rect.c1 };
	const next = [
		{ r: rect.r2 + 1, c: rect.c1 },
		{ r: rect.r1, c: rect.c2 + 1 },
	];
	return next.find(({ r, c }) => r < MAX_ROWS && c < MAX_COLS && (!visibleRows || visibleRows.includes(r)) && cells.get(cellId(r, c))?.i === undefined && !occupied(r, c) && !tab.merges?.some((merge) => inRect(merge.rect, r, c))) ?? (rect.r1 === rect.r2 && rect.c1 === rect.c2 && !occupied(first.r, first.c) ? first : undefined);
}

export function selectedFormula(name: string, rect: Rect) {
	return `=${name}(${a1(rect.r1, rect.c1)}:${a1(rect.r2, rect.c2)})`;
}

export function readFilterViews(key: string): SavedFilterView[] {
	try {
		const views: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
		if (Array.isArray(views)) return views.filter((view) => typeof view?.name === "string" && Number.isInteger(view.spec?.col) && view.spec.col >= 0 && view.spec.col < MAX_COLS && Array.isArray(view.spec.hidden) && view.spec.hidden.every((value: unknown) => typeof value === "string"));
	} catch {
		// Storage may be unavailable or contain an older value.
	}
	return [];
}
