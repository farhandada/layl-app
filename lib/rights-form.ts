/**
 * The "Is this yours?" form's choices and rules, client-safe: the form
 * (components/claim-form.tsx) and the route (app/api/claim) read the same.
 * The database side is lib/rights-requests.ts.
 */
import { z } from "zod";

export const ROLES = ["reciter", "channel"] as const;
export const WANTS = ["credit", "takedown"] as const;

export const ROLE_LABEL: Record<(typeof ROLES)[number], string> = {
  reciter: "The reciter",
  channel: "The channel or masjid",
};
export const WANTS_LABEL: Record<(typeof WANTS)[number], string> = {
  credit: "Change the credit",
  takedown: "Take it down",
};

export const MAX_FIELD = 300;

export const RightsBody = z
  .object({
    /** As typed on the public page; empty when sent from Credits. */
    link: z.string().trim().max(MAX_FIELD).default(""),
    trackId: z.string().trim().max(40).regex(/^[a-z0-9]+$/i).optional(),
    role: z.enum(ROLES),
    wants: z.enum(WANTS),
    account: z.string().trim().min(2).max(MAX_FIELD),
    email: z.email().trim().max(200),
  })
  .refine((b) => b.trackId || /^https?:\/\/\S+$|^[\w.-]+\.[a-z]{2,}\/\S*$/i.test(b.link), {
    message: "Paste the link to the recitation",
    path: ["link"],
  });
export type RightsBody = z.infer<typeof RightsBody>;
