/**
 * Starts the import worker on GitHub's hardware now, rather than at its next
 * scheduled tick.
 *
 * The workflow's cron says every fifteen minutes and GitHub treats that as a
 * suggestion: the eight runs before Nov 16 2026 were 4 to 10 hours apart. With
 * the Mac asleep, a link queued from the phone sat for most of a day. A
 * `workflow_dispatch` starts a runner in well under a minute, and the
 * workflow's `concurrency` group already holds a second kick behind a running
 * drain rather than racing it — so kicking on every queue is safe, and a
 * burst of queues costs one extra run at most.
 *
 * Optional and never fatal. With no token set the cron and the Mac's drainer
 * stand exactly as before, and a failed kick is logged, not surfaced: the job
 * is queued either way and will still be picked up, only later.
 *
 * GITHUB_DISPATCH_TOKEN wants a fine-grained token scoped to this one
 * repository with "Actions: read and write" and nothing else.
 */
import { noteQueueChanged } from "@/lib/import-queue-signal";

const TIMEOUT_MS = 8_000;

export async function kickWorker(): Promise<void> {
  // Every queue and retry passes here, so this is where the Mac's agent
  // learns there is work, with or without a GitHub token.
  noteQueueChanged();
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) return;
  const repo = process.env.GITHUB_DISPATCH_REPO || "farhandada/quran-app";
  const workflow = process.env.GITHUB_DISPATCH_WORKFLOW || "import-worker.yml";

  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "content-type": "application/json",
        },
        body: JSON.stringify({ ref: "main" }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    if (!res.ok) {
      console.error(`[kick-worker] dispatch refused: ${res.status} ${await res.text().catch(() => "")}`);
    }
  } catch (err) {
    console.error(`[kick-worker] dispatch failed: ${(err as Error).message}`);
  }
}
