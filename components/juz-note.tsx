"use client";

import { useEffect } from "react";
import { useToast } from "@/components/toast-provider";
import { JUZ_DONE_EVENT } from "@/lib/juz-heard";

/** Says a juz you took is finished, as its last ayah is heard (lib/juz-heard.ts). */
export default function JuzNote() {
  const toast = useToast();
  useEffect(() => {
    const onDone = (e: Event) => {
      for (const juz of (e as CustomEvent<number[]>).detail) toast(`Juz ${juz} done`);
    };
    window.addEventListener(JUZ_DONE_EVENT, onDone);
    return () => window.removeEventListener(JUZ_DONE_EVENT, onDone);
  }, [toast]);
  return null;
}
