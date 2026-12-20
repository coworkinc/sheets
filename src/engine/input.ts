import type { NumFmt } from "./format";
import { serialFromDate, type V } from "./values";

export type Parsed = { formula: string | null; value: V; fmt?: NumFmt };

const CURRENCY = /^([$€£¥])\s*(-?\d{1,3}(?:,\d{3})*(?:\.\d+)?|-?\d+(?:\.\d+)?)$/;

/** What typed text means: a formula, or a value of the type it looks like. A leading ' keeps text as text. */
export function parseInput(raw: string): Parsed {
	if (raw.startsWith("=") && raw.length > 1) return { formula: raw.slice(1), value: null };
	if (raw.startsWith("'")) return { formula: null, value: raw.slice(1) };
	const text = raw.trim();
	if (text === "") return { formula: null, value: raw === "" ? null : raw };
	const upper = text.toUpperCase();
	if (upper === "TRUE") return { formula: null, value: true };
	if (upper === "FALSE") return { formula: null, value: false };
	if (/^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?(e[+-]?\d+)?$/i.test(text) || /^[+-]?\.\d+$/.test(text)) return { formula: null, value: Number(text.replace(/,/g, "")) };
	const percent = /^([+-]?(?:\d+\.?\d*|\.\d+))%$/.exec(text);
	if (percent) return { formula: null, value: Number(percent[1]) / 100, fmt: "percent" };
	const money = CURRENCY.exec(text);
	if (money) return { formula: null, value: Number(money[2].replace(/,/g, "")), fmt: "currency" };
	const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
	if (iso && Number(iso[2]) >= 1 && Number(iso[2]) <= 12 && Number(iso[3]) >= 1 && Number(iso[3]) <= 31) return { formula: null, value: serialFromDate(Number(iso[1]), Number(iso[2]), Number(iso[3])), fmt: "date" };
	return { formula: null, value: raw };
}
