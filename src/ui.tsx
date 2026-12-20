"use client";

import { definePluginUi } from "@mailflare/plugin-sdk/ui";
import { MailEntry } from "./ui/mail-entry";

export default definePluginUi({ id: "sheets", slots: { "message.reader.panel": MailEntry } });
