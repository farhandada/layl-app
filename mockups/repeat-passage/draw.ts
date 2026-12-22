/** Runs in the page: turns the real Repeat sheet into option k, ayat 5 to 7 chosen. */
export function draw(k: number) {
  document.querySelectorAll("[data-mock]").forEach((e) => e.remove());
  document.querySelectorAll<HTMLElement>("li[data-ayah] [lang=ar]").forEach((e) => (e.style.color = ""));
  const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label^="Repeat"]')!;
  dialog.querySelector("h2")!.textContent = k === 1 ? "Repeat ayah 5 to 7" : "Repeat";
  const dim = [...dialog.parentElement!.children].filter((e) => e !== dialog) as HTMLElement[];
  dim.forEach((e) => (e.style.opacity = k === 1 ? "0" : ""));
  const counts = dialog.querySelector<HTMLElement>("h2 + div > div")!;
  const add = (html: string) => counts.insertAdjacentHTML("beforebegin", html);
  const li = (n: number) => document.querySelector<HTMLElement>(`li[data-ayah="${n}"]`)!;

  if (k === 1) {
    const ul = li(5).parentElement!, u = ul.getBoundingClientRect(), a = li(5).getBoundingClientRect(), b = li(7).getBoundingClientRect();
    const top = a.top - u.top + 4, bottom = b.bottom - u.top - 4;
    const knob = (css: string) => `<i style="position:absolute;width:14px;height:14px;border-radius:50%;background:#34d399;${css}"></i>`;
    ul.insertAdjacentHTML("afterbegin", `<li data-mock style="position:absolute;left:-6px;right:-6px;top:${top}px;height:${bottom - top}px;border-radius:20px;background:rgba(52,211,153,.07);box-shadow:inset 0 0 0 1.5px rgba(52,211,153,.35);z-index:0">${knob("top:-6px;right:34px")}${knob("bottom:-6px;left:34px")}</li>`);
    for (const n of [5, 7]) li(n).querySelector<HTMLElement>("[lang=ar]")!.style.color = "rgba(244,244,245,.72)";
    return;
  }
  if (k === 2) {
    const n = [2, 3, 4, 5, 6, 7, 8, 9, 10];
    add(`<div data-mock style="overflow:hidden;margin:4px 0 18px"><div style="display:flex;margin-left:-38px;width:468px">${n.map((x) => {
      const on = x >= 5 && x <= 7, end = x === 5 || x === 7;
      const band = on ? `background:linear-gradient(90deg,${x === 5 ? "transparent 50%," : ""}rgba(52,211,153,.16) ${x === 5 ? "50%" : "0"},rgba(52,211,153,.16) ${x === 7 ? "50%,transparent 50%" : "100%"})` : "";
      return `<span style="flex:0 0 52px;height:48px;display:flex;align-items:center;justify-content:center;${band}"><b style="width:48px;height:48px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:600;font-variant-numeric:tabular-nums;${end ? "background:#34d399;color:#000" : on ? "color:#f4f4f5" : "color:#97a3b0"}">${x}</b></span>`;
    }).join("")}</div></div>`);
    dialog.querySelector("h2")!.textContent = "Repeat ayah 5 to 7";
    return;
  }
  const btn = (s: string) => `<span style="width:48px;height:48px;border-radius:50%;background:#161f2a;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:500">${s}</span>`;
  const row = (l: string, v: number) => `<div style="display:flex;align-items:center;min-height:64px;padding:0 20px;border-top:1px solid rgba(32,43,55,.6)"><span style="flex:1">${l}</span>${btn("−")}<span style="width:84px;text-align:center;font-weight:600;font-variant-numeric:tabular-nums">Ayah ${v}</span>${btn("+")}</div>`;
  add(`<div data-mock style="margin-bottom:14px">${row("From", 5)}${row("To", 7)}</div>`);
}
