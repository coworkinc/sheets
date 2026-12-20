import { xlsxColour } from "../formats/xlsx-formatting";
import { BORDER_EDGES, PALETTE_COLOURS } from "../model/formatting";
import type { CellBorders, CellColour } from "../model/formatting-types";
import type { Style } from "../model/types";

const NUMBER_FORMAT = "--sheet-clipboard-number-format";
const PALETTE: CellColour[] = ["danger", "warning", "success", "accent", "muted", ...Object.keys(PALETTE_COLOURS) as CellColour[]];
const ELEMENT_STYLES: Record<string, string> = {
	b: "font-weight:bold", strong: "font-weight:bold", th: "font-weight:bold;text-align:center",
	i: "font-style:italic", em: "font-style:italic", u: "text-decoration:underline",
	s: "text-decoration:line-through", strike: "text-decoration:line-through", del: "text-decoration:line-through",
};

function officeCss(css: string) {
	return css.replace(/(?:mso-number-format|vnd\.ms-excel\.numberformat)\s*:/gi, NUMBER_FORMAT + ":");
}

export function clipboardStyles(fragment: DocumentFragment, google: boolean) {
	const rules = Array.from(fragment.querySelectorAll("style")).flatMap((element) => {
		if (typeof CSSStyleSheet === "undefined" || !CSSStyleSheet.prototype.replaceSync) return [];
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(officeCss((element.textContent ?? "").replace(/^\s*<!--|-->\s*$/g, "")));
		return Array.from(sheet.cssRules).flatMap((rule) => {
			if (!(rule instanceof CSSStyleRule)) return [];
			return rule.selectorText.split(",").map((selector) => selector.trim()).filter((selector) => {
				// Spreadsheet applications emit simple tag and class rules. Google also emits a gridline rule for every td.
				return /^(?:[a-z][\w-]*)?(?:[.#][\w-]+)*$/i.test(selector) && selector !== "" && !(google && selector.toLowerCase() === "td");
			}).map((selector) => ({ selector, css: rule.style.cssText, specificity: (selector.match(/#/g)?.length ?? 0) * 100 + (selector.match(/\./g)?.length ?? 0) * 10 + Number(/^\w/.test(selector)) }));
		});
	}).sort((a, b) => a.specificity - b.specificity);
	const cache = new WeakMap<Element, CSSStyleDeclaration>();
	return (element: Element) => {
		const previous = cache.get(element);
		if (previous) return previous;
		const style = document.createElement("span").style;
		if (Object.hasOwn(ELEMENT_STYLES, element.localName)) style.cssText = ELEMENT_STYLES[element.localName];
		for (const [attribute, property] of [["align", "text-align"], ["valign", "vertical-align"], ["bgcolor", "background-color"], ["color", "color"], ["face", "font-family"]]) {
			const value = element.getAttribute(attribute);
			if (value) style.setProperty(property, value === "center" && attribute === "valign" ? "middle" : value);
		}
		const declarations = rules.filter((rule) => element.matches(rule.selector)).map((rule) => rule.css);
		style.cssText = [style.cssText, ...declarations, officeCss(element.getAttribute("style") ?? "")].join(";");
		cache.set(element, style);
		return style;
	};
}

export function officeNumberFormat(style: CSSStyleDeclaration) {
	const value = style.getPropertyValue(NUMBER_FORMAT).trim().replace(/^(["'])(.*)\1$/, "$2");
	return value.replace(/\\([\da-f]{1,6})\s?|\\(.)/gi, (_, hex: string | undefined, escaped: string) => {
		if (!hex) return escaped;
		const point = parseInt(hex, 16);
		return point <= 0x10ffff ? String.fromCodePoint(point) : "";
	});
}

function rgb(hex: string) {
	return [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
}

const SWATCHES = PALETTE.map((colour) => ({ colour, text: rgb(xlsxColour(colour, "text")), fill: rgb(xlsxColour(colour, "fill")) }));

function colourMapper() {
	const context = document.createElement("canvas").getContext("2d");
	const cache = new Map<string, CellColour | undefined>();
	return (value: string, target: "text" | "fill") => {
		if (!context || !value || /^(?:currentcolor|windowtext|transparent|inherit|initial|unset)$/i.test(value)) return;
		const key = target + value;
		if (cache.has(key)) return cache.get(key);
		context.fillStyle = "transparent";
		context.fillStyle = value;
		const parsed = /^#([\da-f]{6})$/i.exec(String(context.fillStyle));
		if (!parsed) return;
		const channels = rgb(parsed[1]);
		const isDefault = target === "text" ? channels.every((channel) => channel < 12) : channels.every((channel) => channel > 250);
		let closest: CellColour | undefined;
		let distance = Infinity;
		if (!isDefault) for (const swatch of SWATCHES) {
			const difference = channels.reduce((sum, channel, index) => sum + (channel - swatch[target][index]) ** 2, 0);
			if (difference < distance) {
				distance = difference;
				closest = swatch.colour;
			}
		}
		cache.set(key, closest);
		return closest;
	};
}

function pixels(length: string) {
	const match = /^([\d.]+)(px|pt)$/.exec(length);
	return match ? Number(match[1]) * (match[2] === "pt" ? 4 / 3 : 1) : 0;
}

export function clipboardStyleReader(fragment: DocumentFragment, google: boolean) {
	const styleFor = clipboardStyles(fragment, google);
	const colour = colourMapper();
	return (cell: Element, content: Element[]) => {
		const cellStyle = styleFor(cell);
		const row = cell.closest("tr");
		const lineage = [cell.closest("table"), row, cell, ...content].filter((element): element is Element => !!element).map(styleFor);
		const last = (property: string) => lineage.map((style) => style.getPropertyValue(property)).filter(Boolean).at(-1) ?? "";
		const weight = last("font-weight");
		const decoration = lineage.map((style) => style.textDecorationLine).join(" ");
		const size = pixels(last("font-size")) * 3 / 4;
		const family = last("font-family");
		const align = last("text-align");
		const vertical = cellStyle.verticalAlign || (row && styleFor(row).verticalAlign);
		const wrap = last("white-space");
		const style: Style = {};
		if (/^(?:bold|bolder)$/.test(weight) || Number(weight) >= 600) style.b = 1;
		if (/^(?:italic|oblique)/.test(last("font-style"))) style.i = 1;
		if (decoration.includes("underline")) style.u = 1;
		if (decoration.includes("line-through")) style.s = 1;
		const ink = colour(last("color"), "text");
		const fill = colour(cellStyle.backgroundColor || (row && styleFor(row).backgroundColor) || "", "fill");
		if (ink) style.c = ink;
		if (fill) style.bg = fill;
		if (size) style.fs = Math.max(6, Math.min(72, Math.round(size)));
		if (/\b(?:monospace|courier|consolas)\b/i.test(family)) style.ff = "mono";
		else if (/(?:^|,\s*)serif$|\b(?:times new roman|georgia|cambria|garamond)\b/i.test(family)) style.ff = "serif";
		if (["left", "center", "right"].includes(align)) style.a = align === "center" ? "c" : align === "right" ? "r" : "l";
		if (vertical === "top" || vertical === "middle" || vertical === "bottom") style.va = vertical === "middle" ? "m" : vertical === "top" ? "t" : "b";
		if (["normal", "pre-wrap", "pre-line", "break-spaces", "preserve wrap"].includes(wrap)) style.w = 1;
		const edges: CellBorders = {};
		for (const edge of BORDER_EDGES) {
			const line = cellStyle.getPropertyValue(`border-${edge}-style`);
			const width = cellStyle.getPropertyValue(`border-${edge}-width`);
			if (!line || line === "none" || line === "hidden" || width === "0px") continue;
			const stroke = line === "dashed" || line === "dotted" || line === "double" ? line : pixels(width) >= 2 || width === "thick" ? "medium" : "thin";
			const ink = colour(cellStyle.getPropertyValue(`border-${edge}-color`), "text");
			edges[edge] = { stroke, ...(ink && { colour: ink }) };
		}
		if (Object.keys(edges).length) style.edges = edges;
		return { style: Object.keys(style).length ? style : undefined, numberFormat: lineage.map(officeNumberFormat).filter(Boolean).at(-1) };
	};
}
