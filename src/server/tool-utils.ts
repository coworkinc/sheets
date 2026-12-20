import type { AgentToolContext } from "@mailflare/plugin-sdk/host/lib/agent/types";
import { colIndex, parseA1, parseRect, type Rect } from "../engine/address";
import { SheetsProblem } from "../model/ops";
import type { State, TabMeta } from "../model/types";
import type { Scope } from "./types";

export const scopeOf = (context: AgentToolContext): Scope => ({ env: context.env, db: context.env.DB, user: context.user });

export function findTab(state: State, name: string): TabMeta {
	const tab = state.doc.tabs.find((candidate) => candidate.id === name || candidate.name.toLowerCase() === name.toLowerCase());
	if (!tab) throw new SheetsProblem(`There is no tab named "${name.slice(0, 40)}".`, 404);
	return tab;
}

export const wrap = async <T>(run: () => Promise<T>) => {
	try {
		return await run();
	} catch (error) {
		if (error instanceof SheetsProblem) return { error: error.message };
		throw error;
	}
};

export function rectOf(text: string): Rect {
	const rect = parseRect(text);
	if (!rect) throw new SheetsProblem(`Invalid range "${text.slice(0, 32)}". Use A1 notation such as B2:D10.`);
	return rect;
}

export function cellOf(text: string) {
	const cell = parseA1(text);
	if (!cell) throw new SheetsProblem(`Invalid cell "${text.slice(0, 32)}". Use A1 notation such as B2.`);
	return cell;
}

/** A column given as letters ("C") or a one-based number. */
export function columnOf(value: string | number): number {
	if (typeof value === "number") return value - 1;
	const text = value.trim();
	if (/^\d+$/.test(text)) return Number(text) - 1;
	if (/^[A-Za-z]{1,3}$/.test(text)) return colIndex(text);
	throw new SheetsProblem(`Invalid column "${text.slice(0, 20)}".`);
}

export const overlaps = (a: Rect, b: Rect) => a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2;
