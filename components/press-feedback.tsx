"use client";

import { useEffect } from "react";
import { attachPictureFallback } from "@/lib/picture-fallback";
import { attachPressFeedback } from "@/lib/press";

/**
 * Mounts the document's two delegated listeners: the press look
 * (lib/press.ts) and a failed picture's initials (lib/picture-fallback.ts).
 */
export default function PressFeedback() {
  useEffect(() => attachPressFeedback(document), []);
  useEffect(() => attachPictureFallback(document), []);

  return null;
}
