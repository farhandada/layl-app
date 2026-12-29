import { webkit } from "playwright";
(async () => { const b = await webkit.launch(); const p = await b.newPage({ viewport: { width: 1400, height: 1010 }, deviceScaleFactor: 1.5 });
await p.goto(`file://${process.cwd()}/mockups/time-zone/board.html`); await p.screenshot({ path: "mockups/time-zone/board.png" }); await b.close(); })();
