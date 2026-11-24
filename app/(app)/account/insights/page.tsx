import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import BackButton from "@/components/back-button";
import ReciterAvatar from "@/components/reciter-avatar";
import LiveRefresh from "@/components/live-refresh";
import { currentAccount } from "@/lib/account";
import { FEEDBACK_LABELS, type FeedbackKind } from "@/lib/feedback";
import { getInsights, parseRange, type InsightRange, type Insights } from "@/lib/insights";
import { dateKeyIn, TIME_ZONE_COOKIE } from "@/lib/time-zone";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hilal · Layl" };

const RANGES: { value: InsightRange; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "week", label: "7 days" },
  { value: "all", label: "All" },
];

const KIND_STYLE: Record<FeedbackKind, string> = {
  reciter: "bg-[#3a2f12] text-[#e8c26a]",
  feature: "bg-[#10304a] text-[#7cc4f5]",
  problem: "bg-[#3d1a1a] text-[#f08a8a]",
};

/**
 * Hilal: how testers listen, as totals (lib/insights.ts). Owner only; a
 * tester reaching this address finds nothing, as on Testers.
 */
export default async function InsightsPage({ searchParams }: { searchParams: Promise<{ range?: string | string[] }> }) {
  if ((await currentAccount()).role !== "admin") notFound();
  const range = parseRange((await searchParams).range);
  // The owner's own today, from the phone, so "Today" means their day.
  const today = dateKeyIn((await cookies()).get(TIME_ZONE_COOKIE)?.value) ?? new Date().toISOString().slice(0, 10);
  const data = await getInsights(range, today);

  return (
    <div
      data-page
      className="page-push mx-auto max-w-2xl px-5 pt-1 pb-12 md:px-8 md:pt-10"
      style={{
        background: "radial-gradient(120% 420px at 50% 0%, #0f2a22 0%, transparent 100%)",
      }}
    >
      <div className="flex items-center justify-between">
        <BackButton fallback="/account/settings" />
        <LiveRefresh />
      </div>
      <h1 className="mt-2 text-[32px] font-bold tracking-tight">Hilal</h1>

      <nav className="mt-4 flex rounded-2xl border border-border bg-surface p-[3px]" aria-label="Range">
        {RANGES.map((r) => (
          <Link
            key={r.value}
            href={r.value === "week" ? "/account/insights" : `/account/insights?range=${r.value}`}
            replace
            scroll={false}
            aria-current={r.value === range ? "page" : undefined}
            className={`flex min-h-11 flex-1 items-center justify-center rounded-xl text-sm font-semibold ${
              r.value === range ? "bg-surface-2 text-text" : "text-muted"
            }`}
          >
            {r.label}
          </Link>
        ))}
      </nav>

      <Hero data={data} />
      <Tiles data={data} />

      <Section
        title="Minutes a day"
        note={data.range === "all" && data.chart.length >= 30 ? "last 30 days" : "all testers"}
      >
        <div className="rounded-[20px] border border-border bg-surface p-4">
          <DailyChart chart={data.chart} />
        </div>
      </Section>

      <Section title="Daily goal" note={RANGE_NOTE[data.range]}>
        <GoalCard data={data} />
      </Section>

      <Section title="Most listened reciters" note="by minutes">
        {data.reciters.length ? (
          <ol className="rounded-[20px] border border-border bg-surface px-4 py-1.5">
            {data.reciters.map((r, i) => (
              <RankRow
                key={r.id}
                index={i}
                share={r.seconds / data.reciters[0].seconds}
                name={r.name}
                value={formatMinutes(r.seconds)}
                art={<ReciterAvatar name={r.name} src={r.photoUrl} className="h-10 w-10 rounded-full" />}
              />
            ))}
          </ol>
        ) : (
          <Empty />
        )}
      </Section>

      <Section title="Most played surahs" note="all time">
        {data.surahs.length ? (
          <ol className="rounded-[20px] border border-border bg-surface px-4 py-1.5">
            {data.surahs.map((s, i) => (
              <RankRow
                key={s.number}
                index={i}
                share={s.plays / data.surahs[0].plays}
                name={s.name}
                value={`${s.plays} ${s.plays === 1 ? "play" : "plays"}`}
                art={
                  <span className="grid h-10 w-10 flex-none place-items-center overflow-hidden rounded-xl bg-surface-2 font-arabic text-[13px] leading-none">
                    {s.arabic}
                  </span>
                }
              />
            ))}
          </ol>
        ) : (
          <Empty />
        )}
      </Section>

      <Section title="Feedback" note={`${data.feedbackCount} ${data.feedbackCount === 1 ? "note" : "notes"}`}>
        {data.feedback.length ? (
          <ul className="rounded-[20px] border border-border bg-surface px-4">
            {data.feedback.map((f) => (
              <li key={f.id} className="border-b border-border py-3 last:border-0">
                {f.kind && (
                  <span
                    className={`mb-1.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${KIND_STYLE[f.kind]}`}
                  >
                    {FEEDBACK_LABELS[f.kind]}
                  </span>
                )}
                <p className="text-[15px] leading-snug whitespace-pre-wrap">{f.message}</p>
                <p className="mt-1 text-xs text-muted">{formatWhen(f.createdAt)}</p>
              </li>
            ))}
          </ul>
        ) : (
          <Empty />
        )}
      </Section>
    </div>
  );
}

