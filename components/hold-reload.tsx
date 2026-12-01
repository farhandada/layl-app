"use client";

import { useEffect } from "react";
import { useToast } from "@/components/toast-provider";
import { holdReloadWhilePlaying } from "@/lib/hold-reload";

/** Keeps the app from reloading under a playing recitation (lib/hold-reload.ts). */
export default function HoldReload() {
  const toast = useToast();
  useEffect(() => holdReloadWhilePlaying(() => toast("Couldn't open. Try again.", { failed: true })), [toast]);
  return null;
}
