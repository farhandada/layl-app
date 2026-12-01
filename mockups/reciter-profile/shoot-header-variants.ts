// Shoots the real reciter header at iPhone size, once per CSS variant, for
// the owner's picks on the label font and the title colour (Nov 30 2026).
import { webkit, devices } from "playwright";
const ID = process.argv[2];
const variants: Record<string, string> = {
  // Labels under the two figures
  "font-1": "",
  "font-2": `header dl dt{font-family:var(--font-meaning)!important;font-style:italic;font-size:14px!important;color:rgb(255 255 255/.72)!important}`,
  "font-3": `header dl dt{font-size:10.5px!important;text-transform:uppercase;letter-spacing:.16em;font-weight:600;color:rgb(255 255 255/.55)!important}`,
  "font-4": `header dl dt{font-size:13px!important;font-weight:500;color:rgb(255 255 255/.82)!important}`,
  // The title (Sheikh / Qari)
  "col-1": "",
  "col-2": `.text-gold{color:var(--color-accent)!important}`,
  "col-3": `.text-gold{color:rgb(255 255 255/.9)!important}`,
  "col-4": `.text-gold{color:rgb(255 255 255/.55)!important}`,
};
(async () => {
  const b = await webkit.launch();
  const ctx = await b.newContext({ ...devices["iPhone 15"], viewport: { width: 393, height: 852 } });
  const p = await ctx.newPage();
  await p.goto(`http://localhost:3000/api/dev/as?role=owner`);
  await p.goto(`http://localhost:3000/reciter/${ID}`);
  await p.waitForTimeout(3000);
  for (const [name, css] of Object.entries(variants)) {
    await p.evaluate((c) => {
      document.getElementById("variant")?.remove();
      const s = document.createElement("style"); s.id = "variant"; s.textContent = c;
      document.head.appendChild(s);
    }, css);
    await p.waitForTimeout(300);
    await p.screenshot({ path: `mockups/reciter-profile/v2/${name}.png`, clip: { x: 0, y: 262, width: 393, height: 192 } });
  }
  await b.close();
})();
