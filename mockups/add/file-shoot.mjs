import { webkit } from "/Users/farhandada/work/quran-app/node_modules/playwright/index.mjs";
const dir = new URL(".", import.meta.url).pathname;
const STATES = ["before", "chosen", "sending", "sent", "error"];
const b = await webkit.launch();
const p = await b.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2 });
for (const v of [1, 2, 3]) for (const s of STATES) {
  await p.goto(`file://${dir}file.html?v=${v}&s=${s}`); await p.waitForTimeout(250);
  await p.screenshot({ path: `${dir}file-${v}-${s}.png` });
}
// Now: the tester's real Add tab from the dev server, the upload stubbed so nothing is written.
if (process.argv.includes("--now")) {
  const NAME = "Surah Maryam, Taraweeh night 19.m4a";
  const file = { name: NAME, mimeType: "audio/mp4", buffer: Buffer.alloc(18_400_000) };
  const open = async (onFile, onPut) => {
    const c = await b.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2 });
    const n = await c.newPage();
    await n.goto("http://localhost:3000/api/dev/as?role=tester"); await n.goto("http://localhost:3000/add");
    await n.waitForTimeout(5000);
    await n.route("**/api/link-requests/file", onFile);
    await n.route("**/__put", onPut);
    return n;
  };
  const signed = { key: "k", url: "http://localhost:3000/__put", contentType: "audio/mp4" };
  let n = await open((r) => r.fulfill({ json: signed }), () => {});
  await n.screenshot({ path: `${dir}file-now-before.png` });
  await n.setInputFiles("input[type=file]", file); await n.waitForTimeout(400);
  await n.screenshot({ path: `${dir}file-now-chosen.png` });
  await n.getByRole("button", { name: "Send file" }).click(); await n.waitForTimeout(600);
  // The stalled PUT reports no progress; the number is set by hand to show the state as it is mid-way.
  await n.evaluate(() => { const bt = [...document.querySelectorAll("button")].find((x) => /Sending/.test(x.textContent)); bt.querySelector("span.relative").textContent = "Sending 42%"; const bar = bt.querySelector("span[aria-hidden]"); if (bar) bar.style.width = "42%"; });
  await n.screenshot({ path: `${dir}file-now-sending.png` });
  n = await open((r) => { const body = r.request().postDataJSON(); return body.step === "sign" ? r.fulfill({ json: signed }) : r.fulfill({ json: { links: [{ id: "x", label: NAME, file: true, state: "sent", line: "Sent today", track: null }] } }); }, (r) => r.fulfill({ status: 200, body: "" }));
  await n.setInputFiles("input[type=file]", file); await n.waitForTimeout(300);
  await n.getByRole("button", { name: "Send file" }).click(); await n.waitForTimeout(3500);
  await n.screenshot({ path: `${dir}file-now-sent.png` });
  n = await open((r) => r.fulfill({ status: 429, json: { error: "2 files a day. Try again tomorrow." } }), () => {});
  await n.setInputFiles("input[type=file]", file); await n.waitForTimeout(300);
  await n.getByRole("button", { name: "Send file" }).click(); await n.waitForTimeout(800);
  await n.screenshot({ path: `${dir}file-now-error.png` });
}
await b.close();
