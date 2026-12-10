import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { confirmFile, myLinks, namesReciter, readTesterReciter, signFile } from "@/lib/link-requests";
import { TESTER_MAX_FILE_BYTES } from "@/lib/link-read";
import { rateLimit } from "@/lib/rate-limit";
import { STAGED_KEY, stagedContentType } from "@/lib/staged-upload";
import { driver, objectSize, putObject } from "@/lib/storage";

export const runtime = "nodejs";

/**
 * A tester sends a file of their own: two calls around one PUT, as the
 * owner's upload does it (app/api/admin/upload/direct). `sign` says where
 * the phone may put the file, the phone puts it there, `done` files the
 * request. Nothing is queued and nothing is run: the file waits under the
 * owner's Requests (lib/link-requests.ts).
 *
 * Personal, so it is in TESTER_WRITES: every call acts for whoever is
 * signed in.
 */
export async function POST(req: Request) {
  const { accountId } = await requestAccount(req);
  if (accountId === "-") return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  // The day's two are counted in the database; this only stops a script.
  const limit = rateLimit(`files:${accountId}`, 12, 600);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (body?.step === "sign") {
    // The reciter is asked before a byte goes up, so a name refused is put
    // right in the sheet rather than after a hundred megabytes.
    if (namesReciter(body)) {
      const chosen = await readTesterReciter(body);
      if (!chosen.ok) return NextResponse.json({ error: chosen.error }, { status: chosen.status });
    }
    const result = await signFile(accountId, body.name, body.size);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ key: result.key, url: result.url, contentType: result.contentType });
  }
  if (body?.step === "done") {
    const result = await confirmFile(accountId, body.key, body.name, body.note, {
      reciterId: body.reciterId,
      reciterName: body.reciterName,
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ links: await myLinks(accountId) });
  }
  return NextResponse.json({ error: "Unknown step" }, { status: 400 });
}

/**
 * Where `sign` sends the file on a developer's machine, which has no bucket
 * to sign for. Refuses everywhere else: in production the bytes go to R2 and
 * never through this VM (1GB of RAM, 10GB of egress a month).
 */
export async function PUT(req: Request) {
  if (driver !== "local" || process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const { accountId } = await requestAccount(req);
  if (accountId === "-") return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const key = new URL(req.url).searchParams.get("key") ?? "";
  if (!STAGED_KEY.test(key) || (await objectSize(key)) !== null) {
    return NextResponse.json({ error: "Invalid upload" }, { status: 400 });
  }
  const bytes = Buffer.from(await req.arrayBuffer());
  if (bytes.length === 0 || bytes.length > TESTER_MAX_FILE_BYTES) {
    return NextResponse.json({ error: "Invalid upload" }, { status: 400 });
  }
  await putObject(key, bytes, stagedContentType(key.slice(key.lastIndexOf("."))));
  return new Response(null, { status: 200 });
}
