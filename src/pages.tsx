"use client";

import SheetsSettingsPage from "./pages/(admin)/general/page";
import { SheetsHome } from "./ui/home";
import { WorkbookPage } from "./ui/workbook-page";

export default {
	"admin/general": SheetsSettingsPage,
	sheets: SheetsHome,
	"sheets/[id]": WorkbookPage,
};
