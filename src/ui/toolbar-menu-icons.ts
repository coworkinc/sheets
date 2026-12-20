import { Activity, BadgeDollarSign, CalendarDays, ChartBar, CheckSquare2, Clock, FileCode, FileType, Hash, Info, MathOperations, Search, Table } from "@mailflare/plugin-sdk/host/components/icons";
import type { NumFmt } from "../engine/format";

export const NUMBER_MENU_ICONS = {
	general: Hash,
	number: Hash,
	integer: Hash,
	percent: MathOperations,
	scientific: MathOperations,
	accounting: BadgeDollarSign,
	financial: Activity,
	currency: BadgeDollarSign,
	currencyRounded: BadgeDollarSign,
	date: CalendarDays,
	time: Clock,
	datetime: CalendarDays,
	duration: Clock,
	text: FileType,
} satisfies Record<NumFmt, typeof Hash>;

export const FUNCTION_CATEGORY_ICONS = {
	Array: Table,
	"Date and time": CalendarDays,
	Information: Info,
	Logical: CheckSquare2,
	Lookup: Search,
	Math: MathOperations,
	Statistical: ChartBar,
	Text: FileType,
};

export function functionCategoryIcon(category: string) {
	return FUNCTION_CATEGORY_ICONS[category as keyof typeof FUNCTION_CATEGORY_ICONS] ?? FileCode;
}
