"use client";

import { useEffect } from "react";
import { forgetLastPerson } from "@/lib/forget-pages";

export default function Joined() {
  useEffect(() => {
    void forgetLastPerson().then(() => window.location.replace("/?welcomed=1"));
  }, []);
  return <main className="min-h-dvh bg-bg" aria-busy="true" />;
}
