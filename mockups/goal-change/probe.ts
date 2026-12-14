import { launchWebKit } from "../../scripts/webkit-ready";
(async () => {
  const b = await launchWebKit();
  const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto("http://localhost:3000/api/dev/as?role=tester");
  await p.goto("http://localhost:3000/");
  await p.waitForTimeout(3500);
  await p.locator("button[aria-label*='Open streak']").click();
  await p.waitForTimeout(1500);
  console.log(await p.evaluate(() => {
    const d = document.querySelector("[aria-label='Streak']")!;
    const chain: string[] = [];
    let e: Element | null = d;
    while (e && e !== document.body) { chain.push(e.tagName + " | " + e.className + " | " + (e.getAttribute("style") ?? "")); e = e.parentElement; }
    return chain.join("\n") + "\n--kids--\n" + [...d.children].map((c) => c.tagName + " | " + c.className).join("\n") + "\n--sibs--\n" + [...(d.parentElement?.children ?? [])].map((c) => c.tagName + " | " + c.className).join("\n");
  }));
  await b.close();
})();
