import { definePlugin } from "@mailflare/plugin-sdk";

export default definePlugin({
	id: "sheets",
	version: "0.2.0",
	mailflare: ">=0.6.2",
	name: "Sheets",
	capabilities: ["realtime"],
	tables: ["sheets_workbooks", "sheets_blocks", "sheets_ops", "sheets_access", "sheets_comments", "sheets_proposals", "sheets_presence"],
	registers: {
		// Off until the administrator switches one on.
		activities: [
			{ type: "sheets.created", label: "Spreadsheet created" },
			{ type: "sheets.viewed", label: "Spreadsheet viewed", description: "Logs every time someone opens a spreadsheet." },
			{ type: "sheets.edited", label: "Spreadsheet edited", description: "Logs each editing session, not every save." },
			{ type: "sheets.exported", label: "Spreadsheet exported" },
			{ type: "sheets.deleted", label: "Spreadsheet deleted" },
		],
		tools: async () => (await import("./server/tools")).sheetsTools,
		"account.events": [{
			id: "sheets-account",
			event: "user.deleted",
			handler: async ({ env, userId }) => (await import("./server/store")).removeAccount(env as CloudflareEnv, userId),
		}],
	},
});
