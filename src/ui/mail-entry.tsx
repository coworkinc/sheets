"use client";

import { Button } from "@mailflare/plugin-sdk/ui";
import { FileSpreadsheet } from "@mailflare/plugin-sdk/host/components/icons";
import { useT } from "./api";

/** Under an open inbound message: a way to pull a quote into a workbook. A person reviews everything before it is saved. */
export function MailEntry({ messageId, direction }: { messageId: string; direction: "inbound" | "outbound" }) {
	const t = useT();
	if (direction !== "inbound") return null;
	return (
		<div className="px-4 pb-2">
			<Button size="sm" variant="outline" onClick={() => { window.location.href = "/sheets?mail=" + encodeURIComponent(messageId); }}>
				<FileSpreadsheet className="size-4" />
				{t("Add to Sheets")}
			</Button>
		</div>
	);
}
