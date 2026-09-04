/**
 * Re-measures the bucket and writes the quota counter from what is actually
 * there.
 *
 *   pnpm storage:reconcile             measure, then write the counter
 *   pnpm storage:reconcile --dry-run   measure and compare, write nothing
 *
 * The counter in `StorageUsage` is a running total kept by putObject and
 * deleteObject, and it is what stands between a shared ADMIN_PASSWORD and a
 * Cloudflare bill — R2 has no server-side spend cap, so the check in
 * `putObject` is the actual stop rather than a warning. A running total only
 * holds while every write goes through it, and when it drifts it drifts low,
 * which is the direction that silently disables the guard. Found reading 0
 * against a bucket holding the whole library.
 *
 * Run it after anything that moved objects outside the app, and any time the
 * number looks implausible. It is safe to run repeatedly: it measures and
 * assigns rather than adjusting, so it converges rather than accumulating.
 *
 * Not scheduled, and not on the request path: it is a round trip per 1000 keys,
 * and an upload landing between the measurement and the write would be missed.
 * On a single-admin app the way to avoid that is to run it when you aren't
 * uploading, which a human can tell and a cron cannot.
 */
import "dotenv/config";
import { measureStoredBytes, setStorageUsedBytes, storageUsedBytes } from "@/lib/storage";

const GB = 1024 * 1024 * 1024;
const gb = (bytes: bigint) => (Number(bytes) / GB).toFixed(3) + " GB";

async function main() {
  if (process.env.STORAGE_DRIVER !== "r2") {
    console.error(
      'refusing to run: STORAGE_DRIVER must be "r2". The counter only exists for R2 —' +
        " local disk has no quota to reconcile.",
    );
    process.exit(1);
  }

  const dryRun = process.argv.includes("--dry-run");

  const counter = await storageUsedBytes();
  console.log("counter says :", gb(counter), `(${counter} bytes)`);

  process.stdout.write("measuring bucket … ");
  const measured = await measureStoredBytes();
  console.log("done");
  console.log("bucket holds :", gb(measured), `(${measured} bytes)`);

  const drift = measured - counter;
  const sign = drift > 0 ? "+" : "";
  console.log("drift        :", sign + gb(drift));

  if (drift === BigInt(0)) {
    console.log("\nalready correct — nothing to write.");
    return;
  }

  if (dryRun) {
    console.log("\n--dry-run, so nothing written.");
    return;
  }

  await setStorageUsedBytes(measured);
  const after = await storageUsedBytes();
  console.log("\ncounter now  :", gb(after), `(${after} bytes)`);
  if (after !== measured) {
    console.error("write did not stick — counter does not match the measurement");
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
