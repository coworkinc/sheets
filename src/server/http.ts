import type { z } from "zod";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { hasValidSessionMutationOrigin } from "@mailflare/plugin-sdk/host/lib/auth/origin";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { SheetsProblem } from "../model/ops";
import type { Handler, RouteContext, Scope } from "./types";

export function json(data: unknown, status = 200) {
	return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

/** Reads a JSON body of at most 2 MB and checks it against the schema. */
export async function body<Schema extends z.ZodType>(request: Request, schema: Schema): Promise<z.output<Schema>> {
	const text = await request.text();
	if (text.length > 2_000_000) throw new SheetsProblem("The request is too large.", 413);
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		throw new SheetsProblem("Send valid JSON.");
	}
	const parsed = schema.safeParse(data);
	if (!parsed.success) throw new SheetsProblem("The request has invalid fields.");
	return parsed.data;
}

export function route(run: (request: Request, params: Record<string, string>, scope: Scope) => Promise<Response>): Handler {
	return appGate("sheets", async (request: Request, context: RouteContext) => {
		try {
			const env = getEnv();
			const user = await getCurrentUser(env, request);
			if (!user) return json({ error: "Sign in to use Sheets." }, 401);
			if (request.method !== "GET" && !hasValidSessionMutationOrigin(request)) return json({ error: "Invalid request origin." }, 403);
			return await run(request, await context.params, { env, db: env.DB, user });
		} catch (error) {
			if (error instanceof SheetsProblem) return json({ error: error.message }, error.status);
			console.error("Sheets request failed", error instanceof Error ? error.message : "unknown");
			return json({ error: "Sheets could not complete this request." }, 500);
		}
	});
}
