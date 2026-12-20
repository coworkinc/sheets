import type { Rect } from "../engine/address";
import type { Calc } from "../engine/calc";
import type { TabData } from "../model/types";

export type SelectionStatsRequest = {
	tabId: string;
	area: Rect;
	cells: TabData | undefined;
	calc: Calc | undefined;
	version: number;
};

export type SelectionStats = { sum: number; count: number };

export type SelectionStatsResult = SelectionStats & { request: SelectionStatsRequest };