const RANGE_NOTE: Record<InsightRange, string> = {
  today: "today",
  week: "last 7 days",
  all: "all time",
};

function Hero({ data }: { data: Insights }) {
  const avg = data.averageSeconds;
  const prev = data.previousAverageSeconds;
  const delta = avg !== null && prev !== null ? Math.round(avg / 60) - Math.round(prev / 60) : null;
  return (
    <div className="mt-6">
      <p className="text-sm text-muted">Average a day, per listener</p>
      <p className="mt-1 text-[72px] leading-none font-bold tracking-[-0.04em] tabular-nums">
        {avg === null ? "–" : Math.round(avg / 60)}
        <span className="ml-1.5 text-2xl font-semibold tracking-normal text-muted">min</span>
      </p>
      {delta !== null && (
        <p className={`mt-2 text-sm font-semibold ${delta >= 0 ? "text-accent" : "text-[#f08a8a]"}`}>
          {delta === 0
            ? "Same as the week before"
            : `${delta > 0 ? "▲" : "▼"} ${Math.abs(delta)} min on the week before`}
        </p>
      )}
    </div>
  );
}

function Tiles({ data }: { data: Insights }) {
  const rate = data.listenerDays ? Math.round((data.goalDaysMet / data.listenerDays) * 100) : null;
  const tiles: { value: React.ReactNode; label: string }[] = [
    { value: formatDuration(data.totalSeconds), label: "listened in all" },
    {
      value: (
        <>
          {data.listenedToday} <span className="text-base text-muted">of {data.testerCount}</span>
        </>
      ),
      label: "listened today",
    },
    { value: rate === null ? "–" : `${rate}%`, label: "days goal met" },
    { value: data.recitationsStarted, label: "recitations started" },
  ];
  return (
    <div className="mt-5 grid grid-cols-2 gap-2.5">
      {tiles.map((t) => (
        <div key={t.label} className="rounded-[20px] border border-border bg-surface p-3.5">
          <p className="text-[28px] font-bold tracking-tight tabular-nums">{t.value}</p>
          <p className="mt-0.5 text-xs text-muted">{t.label}</p>
        </div>
      ))}
    </div>
  );
}

