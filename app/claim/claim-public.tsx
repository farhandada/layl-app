"use client";

import { useState } from "react";
import ClaimForm, { ClaimSent } from "@/components/claim-form";

export default function ClaimPublic() {
  const [sent, setSent] = useState<string | null>(null);
  return sent ? <ClaimSent email={sent} /> : <ClaimForm onSent={setSent} />;
}
