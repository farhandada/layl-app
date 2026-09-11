"use client";

import { useEffect } from "react";
import { attachPressFeedback } from "@/lib/press";

/** Mounts the press handler for the whole document; see lib/press.ts. */
export default function PressFeedback() {
  useEffect(() => attachPressFeedback(document), []);

  return null;
}
