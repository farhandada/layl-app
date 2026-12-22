/**
 * Does every owner-only route refuse on its own, with proxy.ts out of the way?
 *
 *   pnpm test:owner-only
 *
 * Calls each handler directly — the gate never runs — once with no cookie,
 * once with a tester's signed cookie and once with the owner's. The first two
 * must answer 401 and 403 before doing anything; the owner must get past the
 * check (any answer but those two; a route may still refuse an empty body).
 * The list is every handler `lib/owner-only.ts` guards; a route left off it
 * fails `routes still unguarded` below, which reads app/api itself.
 */
import fs from "node:fs";
import path from "node:path";
import { SESSION_COOKIE, createSessionToken } from "@/lib/auth";

const GUARDED: Record<string, string[]> = {
  "admin/detect": ["POST"],
  "admin/import-jobs": ["POST", "GET", "PATCH", "DELETE"],
  "admin/timing-feedback": ["GET", "POST"],
  "admin/testers": ["GET", "POST"],
  "admin/proxy-check": ["GET"],
  "admin/import": ["POST"],
  "admin/duplicates": ["GET"],
  "admin/probe": ["POST"],
  "admin/upload": ["POST"],
  "admin/upload/direct": ["POST"],
  "admin/testers/[id]": ["PATCH", "DELETE"],
  "admin/feedback/[id]": ["PATCH"],
  "admin/testers/unlock": ["POST"],
  "admin/rights-requests": ["POST"],
  "reciters/[id]/photo": ["POST", "DELETE"],
  "reciters/[id]": ["PATCH", "DELETE"],
  "reciters": ["POST"],
  "tracks/[id]/edit": ["POST", "DELETE"],
  "tracks/[id]": ["PATCH", "DELETE"],
  "tracks/[id]/split": ["POST"],
  "tracks/[id]/sections": ["GET"],
  "tracks/[id]/silences": ["GET"],
  "tracks/[id]/peaks": ["GET"],
};

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) console.log(`FAIL  ${name}${detail ? `  — ${detail}` : ""}`);
  if (!ok) failures++;
}

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

(async () => {
  const tester = `${SESSION_COOKIE}=${encodeURIComponent(await createSessionToken("listener", "cprobetester0000000000000"))}`;
  const owner = `${SESSION_COOKIE}=${encodeURIComponent(await createSessionToken("admin", "owner"))}`;
  const ctx = { params: Promise.resolve({ id: "no-such-id-probe" }) };
  let calls = 0;

  for (const [route, methods] of Object.entries(GUARDED)) {
    const mod = (await import(path.join(process.cwd(), "app/api", route, "route.ts"))) as Record<string, Handler>;
    for (const method of methods) {
      const make = (cookie?: string) =>
        new Request(`http://localhost/api/${route.replace("[id]", "no-such-id-probe")}?id=no-such-id-probe`, {
          method,
          headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
          body: method === "GET" ? undefined : "{}",
        });
      const anon = await mod[method](make(), ctx);
      check(`${method} /api/${route} signed out`, anon.status === 401, `got ${anon.status}`);
      const asTester = await mod[method](make(tester), ctx);
      check(`${method} /api/${route} as a tester`, asTester.status === 403, `got ${asTester.status}`);
      // The owner's call must get past the check. Only harmless ids and empty
      // bodies are sent, so a route refusing them (400/404) is the expected
      // answer; what must not come back is the check's own 401 or 403.
      if (method === "GET" || method === "PATCH" || method === "POST") {
        const asOwner = await mod[method](make(owner), ctx).catch(() => new Response(null, { status: 500 }));
        const body = await asOwner.clone().text().catch(() => "");
        check(`${method} /api/${route} as the owner`, !(asOwner.status === 403 && body.includes("Only the owner")) && asOwner.status !== 401, `got ${asOwner.status}`);
      }
      calls++;
    }
  }

  // Every route file that writes, or reads owner-only data, must be on the list
  // or be one of the routes a tester may use (or, like worker/queue, anyone:
  // a time from memory, no data; worker/published, which takes only the
  // worker key, lib/worker-key.ts, and says nothing; claim, the public
  // "Is this yours?" form, one insert after its own limits, app/api/claim).
  const testerRoutes = /^(account|auth|circles|clips|dev|favorites|feedback|files|follows|friends|juz|link-requests|playlists|plays|push|search|streak|suggestions|usage|artwork|build|worker\/(queue|published)|claim|tracks\/by-audio|tracks\/refresh|tracks\/\[id\]\/(ayat|map|credits))/;
  const unguarded: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === "route.ts") {
        const route = path.relative("app/api", path.dirname(p));
        if (testerRoutes.test(route) || route === "reciters" || route === "reciters/[id]") continue;
        if (!fs.readFileSync(p, "utf8").includes("ownerOnly(req)")) unguarded.push(route);
      }
    }
  };
  walk("app/api");
  check("routes still unguarded", unguarded.length === 0, unguarded.join(", "));

  console.log(failures ? `\n${failures} FAILED (${calls} handlers)` : `\nall ${calls} handlers refuse signed-out and tester calls on their own`);
  process.exit(failures ? 1 : 0);
})();
