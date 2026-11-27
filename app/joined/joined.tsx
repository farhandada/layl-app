"use client";

import { useEffect } from "react";
import { forgetLastPerson } from "@/lib/forget-pages";

export default function Joined() {
  useEffect(() => {
    // A group invite's names page greeted no one, so first-open's own
    // welcome comes first (app/g/[code]/go); a single invite's page was it.
    const greet = new URLSearchParams(window.location.search).has("greet");
    void forgetLastPerson().then(() => window.location.replace(greet ? "/" : "/?welcomed=1"));
  }, []);
  return <main className="min-h-dvh bg-bg" aria-busy="true" />;
}
