"use client";

import { useEffect } from "react";
import { catchInstallPrompt } from "@/lib/install-prompt";

/** Holds Chrome's install event from the moment the app opens; see lib/install-prompt.ts. */
export default function InstallPromptCatcher() {
  useEffect(() => catchInstallPrompt(), []);
  return null;
}
