"use client";

import { useEffect } from "react";
import { useSayWhyNot } from "@/components/say-why-not";
import { watchForNewBuild } from "@/lib/build-check";
import { holdReloadWhilePlaying } from "@/lib/hold-reload";

/**
 * Keeps the app from reloading under a playing recitation (lib/hold-reload.ts),
 * and loads a new build where no one sees it (lib/build-check.ts).
 */
export default function HoldReload() {
  const sayWhyNot = useSayWhyNot();
  useEffect(() => holdReloadWhilePlaying(() => void sayWhyNot()), [sayWhyNot]);
  useEffect(() => watchForNewBuild(), []);
  return null;
}
