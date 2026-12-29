import { z } from "zod";
import { recordActivity } from "@mailflare/plugin-sdk/host/lib/activity/record";
import { cellId } from "./engine/address";
import { SheetsProblem } from "./model/ops";
import { toSnapshot } from "./model/state";
import { duplicateWorkbook } from "./server/duplicate";
import { body, json, route } from "./server/http";
import { excerpt, extractQuote, readSource } from "./server/mail";
import { checkProposalBatch, dismissProposal, listProposals, readProposal } from "./server/proposals";
import { addComment, accessList, applyBatch, comments, createWorkbook, deleteComment, deleteForever, history, listWorkbooks, loadForClient, nameVersion, open, resolveComment, restore, share, sync, unshare, updateSettings } from "./server/store";
import type { Doc } from "./model/types";
import { sendMerge } from "./server/merge";
import { batch, commentRequest, create, duplicateRequest, evidenceRequest, mailPreview, mergeSend, refreshRequest, restoreRequest, settings, shareRequest, syncRequest, versionRequest } from "./server/schema";
import { stateFromRows, templateState } from "./server/templates";
import { FormatError, googleSheetId, importFile, MAX_IMPORT_BYTES } from "./formats";

async function importAndCreate(scope: Parameters<typeof createWorkbook>[0], bytes: Uint8Array, fileName: string) {
	try {
		const result = await importFile(bytes, fileName);
		const title = fileName.replace(/\.[^.]+$/, "").trim().slice(0, 160) || "Imported";
		return { id: await createWorkbook(scope, { title, state: result.state }), notes: result.notes, kind: result.kind };
	} catch (error) {
		if (error instanceof FormatError) throw new SheetsProblem(error.message, 422);
		throw error;
	}
}

