import type { NumFmt } from "../engine/format";

const BUILTIN: Record<number, NumFmt> = { 1: "integer", 2: "number", 3: "integer", 4: "number", 9: "percent", 10: "percent", 11: "scientific", 14: "date", 15: "date", 16: "date", 17: "date", 18: "time", 19: "time", 20: "time", 21: "time", 22: "datetime", 37: "integer", 38: "integer", 39: "number", 40: "number", 44: "currency", 42: "currency", 41: "number", 43: "number", 45: "time", 46: "duration", 47: "time", 48: "scientific", 49: "text" };

const EXTRA_CODES = {
	scientific: "0.00E+00",
	accounting: '"$"#,##0.00;("$"#,##0.00);"-"',
	financial: '#,##0.00;(#,##0.00);"-"',
	currencyRounded: '"$"#,##0',
	time: "hh:mm:ss",
	datetime: "yyyy-mm-dd hh:mm:ss",
	duration: "[h]:mm:ss",
} satisfies Partial<Record<NumFmt, string>>;

/** The closest number format Sheets has for a format code (or a built-in format number) from another program. */
export function numFmtFor(id: number | undefined, code: string | undefined): NumFmt {
	if (code === undefined) return (id !== undefined && BUILTIN[id]) || "general";
	const preset = (Object.keys(EXTRA_CODES) as (keyof typeof EXTRA_CODES)[]).find((format) => EXTRA_CODES[format] === code);
	if (preset) return preset;
	if (/\[(h+|m+|s+)\]/i.test(code)) return "duration";
	const plain = code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, (block) => (/\[\$[^\]-]*[€$£¥]/.test(block) ? "$" : "")).replace(/\\./g, "");
	const first = plain.split(";")[0];
	if (/^general$/i.test(first.trim())) return "general";
	if (first.includes("@")) return "text";
	if (first.includes("%")) return "percent";
	if (/[€$£¥]/.test(first)) return "currency";
	if (/e[+-]0/i.test(first)) return "scientific";
	if (/[hs]:|:[ms]/i.test(first)) return /[yd]/i.test(first) ? "datetime" : "time";
	if (/[ymd]/i.test(first) && !/[0#]/.test(first)) return "date";
	if (/0\.0|#\.0|0\.#/.test(first)) return "number";
	if (/#,##0|^0+$/.test(first)) return "integer";
	return (id !== undefined && BUILTIN[id]) || "general";
}

/** Format code to write for a number format. */
export const CODES: Record<NumFmt, string> = { general: "General", number: "#,##0.00", integer: "#,##0", percent: "0%", currency: '"$"#,##0.00', date: "yyyy-mm-dd", text: "@", ...EXTRA_CODES };
