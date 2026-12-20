import { getPluginRealtime } from "@mailflare/plugin-sdk/host/lib/plugins/host";
import type { Scope } from "./types";

export async function notifyWorkbookRevision(scope: Scope, workbookId: string, revision: number): Promise<void> {
	try {
		const realtime = getPluginRealtime(scope.env, "sheets");
		if (!realtime) return;
		const { results: recipients } = await scope.db.prepare(
			`SELECT owner_id AS user_id FROM sheets_workbooks WHERE id = ?
			UNION
			SELECT a.user_id FROM sheets_access a JOIN sheets_workbooks w ON w.id = a.workbook_id
			WHERE a.workbook_id = ? AND w.trashed = 0 AND a.access_role IN ('viewer', 'commenter', 'editor', 'owner')`,
		).bind(workbookId, workbookId).all<{ user_id: string }>();
		const event = { type: "workbook-revision", data: { workbookId, revision } };
		const deliveries = await Promise.allSettled(recipients.map(({ user_id }) => realtime.notify(user_id, event)));
		for (const delivery of deliveries) {
			if (delivery.status === "rejected") console.error("Sheets realtime delivery failed", delivery.reason);
		}
	} catch (error) {
		console.error("Sheets realtime notification failed", error);
	}
}
