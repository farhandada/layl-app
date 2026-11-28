import { webkit } from "playwright";
import { mkdirSync } from "fs";
const dir = process.argv[2]; mkdirSync(dir, { recursive: true });
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1000, height: 1460 } });
  await p.goto(`file://${process.cwd()}/mockups/streak-moment/horizons.html?manual`);
  await p.waitForTimeout(300);
  const fps = 30, loop = 6800;
  for (let i = 0; i * 1000 / fps < loop; i++) {
    await p.evaluate(t => (window as any).__render(t), i * 1000 / fps);
    await p.screenshot({ path: `${dir}/f${String(i).padStart(4, "0")}.png` });
  }
  await b.close();
})();
