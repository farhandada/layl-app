/**
 * Shows, or sets, the R2 bucket's CORS rule that lets the phone upload
 * straight to the bucket (app/api/admin/upload/direct).
 *
 * A presigned PUT from the browser is a cross-origin request to
 * `<account>.r2.cloudflarestorage.com`, and without a rule naming the app's
 * origin the browser refuses it before a byte is sent. The form falls back to
 * uploading through the VM when that happens, so nothing breaks without this —
 * the upload just takes the old, slower path.
 *
 *   pnpm r2:cors                         # print the current rule, change nothing
 *   pnpm r2:cors --apply https://<site> [https://<other> …]  # allow PUT from each
 *
 * Several origins while the site answers on two names — during the move to
 * laylapp.duckdns.org, both it and the old address upload directly.
 *
 * Reads the R2_* variables from .env (or whatever DOTENV_CONFIG_PATH names).
 * Keeps every existing rule that isn't an upload rule, so a GET rule set for
 * some other reason survives; prints before and after.
 */
import "dotenv/config";
import {
  GetBucketCorsCommand,
  PutBucketCorsCommand,
  S3Client,
} from "@aws-sdk/client-s3";

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

async function main() {
  const client = new S3Client({
    region: "auto",
    endpoint: `https://${env("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: env("R2_ACCESS_KEY_ID"),
      secretAccessKey: env("R2_SECRET_ACCESS_KEY"),
    },
  });
  const Bucket = env("R2_BUCKET_NAME");

  const current = await client
    .send(new GetBucketCorsCommand({ Bucket }))
    .then((r) => r.CORSRules ?? [])
    .catch((err) => {
      if ((err as { name?: string }).name === "NoSuchCORSConfiguration") return [];
      throw err;
    });
  console.log("current rule:", JSON.stringify(current, null, 2));

  const i = process.argv.indexOf("--apply");
  if (i === -1) return;
  const origins = process.argv.slice(i + 1).filter((a) => !a.startsWith("--"));
  if (origins.length === 0 || !origins.every((o) => /^https:\/\/[^/]+$/.test(o))) {
    throw new Error("--apply needs the site's origin(s), like https://example.duckdns.org");
  }

  await client.send(
    new PutBucketCorsCommand({
      Bucket,
      CORSConfiguration: {
        CORSRules: [
          ...current.filter((r) => !(r.AllowedMethods ?? []).includes("PUT")),
          {
            AllowedOrigins: origins,
            // GET as well since Nov 2026: Download saves a recitation on the
            // phone, which needs the bytes readable (lib/downloads.ts).
            // mp3quran's CDN already allows it; R2 answered no CORS header.
            AllowedMethods: ["PUT", "GET"],
            AllowedHeaders: ["content-type", "range"],
            ExposeHeaders: ["Content-Length", "Content-Range", "Accept-Ranges"],
            MaxAgeSeconds: 3600,
          },
        ],
      },
    }),
  );
  console.log(`set: PUT and GET allowed from ${origins.join(", ")}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
