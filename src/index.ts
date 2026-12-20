import { definePlugin } from "@mailflare/plugin-sdk";

export default definePlugin({
	id: "sheets",
	version: "0.1.0",
	mailflare: ">=0.6.2",
	name: "Sheets",
	capabilities: ["realtime"],
	tables: ["sheets_workbooks", "sheets_blocks", "sheets_ops", "sheets_access", "sheets_comments", "sheets_proposals", "sheets_presence"],
	registers: {
		tools: async () => (await import("./server/tools")).sheetsTools,
		"account.events": [{
			id: "sheets-account",
			event: "user.deleted",
			handler: async ({ env, userId }) => (await import("./server/store")).removeAccount(env as CloudflareEnv, userId),
		}],
	},
});
