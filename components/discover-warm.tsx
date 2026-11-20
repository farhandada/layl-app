"use client";

import { useEffect } from "react";
import { warm } from "@/lib/clip-audio";

/** How long after the app opens: after the first screen has had the network. */
const AFTER_MS = 1500;

/**
 * Gets Discover's first passage ready a moment after the app opens, so the
 * tab's tap can play it at once (lib/clip-audio.ts says why). One passage:
 * a few hundred KB, and nothing at all on a connection set to save data.
 */
export default function DiscoverWarm() {
  useEffect(() => {
    const timer = window.setTimeout(warm, AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return null;
}
