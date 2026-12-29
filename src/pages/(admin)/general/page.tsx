"use client";

import { ActivitySwitches } from "@mailflare/plugin-sdk/host/components/activity/activity-switches";
import { PageHeader } from "@mailflare/plugin-sdk/host/design-system";

export default function SheetsSettingsPage() {
	return <div className="space-y-8">
		<PageHeader title="Sheets" />
		<ActivitySwitches app="sheets" />
	</div>;
}
