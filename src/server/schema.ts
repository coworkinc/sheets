import { z } from "zod";
import { MAX_COLS, MAX_ROWS } from "../engine/address";
import { NUMBER_FORMATS } from "../engine/format";
import { CHART_KINDS, LEGEND_PLACES } from "../model/chart";
import { DRAWING_HEIGHT, DRAWING_LIMIT, DRAWING_POINT_LIMIT, DRAWING_SHAPE_LIMIT, DRAWING_WIDTH, drawingIssue } from "../model/drawings";
import { BORDER_EDGES, BORDER_STROKES, PALETTE_COLOURS } from "../model/formatting";
import { sheetLink } from "../model/links";
import { imageSource, MAX_FLOATING_IMAGES, MAX_GROUPS, MAX_IMAGE_SOURCE, MAX_NAMED_FUNCTIONS } from "../model/workbook-features";

export const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const row = z.number().int().min(0).max(MAX_ROWS - 1);
const col = z.number().int().min(0).max(MAX_COLS - 1);
const tone = z.enum(["danger", "warning", "success", "accent", "muted"]);
const image = z.object({ src: z.string().max(MAX_IMAGE_SOURCE).refine((value) => imageSource(value) !== null), alt: z.string().max(200) }).strict();
const floatingImage = image.extend({ id, at: z.object({ r: row, c: col }), width: z.number().int().min(40).max(1200), height: z.number().int().min(30).max(900) });
const group = z.object({ id, start: row, end: row, collapsed: z.boolean().optional() }).strict().refine((value) => value.start <= value.end);
const functionName = z.string().regex(/^[A-Z_][A-Z0-9_]{0,49}$/);
const namedFunction = z.object({ args: z.array(functionName).max(20), formula: z.string().min(2).max(4000), description: z.string().max(300).optional() }).strict();
const coordinate = z.number().int().min(0).max(1000);
const drawingShape = z.object({
	id, kind: z.enum(["rectangle", "ellipse", "line", "arrow", "freehand", "text"]),
	x: z.number().int().min(0).max(DRAWING_WIDTH - 1), y: z.number().int().min(0).max(DRAWING_HEIGHT - 1),
	w: z.number().int().min(1).max(DRAWING_WIDTH), h: z.number().int().min(1).max(DRAWING_HEIGHT),
	ink: z.enum(["graphite", "accent", "success", "warning", "danger"]), stroke: z.number().int().min(1).max(16),
	filled: z.boolean().optional(), points: z.array(z.tuple([coordinate, coordinate])).max(DRAWING_POINT_LIMIT).optional(), text: z.string().max(300).optional(),
}).strict();
const drawing = z.object({
	id, title: z.string().max(80), at: z.object({ r: row, c: col }), width: z.number().int().min(80).max(1200),
	height: z.number().int().min(50).max(900), shapes: z.array(drawingShape).min(1).max(DRAWING_SHAPE_LIMIT),
}).strict().refine((value) => drawingIssue(value) === null);
const rect = z.object({ r1: row, c1: col, r2: row, c2: col }).refine((value) => value.r1 <= value.r2 && value.c1 <= value.c2);
export const title = z.string().trim().min(1).max(160);

export const cellColour = z.union([tone, z.enum(Object.keys(PALETTE_COLOURS) as [keyof typeof PALETTE_COLOURS, ...(keyof typeof PALETTE_COLOURS)[]])]);
export const borderLine = z.object({ stroke: z.enum(BORDER_STROKES), colour: cellColour.optional() }).strict();
export const style = z.object({ b: z.literal(1).optional(), i: z.literal(1).optional(), u: z.literal(1).optional(), s: z.literal(1).optional(), c: cellColour.optional(), bg: cellColour.optional(), a: z.enum(["l", "c", "r"]).optional(), va: z.enum(["t", "m", "b"]).optional(), w: z.literal(1).optional(), ov: z.literal(1).optional(), bd: z.literal(1).optional(), edges: z.partialRecord(z.enum(BORDER_EDGES), borderLine).optional(), fs: z.number().int().min(6).max(72).optional(), ff: z.enum(["serif", "mono"]).optional(), rot: z.union([z.number().int().min(-90).max(90), z.literal("stack")]).optional() }).strict();
const cellPatch = z.object({
	i: z.string().max(10_000).nullable().optional(),
	n: z.enum(NUMBER_FORMATS as [string, ...string[]]).nullable().optional(),
	d: z.number().int().min(0).max(10).nullable().optional(),
	s: style.nullable().optional(),
	link: z.string().max(2048).refine((value) => !!sheetLink(value)).nullable().optional(),
	note: z.string().min(1).max(2000).nullable().optional(),
	image: image.nullable().optional(),
	src: z.object({ m: z.string().min(1).max(128), l: z.number().int().min(0).max(100_000), f: z.enum(["number", "unitPrice", "shipping", "currency"]).optional() }).nullable().optional(),
}).strict();

