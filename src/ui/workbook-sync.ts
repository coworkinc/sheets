import { subscribePluginRealtime } from "@mailflare/plugin-sdk/ui";
import type { WorkbookSyncOptions } from "./workbook-sync-types";

const FALLBACK_INTERVAL = 2_500;
// Presence expires after 20 seconds. Refresh it even while the workbook is idle.
const LIVE_INTERVAL = 10_000;

export function startWorkbookSync({ workbookId, getRevision, isSaving, sync }: WorkbookSyncOptions) {
	const controller = new AbortController();
	let timer: number | undefined;
	let connected = false;
	let syncing = false;
	let pending = false;
	let notifiedRevision = 0;

	function schedule(delay: number) {
		window.clearTimeout(timer);
		if (!controller.signal.aborted && document.visibilityState === "visible") {
			timer = window.setTimeout(() => { void run(); }, delay);
		}
	}

	function resume() {
		if (syncing || isSaving()) return;
		if (pending || notifiedRevision > getRevision()) schedule(0);
	}

	function requestSync() {
		pending = true;
		resume();
	}

	async function run() {
		if (controller.signal.aborted || document.visibilityState !== "visible") return;
		if (isSaving()) {
			pending = true;
			return;
		}
		syncing = true;
		pending = false;
		notifiedRevision = 0;
		const outcome = await sync(controller.signal);
		syncing = false;
		if (outcome === "stop") {
			stop();
			return;
		}
		if (outcome === "defer") pending = true;
		schedule(connected ? LIVE_INTERVAL : FALLBACK_INTERVAL);
		resume();
	}

	function onVisibilityChange() {
		if (document.visibilityState === "visible") requestSync();
		else window.clearTimeout(timer);
	}

	schedule(1_500);
	const unsubscribe = subscribePluginRealtime("sheets", {
		onEvent(event) {
			if (event.type !== "workbook-revision" || !event.data || typeof event.data !== "object") return;
			const { workbookId: changedWorkbook, revision } = event.data as { workbookId?: unknown; revision?: unknown };
			if (changedWorkbook !== workbookId || typeof revision !== "number" || revision <= getRevision()) return;
			notifiedRevision = Math.max(notifiedRevision, revision);
			resume();
		},
		onConnectionChange(value) {
			if (connected === value) return;
			connected = value;
			if (connected) requestSync();
			else if (!syncing && !pending) schedule(FALLBACK_INTERVAL);
		},
	});
	document.addEventListener("visibilitychange", onVisibilityChange);

	function stop() {
		controller.abort();
		window.clearTimeout(timer);
		unsubscribe();
		document.removeEventListener("visibilitychange", onVisibilityChange);
	}

	return { resume, stop };
}
