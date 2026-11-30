/**
 * Whether a request was sent by another site's page.
 *
 * The session cookie is SameSite=Lax, which keeps a cross-site POST from
 * *carrying* it, but not from *setting* one: a form on any page could post a
 * tester's code to /api/auth/login and sign the owner's phone in as that
 * tester, or post to /api/auth/logout and sign anyone out (Nov 29 2026
 * audit). Every route that sets or clears the session asks this first.
 *
 * Sec-Fetch-Site is sent by every browser Layl runs in (Safari since 16.4);
 * Origin covers anything older. A request with neither — curl, a test
 * script — is not a browser page and is let through, which is no loss:
 * nothing it could do here is done on someone else's behalf. duckdns.org is
 * on the Public Suffix List, so another *.duckdns.org name is cross-site too.
 */
export function crossSite(req: Request): boolean {
  if (req.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    // "null" — a sandboxed frame or a page that hid where it came from.
    return true;
  }
}