const tabName = z.string().min(1).max(31);
const validation = z.object({ id, rect, kind: z.enum(["list", "check"]), items: z.array(z.string().min(1).max(300)).max(100).optional() });
const condition = z.object({ id, rect, rule: z.enum(["gt", "lt", "eq", "ne", "contains", "empty"]), a: z.string().max(300), bg: tone.optional(), c: tone.optional() });
const merge = z.object({ id, rect });
const lock = z.object({ id, rect, note: z.string().max(200).optional() });
const axisBound = z.number().finite().min(-1e12).max(1e12);
const chart = z.object({
	id, rect, kind: z.enum(CHART_KINDS), title: z.string().max(120).optional(), subtitle: z.string().max(160).optional(), header: z.boolean(),
	byRow: z.boolean().optional(), stacked: z.boolean().optional(), percent: z.boolean().optional(),
	legend: z.enum(LEGEND_PLACES).optional(), smooth: z.boolean().optional(), step: z.boolean().optional(), labels: z.boolean().optional(), grid: z.boolean().optional(), dual: z.boolean().optional(),
	xTitle: z.string().max(80).optional(), yTitle: z.string().max(80).optional(), yMin: axisBound.optional(), yMax: axisBound.optional(),
	at: z.object({ r: row, c: col }), w: z.number().int().min(160).max(1600), h: z.number().int().min(120).max(1200),
}).strict().refine((value) => value.yMin === undefined || value.yMax === undefined || value.yMin < value.yMax);
const tabMeta = z.object({
	id, name: tabName, color: tone.optional(), hidden: z.literal(1).optional(),
	colW: z.record(z.string().regex(/^\d{1,3}$/), z.number().int().min(20).max(900)).optional(),
	frozenR: z.number().int().min(0).max(100).optional(), frozenC: z.number().int().min(0).max(20).optional(),
	valid: z.array(validation).max(100).optional(), cond: z.array(condition).max(100).optional(),
	merges: z.array(merge).max(2000).optional(), locks: z.array(lock).max(100).optional(), charts: z.array(chart).max(50).optional(),
	rowGroups: z.array(group).max(MAX_GROUPS).optional(), columnGroups: z.array(group).max(MAX_GROUPS).optional(), images: z.array(floatingImage).max(MAX_FLOATING_IMAGES).optional(),
	drawings: z.array(drawing).max(DRAWING_LIMIT).optional(),
	style: style.optional(),
}).strict();
const tabPatch = z.object({
	name: tabName.optional(), color: tone.nullable().optional(), hidden: z.literal(1).nullable().optional(),
	colW: tabMeta.shape.colW.nullable(), frozenR: z.number().int().min(0).max(100).nullable().optional(), frozenC: z.number().int().min(0).max(20).nullable().optional(),
	valid: z.array(validation).max(100).nullable().optional(), cond: z.array(condition).max(100).nullable().optional(),
	merges: z.array(merge).max(2000).nullable().optional(), locks: z.array(lock).max(100).nullable().optional(), charts: z.array(chart).max(50).nullable().optional(),
	rowGroups: z.array(group).max(MAX_GROUPS).nullable().optional(), columnGroups: z.array(group).max(MAX_GROUPS).nullable().optional(), images: z.array(floatingImage).max(MAX_FLOATING_IMAGES).nullable().optional(),
	drawings: z.array(drawing).max(DRAWING_LIMIT).nullable().optional(),
	style: style.nullable().optional(),
}).partial().strict();

