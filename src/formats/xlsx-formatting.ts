import { BORDER_EDGES, BORDER_STROKES, PALETTE_COLOURS } from "../model/formatting";
import type { BorderStroke, CellBorders, CellColour } from "../model/formatting-types";
import type { Tone } from "../model/types";
import { toneNear } from "./model";
import { kid, type XNode } from "./xml";

const TONE_FILL: Record<Tone, string> = { danger: "FFC7CE", warning: "FFEB9C", success: "C6EFCE", accent: "DDEBF7", muted: "EDEDED" };
const TONE_INK: Record<Tone, string> = { danger: "9C0006", warning: "9C5700", success: "006100", accent: "1F4E79", muted: "7F7F7F" };
const palette = Object.entries(PALETTE_COLOURS);

export function xlsxColour(colour: CellColour, target: "text" | "fill") {
	if (colour in PALETTE_COLOURS) {
		const swatch = PALETTE_COLOURS[colour as keyof typeof PALETTE_COLOURS];
		return target === "text" ? swatch.textRgb : swatch.fillRgb;
	}
	return (target === "text" ? TONE_INK : TONE_FILL)[colour as Tone];
}

export function readXlsxColour(rgb: string | undefined, target: "text" | "fill"): CellColour | undefined {
	if (!rgb) return undefined;
	const hex = rgb.slice(-6).toUpperCase();
	const match = palette.find(([, swatch]) => (target === "text" ? swatch.textRgb : swatch.fillRgb) === hex);
	return match ? match[0] as CellColour : toneNear(rgb);
}

export function writeXlsxBorder(edges: CellBorders | undefined): string {
	const sides = ["left", "right", "top", "bottom"] as const;
	return "<border>" + sides.map((edge) => {
		const line = edges?.[edge];
		if (!line) return `<${edge}/>`;
		const colour = line.colour ? `<color rgb="FF${xlsxColour(line.colour, "text")}"/>` : '<color auto="1"/>';
		return `<${edge} style="${line.stroke}">${colour}</${edge}>`;
	}).join("") + "<diagonal/></border>";
}

export function readXlsxBorder(node: XNode): CellBorders | undefined {
	const edges: CellBorders = {};
	for (const edge of BORDER_EDGES) {
		const side = kid(node, edge);
		const stroke = side?.a.style as BorderStroke | undefined;
		if (!stroke || !BORDER_STROKES.includes(stroke)) continue;
		edges[edge] = { stroke, colour: readXlsxColour(kid(side, "color")?.a.rgb, "text") };
	}
	return Object.keys(edges).length ? edges : undefined;
}
