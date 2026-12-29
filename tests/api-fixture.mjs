import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { loadApp } from "../../../tests/helpers/real-db.mjs";

const REQUEST_CONTEXT = "sheets-test:request-context";
const ORIGIN = "https://mailflare.example.test";
const ACCOUNTS = ["owner", "editor", "commenter", "viewer", "outsider"];
const migrations = fileURLToPath(new URL("../migrations/sqlite/", import.meta.url));

const { app, newDatabase } = await loadApp("sheets-api", `
	export { default as routes } from "./extensions/plugin-sheets/src/routes.ts";
	export { withRequest } from "${REQUEST_CONTEXT}";
`, {
	// Supply the host session and bindings, leaving the routes, origin check and SQL real.
	mocks: {
		[REQUEST_CONTEXT]: `
			import { AsyncLocalStorage } from "node:async_hooks";
			const context = new AsyncLocalStorage();
			export const withRequest = (scope, run) => context.run(scope, run);
			export const getEnv = () => context.getStore().env;
			export const getCurrentUser = async () => context.getStore().user;
		`,
		"@mailflare/plugin-sdk/host/db": 'export { getDb } from "./src/db/index.ts";',
		"@mailflare/plugin-sdk/host/lib/activity/record": "export const recordActivity = async () => {}; export const recordActivities = async () => {}; export const isActivityOn = async () => {}; export const recordAccessDenied = async () => {}; export const markForwardDraft = async () => {}; export const recordForwardSent = async () => {}; export const recordEditSession = async () => {};",
		"@mailflare/plugin-sdk/host/db/schema": 'export { users } from "./src/db/schema/index.ts";',
		"@mailflare/plugin-sdk/host/lib/apps/gate": "export const appGate = (_id, handler) => handler;",
		"@mailflare/plugin-sdk/host/lib/auth/cookies": `export { getCurrentUser } from "${REQUEST_CONTEXT}";`,
		"@mailflare/plugin-sdk/host/lib/auth/origin": 'export { hasValidSessionMutationOrigin } from "./src/lib/auth/origin.ts";',
		"@mailflare/plugin-sdk/host/lib/cloudflare": `export { getEnv } from "${REQUEST_CONTEXT}";`,
		"@mailflare/plugin-sdk/host/lib/email/inbound": "export const getMessageWithBodyForUser = async () => null;",
		"@mailflare/plugin-sdk/host/lib/email/reply-content-utils": "export const htmlToReadableText = () => '';",
		"@mailflare/plugin-sdk/host/lib/email/send": "export const sendEmail = async () => { throw new Error('Unexpected send in Sheets API test'); };",
		"@mailflare/plugin-sdk/host/lib/plugins/host": "export const isPluginEnabled = async () => false; export const getPluginRealtime = () => null;",
		"@/lib/platform/registry": 'import { drizzle } from "drizzle-orm/d1"; export const d1Connector = () => ({ createDrizzle: (db, schema) => drizzle(db, { schema }) });',
	},
});

export async function sheetsApiFixture(t) {
	const { env, sqlite } = await newDatabase(t);
	await app.applyMigrations(env.DB, migrations);
	const insert = sqlite.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, 'unused', 1)");
	const users = new Map();
	for (const id of ACCOUNTS) {
		const user = { id, email: `${id}@example.test`, name: id, role: "user" };
		insert.run(user.id, user.email, user.name);
		users.set(id, user);
	}

	return async (actor, method, resource, { params = {}, data, status = 200, origin = ORIGIN } = {}) => {
		const path = resource.replace(/\[(\w+)\]/g, (_, name) => params[name]);
		const request = new Request(`${ORIGIN}/api/${path}`, {
			method,
			headers: { "Content-Type": "application/json", Origin: origin },
			body: data === undefined ? undefined : JSON.stringify(data),
		});
		const handler = app.routes[resource][method];
		const response = await app.withRequest({ env, user: users.get(actor) }, () => handler(request, { params: Promise.resolve(params) }));
		const body = await response.json();
		assert.equal(response.status, status, `${method} /api/${path} as ${actor ?? "guest"}: ${JSON.stringify(body)}`);
		return body;
	};
}

export async function createSheet(call) {
	const { id } = await call("owner", "POST", "sheets", { data: { title: "API test sheet" }, status: 201 });
	const params = { id };
	const { snapshot, revision } = await call("owner", "GET", "sheets/[id]", { params });
	assert.equal(revision, 0);
	return { params, tab: snapshot.doc.tabs[0].id };
}

export async function grantSheetRole(call, params, role) {
	await call("owner", "PUT", "sheets/[id]/access", { params, data: { email: `${role}@example.test`, role } });
}

export function setCell(tab, r, c, i, prev = null) {
	return { k: "set", tab, r, c, p: { i }, prev };
}

export function cellInput(snapshot, tab, row, column) {
	return snapshot.tabs[tab].find(([r, c]) => r === row && c === column)?.[2].i;
}