function DailyChart({ chart }: { chart: Insights["chart"] }) {
  const W = 320;
  const H = 140;
  const n = chart.length;
  const slot = W / n;
  const bar = Math.max(3, Math.min(30, slot * 0.72));
  const minutes = chart.map((d) => d.seconds / 60);
  const top = niceMax(Math.max(...minutes, 10));
  const plot = H - 40;
  const y = (m: number) => H - 20 - (m / top) * plot;
  const labelEvery = n <= 7 ? 1 : Math.ceil(n / 7);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Minutes listened each day">
      {[top / 2, top].map((v) => (
        <g key={v}>
          <line x1="0" x2={W} y1={y(v)} y2={y(v)} stroke="var(--color-border)" strokeDasharray="3 4" />
          <text x={W} y={y(v) - 4} textAnchor="end" fontSize="9" fill="#5d6976">
            {Math.round(v)}m
          </text>
        </g>
      ))}
      {chart.map((d, i) => {
        const m = minutes[i];
        const last = i === n - 1;
        const x = i * slot + (slot - bar) / 2;
        const h = Math.max(m > 0 ? 3 : 2, (m / top) * plot);
        const weekday = new Date(`${d.date}T12:00:00Z`).toLocaleDateString("en-US", {
          weekday: "narrow",
          timeZone: "UTC",
        });
        const label = n <= 7 ? weekday : d.date.slice(8).replace(/^0/, "");
        return (
          <g key={d.date}>
            <rect
              x={x}
              y={H - 20 - h}
              width={bar}
              height={h}
              rx={Math.min(7, bar / 2)}
              fill={last ? "var(--color-accent)" : m > 0 ? "#1f6f55" : "var(--color-surface-2)"}
            />
            {(i % labelEvery === 0 || last) && (
              <text x={x + bar / 2} y={H - 4} textAnchor="middle" fontSize="11" fill={last ? "#f4f4f5" : "#5d6976"}>
                {label}
              </text>
            )}
            {last && m > 0 && (
              <text
                x={x + bar / 2}
                y={H - 26 - h}
                textAnchor="middle"
                fontSize="11"
                fontWeight="700"
                fill="var(--color-accent)"
              >
                {Math.round(m)}m
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function GoalCard({ data }: { data: Insights }) {
  const rate = data.listenerDays ? data.goalDaysMet / data.listenerDays : 0;
  const c = 2 * Math.PI * 44;
  const [common, ...rest] = data.goals;
  return (
    <div className="flex items-center gap-[18px] rounded-[20px] border border-border bg-surface p-4">
      <svg width="104" height="104" viewBox="0 0 104 104" className="flex-none" aria-hidden>
        <circle cx="52" cy="52" r="44" fill="none" stroke="var(--color-surface-2)" strokeWidth="12" />
        {rate > 0 && (
          <circle
            cx="52"
            cy="52"
            r="44"
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={`${c * rate} ${c}`}
            transform="rotate(-90 52 52)"
          />
        )}
        <text x="52" y="59" textAnchor="middle" fill="#f4f4f5" fontSize="22" fontWeight="700">
          {data.listenerDays ? `${Math.round(rate * 100)}%` : "–"}
        </text>
      </svg>
      <div className="min-w-0 flex-1 text-sm text-muted">
        <p className="text-[15px] leading-snug text-text">
          Goal met on <b>{data.goalDaysMet}</b> of <b>{data.listenerDays}</b> listener-days
        </p>
        {common && (
          <p className="mt-2">
            {data.goals.length === 1 ? "All set" : "Most set"} {common.minutes} min
            {rest.map((g) => ` · ${g.testers} set ${g.minutes}`).join("")}
          </p>
        )}
        <p className="mt-1">
          Longest streak running:{" "}
          <b className="text-text">
            {data.longestStreak} {data.longestStreak === 1 ? "day" : "days"}
          </b>
        </p>
      </div>
    </div>
  );
}

function RankRow({
  index,
  share,
  name,
  value,
  art,
}: {
  index: number;
  share: number;
  name: string;
  value: string;
  art: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className="w-4 text-right text-[13px] text-muted">{index + 1}</span>
      {art}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[15px] font-semibold">{name}</span>
          <span className="flex-none text-[13px] text-muted tabular-nums">{value}</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#1f8f68] to-accent"
            style={{ width: `${Math.max(4, share * 100)}%` }}
          />
        </div>
      </div>
    </li>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mt-7 mb-3 flex items-baseline justify-between text-[13px] font-semibold text-muted">
        <span className="tracking-[0.06em] uppercase">{title}</span>
        {note && <span className="font-medium">{note}</span>}
      </h2>
      {children}
    </section>
  );
}

function Empty() {
  return <p className="rounded-[20px] border border-border bg-surface p-4 text-sm text-muted">Nothing yet</p>;
}

/** A round top for the chart's scale: 10, 20, 30, 60, 90, 120… minutes. */
function niceMax(m: number): number {
  for (const step of [10, 20, 30, 60, 90, 120, 180, 240, 360, 480, 600]) if (m <= step) return step;
  return Math.ceil(m / 120) * 120;
}

function formatMinutes(seconds: number): string {
  return `${Math.round(seconds / 60)}m`;
}

function formatDuration(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function formatWhen(iso: string): string {
  const then = new Date(iso);
  const hours = (Date.now() - then.getTime()) / 3_600_000;
  if (hours < 1) return "Just now";
  if (hours < 24) return `${Math.floor(hours)}h ago`;
  if (hours < 48) return "Yesterday";
  return then.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
