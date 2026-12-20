import type { NamedFunction } from "./workbook-features-types";

export type FunctionImportEntry = { name: string; definition: NamedFunction; previous: NamedFunction | null };
export type FunctionImportSource = { title: string; functions: Record<string, NamedFunction> };
