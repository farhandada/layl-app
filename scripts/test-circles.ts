/**
 * A circle's board as numbers (lib/circle-sky.ts): the ranking, where each
 * star sits, and the invite text. Who may read a board is `pnpm
 * test:accounts`; this is what the board then draws.
 */
import { circleLink, circleMessage, minutesOf, rankStandings, skyPlaces, type Standing } from "@/lib/circle-sky";

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) console.log(`ok    ${label}`);
  else {
    failures++;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

const p = (accountId: string, name: string, seconds: number): Standing => ({ accountId, name, role: "listener", avatar: null, seconds });
const people = [p("y", "Yusuf", 1560), p("a", "Abdullah", 2520), p("m", "Musa", 1140), p("me", "Farhan", 190), p("b", "Bilal", 0)];
const ranked = rankStandings(people, "me");

check("most minutes first", ranked.map((r) => r.accountId).join() === "a,y,m,me,b", ranked.map((r) => r.accountId).join());
check("you are marked", ranked.find((r) => r.me)?.accountId === "me");
const tied = rankStandings([p("x", "Xa", 125), p("z", "Za", 170), p("w", "Wa", 60)], "w");
check("the same minutes on screen share a place", tied[0].rank === 1 && tied[1].rank === 1 && tied[2].rank === 3, JSON.stringify(tied.map((t) => t.rank)));
check("minutes are whole and never negative", minutesOf(119) === 1 && minutesOf(-5) === 0);

const goal = 300;
const { stars, goalY } = skyPlaces(ranked, goal);
const y = (id: string) => stars.find((s) => s.accountId === id)!.y;
check("more minutes sit higher", y("a") > y("y") && y("y") > y("m") && y("m") > y("me") && y("me") > y("b"));
check("over the goal is above its line, under it below", y("m") > goalY && y("me") < goalY);
check("the leader is gold, you are green, nobody-yet is dark",
  stars.find((s) => s.accountId === "a")!.kind === "lead" && stars.find((s) => s.accountId === "me")!.kind === "me" && stars.find((s) => s.accountId === "b")!.kind === "dark");
check("every star is inside the sky", stars.every((s) => s.y >= 0 && s.y <= 1 && s.x > 0 && s.x < 1));
const xs = stars.map((s) => s.x);
check("neighbours in the ranking sit apart", xs.slice(1).every((x, i) => Math.abs(x - xs[i]) >= 0.18), xs.join());

const quiet = skyPlaces(rankStandings([p("me", "Farhan", 360)], "me"), goal);
check("one quiet five minutes is not the top of an empty sky", quiet.stars[0].y < 0.75, String(quiet.stars[0].y));
const nobody = skyPlaces(rankStandings([p("me", "Farhan", 0), p("b", "Bilal", 0)], "me"), goal);
check("with nobody listening, there is no leader", nobody.stars.every((s) => s.kind !== "lead"));

const link = circleLink("https://laylapp.duckdns.org", "FCAYF4CX");
check("links carry the name to hand out, the code in groups", link === "https://layl-app.duckdns.org/c/FCAY-F4CX", link);
const msg = circleMessage("The brothers", link);
check("the invite opens with a sentence, not a scheme", !/^\S+:/.test(msg) && msg.includes(link));

console.log(failures === 0 ? "\nall circle checks passed" : `\n${failures} FAILING`);
process.exitCode = failures === 0 ? 0 : 1;
