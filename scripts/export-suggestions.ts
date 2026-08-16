import "dotenv/config";
import { prisma } from "../lib/prisma";

/**
 * Reads the suggestion box.
 *
 * This is the only reader — the app writes these and never shows them back,
 * so this script stands in for the admin screen that isn't built yet. Newest
 * first, since a note you took this week is the one you're looking for.
 *
 *   pnpm suggestions:export                 everything, readable
 *   pnpm suggestions:export --status new    just the untriaged
 *   pnpm suggestions:export --json          for piping somewhere
 *   pnpm suggestions:export --csv           for a spreadsheet
 *
 * Marking one as handled is a one-liner against the same database, printed at
 * the end of a plain run so it's there when you need it.
 */

const STATUSES = ["new", "planned", "done", "declined"] as const;
type Status = (typeof STATUSES)[number];

function parseArgs() {
  const args = process.argv.slice(2);
  const format = args.includes("--json")
    ? "json"
    : args.includes("--csv")
      ? "csv"
      : "text";

  const statusFlag = args.indexOf("--status");
  const status =
    statusFlag === -1 ? null : (args[statusFlag + 1] as Status | undefined);

  if (status !== null && (!status || !STATUSES.includes(status))) {
    console.error(`--status must be one of: ${STATUSES.join(", ")}`);
    process.exit(1);
  }

  return { format, status };
}

/** RFC 4180 quoting: double the quotes, wrap anything with a delimiter in them. */
function csvCell(value: string | null): string {
  if (value === null) return "";
  return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

async function main() {
  const { format, status } = parseArgs();

  const suggestions = await prisma.suggestion.findMany({
    where: status ? { status } : undefined,
    orderBy: { createdAt: "desc" },
  });

  if (format === "json") {
    console.log(JSON.stringify(suggestions, null, 2));
    return;
  }

  if (format === "csv") {
    console.log("id,createdAt,category,status,email,message");
    for (const s of suggestions) {
      console.log(
        [
          s.id,
          s.createdAt.toISOString(),
          s.category,
          s.status,
          csvCell(s.email),
          csvCell(s.message),
        ].join(","),
      );
    }
    return;
  }

  if (suggestions.length === 0) {
    console.log(status ? `No ${status} suggestions.` : "No suggestions yet.");
    return;
  }

  const counts = new Map<string, number>();
  for (const s of suggestions) {
    counts.set(s.status, (counts.get(s.status) ?? 0) + 1);
  }

  console.log(
    `${suggestions.length} suggestion${suggestions.length === 1 ? "" : "s"}` +
      ` (${[...counts].map(([k, n]) => `${n} ${k}`).join(", ")})\n`,
  );

  for (const s of suggestions) {
    const date = s.createdAt.toISOString().slice(0, 16).replace("T", " ");
    console.log(`— ${date}  [${s.category}] [${s.status}]`);
    if (s.email) console.log(`  reply to: ${s.email}`);
    // Indented so a multi-line note stays visibly one entry.
    console.log(`  ${s.message.split("\n").join("\n  ")}`);
    console.log(`  id: ${s.id}\n`);
  }

  console.log(
    "Mark one handled:\n" +
      "  psql $DATABASE_URL -c \"UPDATE \\\"Suggestion\\\" SET status='done' WHERE id='<id>'\"",
  );
}

main()
  .catch((e) => {
    console.error("EXPORT FAILED:", e.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