export const op = z.discriminatedUnion("k", [
	z.object({ k: z.literal("set"), tab: id, r: row, c: col, p: cellPatch, prev: z.string().max(10_000).nullable().optional() }),
	z.object({ k: z.enum(["ins", "del"]), tab: id, axis: z.enum(["r", "c"]), at: z.number().int().min(0).max(MAX_ROWS), n: z.number().int().min(1).max(1000) }),
	z.object({ k: z.literal("shift"), tab: id, axis: z.enum(["r", "c"]), rect, deleting: z.boolean() }),
	z.object({ k: z.literal("axisGroup"), tab: id, axis: z.enum(["r", "c"]), id, group: group.nullable() }),
	z.object({ k: z.literal("floatingImage"), tab: id, id, image: floatingImage.nullable() }),
	z.object({ k: z.literal("drawing"), tab: id, id, drawing: drawing.nullable() }),
	z.object({ k: z.literal("namedFunction"), name: functionName, definition: namedFunction.nullable() }),
	z.object({ k: z.literal("importFunctions"), entries: z.array(z.object({ name: functionName, definition: namedFunction, previous: namedFunction.nullable() }).strict()).min(1).max(MAX_NAMED_FUNCTIONS) }),
	z.object({ k: z.literal("tabAdd"), meta: tabMeta, index: z.number().int().min(0).max(100) }),
	z.object({ k: z.literal("tabDel"), id }),
	z.object({ k: z.literal("tabMeta"), id, patch: tabPatch }),
	z.object({ k: z.literal("tabMove"), id, index: z.number().int().min(0).max(100) }),
	z.object({ k: z.literal("names"), names: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,49}$/), z.string().max(200)) }),
	z.object({ k: z.literal("currency"), code: z.string().regex(/^[A-Z]{3}$/) }),
]);

export const batch = z.object({
	id, base: z.number().int().min(0), label: z.string().trim().max(160).default("Edit"),
	ops: z.array(op).min(1).max(5000), proposal: id.optional(),
});

export const create = z.object({
	title: title.default("Untitled sheet"),
	template: z.enum(["blank", "quotes", "invoices", "leads", "budget"]).default("blank"),
	/** Rows of the first tab, for an import. Each cell is typed input. */
	rows: z.array(z.array(z.string().max(10_000)).max(MAX_COLS)).max(MAX_ROWS).optional(),
	tabName: tabName.optional(),
});

export const settings = z.object({ title: title.optional(), starred: z.boolean().optional(), trashed: z.boolean().optional() });
export const duplicateRequest = z.object({ title: title.optional() });
export const syncRequest = z.object({ after: z.number().int().min(0), at: z.object({ tab: id, r: row, c: col }).nullable().optional() });
export const shareRequest = z.object({ email: z.string().trim().toLowerCase().email().max(254), role: z.enum(["viewer", "commenter", "editor"]) });
export const commentRequest = z.object({ tab: id, r: row, c: col, body: z.string().trim().min(1).max(2000), parent: id.optional() });
export const versionRequest = z.object({ revision: z.number().int().min(0), name: title });
export const restoreRequest = z.object({ revision: z.number().int().min(0) });
export const evidenceRequest = z.object({ tab: id, r: row, c: col });
export const mailPreview = z.object({ ids: z.array(z.string().min(1).max(128)).min(1).max(25) });
export const proposalEdits = z.array(z.object({ ref: z.string().max(16), value: z.string().max(10_000) })).min(1).max(250);

export const mergeSend = z.object({
	mailboxId: z.string().min(1).max(200),
	from: z.string().min(3).max(500),
	confirm: z.literal(true),
	messages: z.array(z.object({ to: z.string().min(3).max(320), subject: z.string().min(1).max(500), body: z.string().min(1).max(100_000) })).min(1).max(100),
});
export const refreshRequest = z.object({ tab: id.optional() });
