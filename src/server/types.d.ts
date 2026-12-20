import type { SessionUser } from "@mailflare/plugin-sdk/host/lib/auth/types";

export type Database = CloudflareEnv["DB"];
export type Scope = { env: CloudflareEnv; db: Database; user: SessionUser };
export type Role = "owner" | "editor" | "commenter" | "viewer";
export type RouteContext = { params: Promise<Record<string, string>> };
export type Handler = (request: Request, context: RouteContext) => Promise<Response>;
export type WorkbookRow = {
	id: string;
	owner_id: string;
	title: string;
	starred: number;
	trashed: number;
	revision: number;
	doc: string;
	created_at: number;
	updated_at: number;
};

export type WorkbookSummary = {
	id: string;
	title: string;
	role: Role;
	ownerName: string | null;
	starred: boolean;
	trashed: boolean;
	createdAt: number;
	updatedAt: number;
	revision: number;
	shared: boolean;
};

export type WorkbookSummaryRow = Pick<WorkbookRow, "id" | "title" | "owner_id" | "starred" | "trashed" | "created_at" | "updated_at" | "revision"> & {
	owner_name: string | null;
	access_role: Role | null;
	shares: number;
};
