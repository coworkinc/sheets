import { dateFromSerial, isError, toText, type V } from "./values";

export type NumFmt = "general" | "number" | "integer" | "percent" | "scientific" | "accounting" | "financial" | "currency" | "currencyRounded" | "date" | "time" | "datetime" | "duration" | "text";
export const NUMBER_FORMATS: NumFmt[] = ["general", "number", "integer", "percent", "scientific", "accounting", "financial", "currency", "currencyRounded", "date", "time", "datetime", "duration", "text"];
export const DEFAULT_NUMBER_DECIMALS: Partial<Record<NumFmt, number>> = { number: 2, currency: 2, accounting: 2, financial: 2, scientific: 2 };

export type FormatOptions = { fmt?: NumFmt; decimals?: number; currency?: string; locale?: string };

function group(value: number, decimals: number, locale: string, style: Intl.NumberFormatOptions = {}) {
	try {
		return new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals, ...style }).format(value);
	} catch {
		return value.toFixed(decimals);
	}
}

function dateText(value: number) {
	const { year, month, day } = dateFromSerial(value);
	return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function clockText(seconds: number) {
	return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((part) => String(part).padStart(2, "0")).join(":");
}

/** Text shown for a computed value. `align` is where the value sits when the cell sets no alignment. */
export function formatValue(value: V, options: FormatOptions = {}): { text: string; align: "l" | "r" | "c" } {
	const { fmt = "general", decimals, currency = "USD", locale = "en-US" } = options;
	if (isError(value)) return { text: value.code, align: "c" };
	if (typeof value === "boolean") return { text: value ? "TRUE" : "FALSE", align: "c" };
	if (value === null) return { text: "", align: "l" };
	if (typeof value === "string") return { text: value, align: "l" };
	if (!Number.isFinite(value)) return { text: "#NUM!", align: "c" };
	switch (fmt) {
		case "text": return { text: toText(value), align: "l" };
		case "integer": return { text: group(value, 0, locale), align: "r" };
		case "number": return { text: group(value, decimals ?? 2, locale), align: "r" };
		case "percent": return { text: group(value * 100, decimals ?? 0, locale) + "%", align: "r" };
		case "currency": return { text: group(value, decimals ?? 2, locale, { style: "currency", currency }), align: "r" };
		case "currencyRounded": return { text: group(value, decimals ?? 0, locale, { style: "currency", currency }), align: "r" };
		case "scientific": return { text: group(value, decimals ?? 2, locale, { notation: "scientific" }), align: "r" };
		case "accounting": return { text: value === 0 ? "—" : group(value, decimals ?? 2, locale, { style: "currency", currency, currencySign: "accounting" }), align: "r" };
		case "financial": {
			const amount = group(Math.abs(value), decimals ?? 2, locale);
			return { text: value < 0 ? `(${amount})` : value === 0 ? "—" : amount, align: "r" };
		}
		case "date": return { text: dateText(value), align: "r" };
		case "time":
		case "datetime": {
			const rounded = Math.round((value - Math.floor(value)) * 86400);
			const clock = clockText(rounded % 86400);
			return { text: fmt === "time" ? clock : `${dateText(Math.floor(value) + Math.floor(rounded / 86400))} ${clock}`, align: "r" };
		}
		case "duration": {
			const seconds = Math.round(Math.abs(value) * 86400);
			return Number.isSafeInteger(seconds) ? { text: (value < 0 ? "−" : "") + clockText(seconds), align: "r" } : { text: "#NUM!", align: "c" };
		}
		default: {
			if (decimals !== undefined) return { text: group(value, decimals, locale), align: "r" };
			const text = Math.abs(value) >= 1e11 || (Math.abs(value) < 1e-6 && value !== 0) ? value.toExponential(5).replace(/\.?0+e/, "e") : String(Number(value.toPrecision(11)));
			return { text, align: "r" };
		}
	}
}

/** The TEXT() function: a small set of patterns. */
export function textFunction(value: number, pattern: string): string {
	const lower = pattern.toLowerCase();
	if (/[ymd]/.test(lower) && !/[0#]/.test(lower)) {
		const { year, month, day } = dateFromSerial(value);
		return lower.replace(/yyyy/g, String(year)).replace(/yy/g, String(year).slice(-2)).replace(/mm/g, String(month).padStart(2, "0")).replace(/dd/g, String(day).padStart(2, "0")).replace(/m/g, String(month)).replace(/d/g, String(day));
	}
	const percent = pattern.includes("%");
	const decimals = /\.(0+|#+)/.exec(pattern)?.[1].length ?? 0;
	const text = group(percent ? value * 100 : value, decimals, "en-US", { useGrouping: pattern.includes(",") });
	return pattern.includes("$") ? "$" + text : percent ? text + "%" : text;
}
