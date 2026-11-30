export {};
/**
 * The owner's cookie is bound to ADMIN_PASSWORD (lib/auth.ts, Nov 29 2026):
 * changing the password must sign the owner out everywhere, cookies from
 * before the change must still work (and be marked for reissue), and testers
 * must not notice. Run: pnpm test:session
 */
process.env.SESSION_SECRET = "test-secret-not-a-real-one";
process.env.ADMIN_PASSWORD = "first-password";

async function main() {
  const { createSessionToken, sessionFrom } = await import("../lib/auth");
  const { createHmac } = await import("node:crypto");
  let failures = 0;
  const check = (name: string, ok: boolean) => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  };

  const owner = await createSessionToken("admin");
  const tester = await createSessionToken("listener", "abc123");
  check("a new owner cookie is the password-bound kind", /^\d+\.o\.[0-9a-f]{64}$/.test(owner));
  check("it signs in as the owner", (await sessionFrom(owner))?.role === "admin");
  check("and is not marked stale", (await sessionFrom(owner))?.stale === undefined);

  // The cookie a phone signed in before the change holds: expiry.hmac(expiry).
  const expiry = String(Date.now() + 86_400_000);
  const legacy = `${expiry}.${createHmac("sha256", process.env.SESSION_SECRET!).update(expiry).digest("hex")}`;
  const old = await sessionFrom(legacy);
  check("an owner cookie from before the change still signs in", old?.role === "admin");
  check("and is marked to be reissued", old?.stale === true);
  const flipped = legacy.slice(0, -1) + (legacy.endsWith("0") ? "1" : "0");
  check("a tampered old cookie does not", (await sessionFrom(flipped)) === null);

  process.env.ADMIN_PASSWORD = "second-password";
  check("changing the password signs the owner out", (await sessionFrom(owner)) === null);
  check("testers stay signed in", (await sessionFrom(tester))?.accountId === "abc123");
  check("a cookie made after the change works", (await sessionFrom(await createSessionToken("admin")))?.role === "admin");

  const realNow = Date.now;
  Date.now = () => Date.UTC(2027, 0, 1);
  const lateExpiry = String(Date.UTC(2027, 0, 20));
  const lateLegacy = `${lateExpiry}.${createHmac("sha256", process.env.SESSION_SECRET!).update(lateExpiry).digest("hex")}`;
  check("old owner cookies stop working after Dec 31", (await sessionFrom(lateLegacy)) === null);
  Date.now = realNow;

  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}
main();
