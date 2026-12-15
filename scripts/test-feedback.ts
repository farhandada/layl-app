/**
 * Feedback answered back: where a note stands, the owner opening it, and the
 * tester seeing it (the owner's picks 6 and 7 of mockups/feedback-flow,
 * Dec 15 2026).
 *
 *   pnpm test:feedback
 *
 * The pure rules first, then the routes against the local database with two
 * throwaway testers, deleted after: a status shows only to the note's own
 * tester, opening marks read only on the tap's request, "seen" clears only
 * that tester's dot, and a note done once is told once.
 */
import "dotenv/config";
import { doneText, feedbackStateWord, hasNewsFor } from "@/lib/feedback";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { hasFeedbackNews, myFeedback } from "@/lib/my-feedback";
import { prisma } from "@/lib/prisma";
import { countUnreadFeedback, createTester, listFeedback } from "@/lib/testers";
import * as ownerRoute from "@/app/api/admin/feedback/[id]/route";
import * as seenRoute from "@/app/api/feedback/seen/route";
import * as sendRoute from "@/app/api/feedback/route";

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(60)} ${detail}`);
}

function req(url: string, method: string, token: string, body?: unknown) {
  return new Request(`http://localhost:3000${url}`, {
    method,
    headers: { cookie: `${SESSION_COOKIE}=${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function main() {
  console.log("=== rules ===");
  check("unopened, no status: Sent", feedbackStateWord({ kind: "feature", status: null, read: false }) === "Sent");
  check("opened, no status: Seen", feedbackStateWord({ kind: "feature", status: null, read: true }) === "Seen");
  check("looking", feedbackStateWord({ kind: "problem", status: "looking", read: true }) === "Looking into it");
  check("an idea done: Done", feedbackStateWord({ kind: "feature", status: "done", read: true }) === "Done");
  check("a reciter done: Added", feedbackStateWord({ kind: "reciter", status: "done", read: true }) === "Added");
  check("never changed: no news", !hasNewsFor({ changedAt: null, seenAt: null }));
  check("changed, never seen: news", hasNewsFor({ changedAt: "2026-12-15T10:00:00.000Z", seenAt: null }));
  check("seen after the change: none", !hasNewsFor({ changedAt: "2026-12-15T10:00:00.000Z", seenAt: "2026-12-15T11:00:00.000Z" }));
  check("changed again after seen: news", hasNewsFor({ changedAt: "2026-12-15T12:00:00.000Z", seenAt: "2026-12-15T11:00:00.000Z" }));
  const long = doneText("feature", `${"a".repeat(120)}\nsecond line`);
  check("done text keeps the first line, cut", long.body.length === 80 && long.body.endsWith("…"), long.body.length.toString());
  check("a reciter done names them", doneText("reciter", "Yasser Al-Dosari\nhttps://x").title === "Yasser Al-Dosari is in Layl");

  console.log("\n=== routes ===");
  const a = await createTester("test-feedback A");
  const b = await createTester("test-feedback B");
  const owner = await createSessionToken("admin");
  const ta = await createSessionToken("listener", a.id);
  const tb = await createSessionToken("listener", b.id);
  try {
    const sent = await sendRoute.POST(req("/api/feedback", "POST", ta, { kind: "feature", message: "test-feedback: loop an ayah" }));
    check("a tester sends a note", sent.status === 200, String(sent.status));
    const note = await prisma.feedback.findFirstOrThrow({ where: { accountId: a.id } });
    check("a new note is unread for the owner", note.readAt === null);
    const unreadBefore = await countUnreadFeedback();

    const fromTester = await ownerRoute.PATCH(req(`/api/admin/feedback/${note.id}`, "PATCH", ta, { status: "done" }), ctx(note.id));
    check("a tester can't set a status", fromTester.status === 403 || fromTester.status === 401, String(fromTester.status));

    // Opening it (the tap) marks it read and changes nothing the tester sees.
    await ownerRoute.PATCH(req(`/api/admin/feedback/${note.id}`, "PATCH", owner, { read: true }), ctx(note.id));
    const opened = await prisma.feedback.findUniqueOrThrow({ where: { id: note.id } });
    check("the tap marks it read", opened.readAt !== null);
    check("reading isn't news for the tester", opened.changedAt === null);
    check("the Settings count drops by one", (await countUnreadFeedback()) === unreadBefore - 1);
    check("A sees Seen", (await myFeedback(a.id))[0]?.read === true);

    await ownerRoute.PATCH(
      req(`/api/admin/feedback/${note.id}`, "PATCH", owner, { status: "looking", reply: "On my list" }),
      ctx(note.id),
    );
    const mine = await myFeedback(a.id);
    check("A sees Looking into it and the reply", mine[0]?.status === "looking" && mine[0]?.reply === "On my list");
    check("A has news", await hasFeedbackNews(a.id));
    check("B sees none of A's notes", (await myFeedback(b.id)).length === 0);
    check("B has no news", !(await hasFeedbackNews(b.id)));

    const seenByB = await seenRoute.POST(req("/api/feedback/seen", "POST", tb));
    check("B's seen doesn't clear A's dot", seenByB.status === 200 && (await hasFeedbackNews(a.id)));
    await seenRoute.POST(req("/api/feedback/seen", "POST", ta));
    check("A's seen clears A's dot", !(await hasFeedbackNews(a.id)));

    const changedAt = (await prisma.feedback.findUniqueOrThrow({ where: { id: note.id } })).changedAt;
    await ownerRoute.PATCH(req(`/api/admin/feedback/${note.id}`, "PATCH", owner, { status: "looking", reply: "On my list" }), ctx(note.id));
    const same = await prisma.feedback.findUniqueOrThrow({ where: { id: note.id } });
    check("saving the same again is no news", same.changedAt?.getTime() === changedAt?.getTime() && !(await hasFeedbackNews(a.id)));

    await ownerRoute.PATCH(req(`/api/admin/feedback/${note.id}`, "PATCH", owner, { status: "done" }), ctx(note.id));
    check("done is news again", await hasFeedbackNews(a.id));
    check("the owner's list says done", (await listFeedback()).find((n) => n.id === note.id)?.status === "done");

    const bad = await ownerRoute.PATCH(req(`/api/admin/feedback/${note.id}`, "PATCH", owner, { status: "maybe" }), ctx(note.id));
    check("an unknown status is refused", bad.status === 400, String(bad.status));
    const cleared = await ownerRoute.PATCH(req(`/api/admin/feedback/${note.id}`, "PATCH", owner, { status: null, reply: "" }), ctx(note.id));
    const back = await prisma.feedback.findUniqueOrThrow({ where: { id: note.id } });
    check("cleared back to Seen, no reply", cleared.status === 200 && back.status === null && back.reply === null && back.readAt !== null);
    const missing = await ownerRoute.PATCH(req("/api/admin/feedback/nope", "PATCH", owner, { read: true }), ctx("nope"));
    check("a missing note is 404", missing.status === 404, String(missing.status));
  } finally {
    await prisma.feedback.deleteMany({ where: { accountId: { in: [a.id, b.id] } } });
    await prisma.account.deleteMany({ where: { id: { in: [a.id, b.id] } } });
  }

  console.log(failed ? `\n${failed} FAILED` : "\nall feedback checks passed");
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
