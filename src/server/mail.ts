import { isPluginEnabled } from "@mailflare/plugin-sdk/host/lib/plugins/host";
import { getMessageWithBodyForUser } from "@mailflare/plugin-sdk/host/lib/email/inbound";
import { htmlToReadableText } from "@mailflare/plugin-sdk/host/lib/email/reply-content-utils";
import type { SessionUser } from "@mailflare/plugin-sdk/host/lib/auth/types";
import { SheetsProblem } from "../model/ops";

export type MailSource = { id: string; subject: string; from: string; href: string; text: string; date: string };

/** Reads a message the person can open. The same permission check as Mail itself, every time. */
export async function readSource(env: CloudflareEnv, user: SessionUser, id: string): Promise<MailSource> {
	if (!(await isPluginEnabled(env, "app-email"))) throw new SheetsProblem("Mail is not available.", 404);
	const data = await getMessageWithBodyForUser(env, user, id);
	if (!data || data.message.status === "draft") throw new SheetsProblem("This message is not available.", 404);
	const text = (data.body.textBody || htmlToReadableText(data.body.htmlBody)).replace(/\r\n?/g, "\n").slice(0, 24_000);
	return {
		id,
		subject: data.message.subject ?? "",
		from: data.message.fromAddr,
		href: (data.message.direction === "outbound" ? "/sent/" : "/inbox/") + encodeURIComponent(id),
		text,
		date: String(data.message.createdAt ?? ""),
	};
}

export type Extracted = {
	supplier: string;
	number: string;
	currency: string;
	unitPrice: number | null;
	shipping: number | null;
	/** Line of the message text where each value was found. */
	lines: Partial<Record<"number" | "unitPrice" | "shipping" | "currency", number>>;
};

const SYMBOLS: Record<string, string> = { "$": "USD", "€": "EUR", "£": "GBP", "¥": "JPY" };
const MONEY = /(?:\b([A-Z]{3})\s*|([$€£¥])\s*)?(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?:\s*([A-Z]{3})\b)?/;

/** "1,234.50" and "1.234,50" both read as 1234.5. */
export function parseAmount(raw: string): number | null {
	const last = Math.max(raw.lastIndexOf("."), raw.lastIndexOf(","));
	const decimals = last >= 0 && raw.length - last - 1 <= 2 && !(raw.length - last - 1 === 3);
	const value = decimals ? Number(raw.slice(0, last).replace(/[.,]/g, "") + "." + raw.slice(last + 1)) : Number(raw.replace(/[.,]/g, ""));
	return Number.isFinite(value) && value >= 0 && value < 1e12 ? value : null;
}

export function supplierName(from: string) {
	const named = /^\s*"?([^"<]+?)"?\s*<[^>]+>\s*$/.exec(from);
	if (named) return named[1].trim().slice(0, 160);
	const domain = from.split("@")[1]?.split(".")[0] ?? from;
	return (domain.charAt(0).toUpperCase() + domain.slice(1)).slice(0, 160);
}

/** Looks for a quote number, a unit price, shipping and a currency in the text. A person always reviews the result. */
export function extractQuote(source: MailSource): Extracted {
	const found: Extracted = { supplier: supplierName(source.from), number: "", currency: "", unitPrice: null, shipping: null, lines: {} };
	const currencies = new Set<string>();
	source.text.split("\n").forEach((line, index) => {
		if (/^\s*>/.test(line)) return;
		const number = /\b(?:quote|quotation|offer)\s*(?:number|no\.?|#)?\s*[:#]?\s*([A-Z0-9][\w-]{1,40})/i.exec(line);
		if (number && !found.number && /\d/.test(number[1])) {
			found.number = number[1];
			found.lines.number = index;
		}
		const price = /^\s*[-*•]?\s*(?:unit\s+(?:price|cost)|price\s+per\s+unit|price)\s*(?:[:=–-]|\bis\b)\s*(.+)$/i.exec(line);
		const ship = /^\s*[-*•]?\s*(?:shipping|freight|delivery)(?:\s+(?:cost|charge|fee))?\s*(?:[:=–-]|\bis\b)\s*(.+)$/i.exec(line);
		const [field, rest] = price ? (["unitPrice", price[1]] as const) : ship ? (["shipping", ship[1]] as const) : [null, ""];
		if (!field || found[field] !== null) return;
		if (field === "shipping" && /^(?:free|included|no charge|none)\b/i.test(rest)) {
			found.shipping = 0;
			found.lines.shipping = index;
			return;
		}
		const money = MONEY.exec(rest);
		const amount = money ? parseAmount(money[3]) : null;
		if (!money || amount === null) return;
		found[field] = amount;
		found.lines[field] = index;
		const code = money[1] ?? money[4] ?? (money[2] ? SYMBOLS[money[2]] : undefined);
		if (code) {
			currencies.add(code);
			found.lines.currency ??= index;
		}
	});
	if (currencies.size === 1) found.currency = [...currencies][0];
	else if (currencies.size > 1) {
		found.shipping = null;
		delete found.lines.shipping;
		delete found.lines.currency;
	}
	return found;
}

/** The lines around one line of a message, for showing where a value came from. */
export function excerpt(source: MailSource, line: number) {
	const lines = source.text.split("\n");
	if (line < 0 || line >= lines.length) return null;
	return { line, before: lines.slice(Math.max(0, line - 1), line), text: lines[line], after: lines.slice(line + 1, line + 2) };
}
