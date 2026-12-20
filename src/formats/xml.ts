import { FormatError } from "./zip";

/** A small XML reader for spreadsheet parts. Names lose their namespace prefix. DTDs are refused, so entities cannot expand. */
export type XNode = { n: string; a: Record<string, string>; c: XNode[]; t: string };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text: string) => (text.includes("&") ? text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, body: string) => {
	if (body[0] === "#") {
		const code = body[1].toLowerCase() === "x" ? parseInt(body.slice(2), 16) : Number(body.slice(1));
		return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
	}
	return ENTITIES[body.toLowerCase()] ?? all;
}) : text);

const local = (name: string) => {
	const colon = name.indexOf(":");
	return colon < 0 ? name : name.slice(colon + 1);
};

export function parseXml(source: string | Uint8Array): XNode {
	const text = typeof source === "string" ? source : new TextDecoder().decode(source);
	if (/<!DOCTYPE|<!ENTITY/i.test(text.slice(0, 4096)) || /<!ENTITY/i.test(text)) throw new FormatError("This file contains a document type definition, which Sheets does not open.");
	const root: XNode = { n: "#root", a: {}, c: [], t: "" };
	const stack: XNode[] = [root];
	let at = 0;
	const length = text.length;
	while (at < length) {
		const open = text.indexOf("<", at);
		if (open < 0) break;
		if (open > at) {
			const top = stack[stack.length - 1];
			top.t += decode(text.slice(at, open));
		}
		if (text.startsWith("<!--", open)) {
			const close = text.indexOf("-->", open + 4);
			at = close < 0 ? length : close + 3;
		} else if (text.startsWith("<![CDATA[", open)) {
			const close = text.indexOf("]]>", open + 9);
			stack[stack.length - 1].t += text.slice(open + 9, close < 0 ? length : close);
			at = close < 0 ? length : close + 3;
		} else if (text[open + 1] === "?" || text[open + 1] === "!") {
			const close = text.indexOf(">", open);
			at = close < 0 ? length : close + 1;
		} else if (text[open + 1] === "/") {
			const close = text.indexOf(">", open);
			if (stack.length > 1) stack.pop();
			at = close < 0 ? length : close + 1;
		} else {
			let close = open + 1;
			let quote = "";
			while (close < length) {
				const char = text[close];
				if (quote) {
					if (char === quote) quote = "";
				} else if (char === '"' || char === "'") quote = char;
				else if (char === ">") break;
				close += 1;
			}
			const raw = text.slice(open + 1, close);
			const selfClosing = raw.endsWith("/");
			const body = selfClosing ? raw.slice(0, -1) : raw;
			const split = body.search(/\s/);
			const name = local(split < 0 ? body : body.slice(0, split));
			const node: XNode = { n: name, a: {}, c: [], t: "" };
			if (split >= 0) {
				const attrs = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
				let match: RegExpExecArray | null;
				const rest = body.slice(split);
				while ((match = attrs.exec(rest))) node.a[local(match[1])] = decode(match[3] ?? match[4] ?? "");
			}
			stack[stack.length - 1].c.push(node);
			if (!selfClosing) stack.push(node);
			if (stack.length > 200) throw new FormatError("This file is nested too deeply.");
			at = close + 1;
		}
	}
	return root.c[0] ?? root;
}

export const kids = (node: XNode | undefined, name: string) => (node ? node.c.filter((child) => child.n === name) : []);
export const kid = (node: XNode | undefined, name: string) => node?.c.find((child) => child.n === name);
/** All the text under a node, in order. */
export function textOf(node: XNode | undefined): string {
	if (!node) return "";
	return node.t + node.c.map(textOf).join("");
}

export const escapeXml = (text: string) => text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
