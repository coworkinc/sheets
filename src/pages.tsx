"use client";

import { SheetsHome } from "./ui/home";
import { WorkbookPage } from "./ui/workbook-page";

export default {
	sheets: SheetsHome,
	"sheets/[id]": WorkbookPage,
};