export default {
	"sheets": {
		GET: route(async (_request, _params, scope) => json(await listWorkbooks(scope))),
		POST: route(async (request, _params, scope) => {
			const input = await body(request, create);
			const state = input.rows ? stateFromRows(input.rows, input.tabName) : templateState(input.template);
			return json({ id: await createWorkbook(scope, { title: input.title, state }) }, 201);
		}),
	},
	"sheets/import": {
		/** The raw bytes of a spreadsheet file; the format is found from its content. */
		POST: route(async (request, _params, scope) => {
			const length = Number(request.headers.get("content-length") ?? 0);
			if (length > MAX_IMPORT_BYTES) throw new SheetsProblem("This file is larger than 25 MB.", 413);
			const bytes = new Uint8Array(await request.arrayBuffer());
			const name = decodeURIComponent(request.headers.get("x-file-name") ?? "Imported").slice(0, 200);
			return json(await importAndCreate(scope, bytes, name), 201);
		}),
	},
	"sheets/import/google": {
		/** Reads a Google Sheet shared with "anyone with the link", through Google's own export address. */
		POST: route(async (request, _params, scope) => {
			const { url } = await body(request, z.object({ url: z.string().max(500) }));
			const id = googleSheetId(url);
			if (!id) throw new SheetsProblem("Paste the address of a Google Sheet, such as https://docs.google.com/spreadsheets/d/…");
			const response = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`, { redirect: "follow", headers: { Accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } });
			const type = response.headers.get("content-type") ?? "";
			if (!response.ok || type.includes("text/html")) throw new SheetsProblem("Google did not share this sheet. Set it to “Anyone with the link can view”, or download it from Google Sheets as .xlsx and import the file.", 422);
			const declared = Number(response.headers.get("content-length") ?? 0);
			if (declared > MAX_IMPORT_BYTES) throw new SheetsProblem("This sheet is larger than 25 MB.", 413);
			const bytes = new Uint8Array(await response.arrayBuffer());
			return json(await importAndCreate(scope, bytes, "Google Sheet"), 201);
		}),
	},
	"sheets/mail/preview": {
		POST: route(async (request, _params, scope) => {
			const { ids } = await body(request, mailPreview);
			const sources = await Promise.all([...new Set(ids)].map((message) => readSource(scope.env, scope.user, message)));
			return json({ items: sources.map((source) => ({ id: source.id, subject: source.subject, from: source.from, href: source.href, fields: extractQuote(source) })) });
		}),
	},
	"sheets/[id]": {
		GET: route(async (request, { id }, scope) => {
			const { wb, role, state } = await loadForClient(scope, id);
			// The editor asks with ?open=1 once per opening; reloads while it stays open are not views.
			if (new URL(request.url).searchParams.get("open") === "1") await recordActivity(scope.env, { type: "sheets.viewed", actorUserId: scope.user.id, metadata: { documentId: id }, request });
			return json({ id: wb.id, title: wb.title, starred: !!Number(wb.starred), trashed: !!Number(wb.trashed), revision: Number(wb.revision), role, viewerId: scope.user.id, snapshot: toSnapshot(state) });
		}),
		PATCH: route(async (request, { id }, scope) => {
			const input = await body(request, batch);
			await checkProposalBatch(scope, id, input as never);
			return json(await applyBatch(scope, id, input as never));
		}),
		DELETE: route(async (_request, { id }, scope) => {
			await deleteForever(scope, id);
			return json({ ok: true });
		}),
	},
	"sheets/[id]/export": {
		/** The file is made in the browser; this only notes that it happened. */
		POST: route(async (request, { id }, scope) => {
			const { kind } = await body(request, z.object({ kind: z.enum(["xlsx", "ods", "csv", "tsv", "html", "print"]) }));
			await open(scope, id);
			await recordActivity(scope.env, { type: "sheets.exported", actorUserId: scope.user.id, metadata: { documentId: id, kind }, request });
			return json({ ok: true });
		}),
	},
	"sheets/[id]/duplicate": {
		POST: route(async (request, { id }, scope) => {
			const { title } = request.body ? await body(request, duplicateRequest) : {};
			return json({ id: await duplicateWorkbook(scope, id, title) }, 201);
		}),
	},
	"sheets/[id]/named-functions": {
		GET: route(async (_request, { id }, scope) => {
			const { wb } = await open(scope, id);
			if (Number(wb.trashed)) throw new SheetsProblem("Sheet not found.", 404);
			const doc = JSON.parse(wb.doc) as Doc;
			return json({ title: wb.title, functions: doc.namedFunctions ?? {} });
		}),
	},
	"sheets/[id]/settings": {
		PATCH: route(async (request, { id }, scope) => {
			await updateSettings(scope, id, await body(request, settings));
			return json({ ok: true });
		}),
	},
	"sheets/[id]/sync": {
		POST: route(async (request, { id }, scope) => {
			const input = await body(request, syncRequest);
			return json(await sync(scope, id, input.after, input.at));
		}),
	},
	"sheets/[id]/history": {
		GET: route(async (_request, { id }, scope) => json(await history(scope, id))),
		POST: route(async (request, { id }, scope) => {
			const input = await body(request, versionRequest);
			await nameVersion(scope, id, input.revision, input.name);
			return json({ ok: true });
		}),
	},
	"sheets/[id]/restore": {
		POST: route(async (request, { id }, scope) => json(await restore(scope, id, (await body(request, restoreRequest)).revision))),
	},
	"sheets/[id]/access": {
		GET: route(async (_request, { id }, scope) => json(await accessList(scope, id))),
		PUT: route(async (request, { id }, scope) => {
			const input = await body(request, shareRequest);
			await share(scope, id, input.email, input.role);
			return json({ ok: true });
		}),
		DELETE: route(async (request, { id }, scope) => {
			await unshare(scope, id, (await body(request, z.object({ userId: z.string().min(1).max(128) }))).userId);
			return json({ ok: true });
		}),
	},
	"sheets/[id]/comments": {
		GET: route(async (_request, { id }, scope) => json(await comments(scope, id))),
		POST: route(async (request, { id }, scope) => json({ id: await addComment(scope, id, await body(request, commentRequest)) }, 201)),
	},
	"sheets/[id]/comments/[comment]": {
		PATCH: route(async (request, params, scope) => {
			await resolveComment(scope, params.id, params.comment, (await body(request, z.object({ resolved: z.boolean() }))).resolved);
			return json({ ok: true });
		}),
		DELETE: route(async (_request, params, scope) => {
			await deleteComment(scope, params.id, params.comment);
			return json({ ok: true });
		}),
	},
	"sheets/[id]/evidence": {
		POST: route(async (request, { id }, scope) => {
			const input = await body(request, evidenceRequest);
			const { state } = await loadForClient(scope, id);
			const source = state.data.get(input.tab)?.get(cellId(input.r, input.c))?.src;
			if (!source) throw new SheetsProblem("This value has no source.", 404);
			const message = await readSource(scope.env, scope.user, source.m);
			const found = excerpt(message, source.l);
			return json({ subject: message.subject, from: message.from, href: message.href, excerpt: found });
		}),
	},
	"sheets/[id]/refresh": {
		/** Re-reads the messages behind cells that came from mail and lists what changed. Nothing is written; the person applies it. */
		POST: route(async (request, { id }, scope) => {
			const input = await body(request, refreshRequest);
			const { state } = await loadForClient(scope, id);
			const found: { tab: string; tabName: string; r: number; c: number; message: string; subject: string; before: string; after: string }[] = [];
			const gone: { tab: string; r: number; c: number }[] = [];
			const cache = new Map<string, Awaited<ReturnType<typeof readSource>> | null>();
			let scanned = 0;
			for (const tab of state.doc.tabs) {
				if (input.tab && tab.id !== input.tab) continue;
				for (const [key, cell] of state.data.get(tab.id) ?? []) {
					if (!cell.src?.f || scanned >= 200) continue;
					scanned += 1;
					const r = Math.floor(key / 200);
					const c = key % 200;
					if (!cache.has(cell.src.m)) cache.set(cell.src.m, await readSource(scope.env, scope.user, cell.src.m).catch(() => null));
					const source = cache.get(cell.src.m);
					if (!source) {
						gone.push({ tab: tab.id, r, c });
						continue;
					}
					const quote = extractQuote(source);
					const value = cell.src.f === "number" ? quote.number : cell.src.f === "currency" ? quote.currency : quote[cell.src.f] === null ? "" : String(quote[cell.src.f]);
					if (value !== "" && value !== (cell.i ?? "")) found.push({ tab: tab.id, tabName: tab.name, r, c, message: source.id, subject: source.subject, before: cell.i ?? "", after: value });
				}
			}
			return json({ changes: found, unavailable: gone.length, scanned });
		}),
	},
	"sheets/[id]/merge": {
		POST: route(async (request, { id }, scope) => {
			const input = await body(request, mergeSend);
			return json(await sendMerge(scope, id, input));
		}),
	},
	"sheets/[id]/proposals": {
		GET: route(async (_request, { id }, scope) => json(await listProposals(scope, id))),
	},
	"sheets/[id]/proposals/[proposal]": {
		GET: route(async (_request, params, scope) => json(await readProposal(scope, params.id, params.proposal))),
		DELETE: route(async (_request, params, scope) => {
			await dismissProposal(scope, params.id, params.proposal);
			return json({ ok: true });
		}),
	},
};

