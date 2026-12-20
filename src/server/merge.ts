import { sendEmail } from "@mailflare/plugin-sdk/host/lib/email/send";
import { isPluginEnabled } from "@mailflare/plugin-sdk/host/lib/plugins/host";
import { SheetsProblem } from "../model/ops";
import { open } from "./store";
import type { Scope } from "./types";

export const MAX_MERGE_RECIPIENTS = 100;
const ADDRESS = /^[^\s@<>,;"()\\]+@[^\s@<>,;"()\\]+\.[^\s@<>,;"()\\]+$/;

export type MergeMessage = { to: string; subject: string; body: string };

/** Sends one personal message per row. The person has already seen every message; the server checks each again before sending. */
export async function sendMerge(scope: Scope, workbookId: string, input: { mailboxId: string; from: string; messages: MergeMessage[] }) {
	await open(scope, workbookId);
	if (!(await isPluginEnabled(scope.env, "app-email"))) throw new SheetsProblem("Mail is not available.", 404);
	if (!input.messages.length) throw new SheetsProblem("There is nothing to send.");
	if (input.messages.length > MAX_MERGE_RECIPIENTS) throw new SheetsProblem("A mail merge can send at most " + MAX_MERGE_RECIPIENTS + " messages at once.", 413);
	const seen = new Set<string>();
	for (const message of input.messages) {
		const to = message.to.trim().toLowerCase();
		if (!ADDRESS.test(to) || to.length > 320) throw new SheetsProblem("\"" + message.to.slice(0, 60) + "\" is not an email address.");
		if (seen.has(to)) throw new SheetsProblem("The address " + to + " appears more than once.");
		seen.add(to);
		if (/[\r\n]/.test(message.subject) || !message.subject.trim()) throw new SheetsProblem("Every message needs a one-line subject.");
		if (!message.body.trim()) throw new SheetsProblem("Every message needs some text.");
	}
	const sent: string[] = [];
	const failed: { to: string; error: string }[] = [];
	for (const message of input.messages) {
		try {
			await sendEmail(scope.env, {
				userId: scope.user.id,
				mailboxId: input.mailboxId,
				from: input.from,
				to: message.to.trim(),
				subject: message.subject.trim().slice(0, 500),
				text: message.body.slice(0, 100_000),
			});
			sent.push(message.to);
		} catch (error) {
			failed.push({ to: message.to, error: error instanceof Error ? error.message.slice(0, 200) : "Could not send." });
		}
	}
	return { sent: sent.length, failed };
}
