/**
 * "Is this yours?" take-downs (lib/rights-requests.ts), on throwaway
 * recitations only (sourceUrl on example.test), deleted after.
 *
 * Take down covers every recitation cut from the source, not only the one
 * the request named; and once taken down, saving its details (the edit
 * dialog, which publishes a draft) leaves it down.
 */
import "dotenv/config";
import path from "node:path";
import { SESSION_COOKIE, createSessionToken } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { RightsBody } from "@/lib/rights-form";
import { matchRequest, takeDown, takenDown } from "@/lib/rights-requests";

let fail = 0;
const check = (label: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(56)} ${detail}`);
};

const SOURCE = `https://example.test/rights-${Date.now()}`;

(async () => {
  console.log("=== the form ===");
  const good = { role: "channel", wants: "takedown", account: "youtube.com/@x", email: "a@example.test" };
  check("a link is needed from the public page", !RightsBody.safeParse(good).success);
  check("a pasted link is enough", RightsBody.safeParse({ ...good, link: "youtube.com/watch?v=abc" }).success);
  check("from Credits the recitation is enough", RightsBody.safeParse({ ...good, trackId: "cabc123" }).success);
  check("a bad email is refused", !RightsBody.safeParse({ ...good, link: "https://x.test/a", email: "nope" }).success);
  check("an unknown choice is refused", !RightsBody.safeParse({ ...good, link: "https://x.test/a", wants: "delete" }).success);

  console.log("\n=== take down ===");
  const reciter = await prisma.reciter.findFirstOrThrow({ select: { id: true } });
  const base = { reciterId: reciter.id, title: "Al-Mulk", surahNumber: 67, surahName: "Al-Mulk", audioUrl: "https://example.test/a.mp3", sourceUrl: SOURCE, publishedAt: new Date() };
  const a = await prisma.track.create({ data: { ...base, sourceStartSeconds: 0 } });
  const b = await prisma.track.create({ data: { ...base, sourceStartSeconds: 120 } });
  const other = await prisma.track.create({ data: { ...base, sourceUrl: `${SOURCE}-other`, sourceStartSeconds: 0 } });
  try {
    const req = await prisma.rightsRequest.create({ data: { link: "", trackId: a.id, role: "reciter", wants: "takedown", account: "x", email: "a@example.test" } });
    const matched = await matchRequest(req);
    check("a request matches every recitation from its source", matched.length === 2, `${matched.length}`);
    check("not before it is taken down", !(await takenDown(b)));
    const { count } = await takeDown(req.id);
    const after = await prisma.track.findMany({ where: { id: { in: [a.id, b.id, other.id] } }, select: { id: true, publishedAt: true } });
    const pub = (id: string) => after.find((t) => t.id === id)?.publishedAt !== null;
    check("both pieces leave the library", count === 2 && !pub(a.id) && !pub(b.id), `count ${count}`);
    check("another source is untouched", pub(other.id));
    check("the rows are kept, not deleted", after.length === 3);
    check("marked as taken down", await takenDown(b));
    const done = await prisma.rightsRequest.findUnique({ where: { id: req.id } });
    check("the request is done", done?.doneAt != null && done.takenDown === SOURCE);

    // The edit dialog's save, which publishes a draft, called as the owner.
    const mod = (await import(path.join(process.cwd(), "app/api/tracks/[id]/route.ts"))) as Record<string, (r: Request, c: unknown) => Promise<Response>>;
    const owner = `${SESSION_COOKIE}=${encodeURIComponent(await createSessionToken("admin", "owner"))}`;
    const save = async (id: string) =>
      mod.PATCH(
        new Request(`http://localhost/api/tracks/${id}`, { method: "PATCH", headers: { "content-type": "application/json", cookie: owner }, body: JSON.stringify({ surahNumber: 67 }) }),
        { params: Promise.resolve({ id }) },
      );
    const res = await save(b.id);
    const bAfter = await prisma.track.findUnique({ where: { id: b.id }, select: { publishedAt: true } });
    check("saving its details leaves it down", res.ok && bAfter?.publishedAt === null, `status ${res.status}`);
    // The control: an ordinary draft is published by the same save.
    await prisma.track.update({ where: { id: other.id }, data: { publishedAt: null } });
    await save(other.id);
    const oAfter = await prisma.track.findUnique({ where: { id: other.id }, select: { publishedAt: true } });
    check("control: an ordinary draft is published by that save", oAfter?.publishedAt !== null);
  } finally {
    await prisma.rightsRequest.deleteMany({ where: { OR: [{ trackId: { in: [a.id, b.id, other.id] } }, { takenDown: SOURCE }] } });
    await prisma.track.deleteMany({ where: { id: { in: [a.id, b.id, other.id] } } });
  }
  console.log(fail ? `\n${fail} FAILED` : "\nall passed");
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
})();
