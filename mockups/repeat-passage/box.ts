/** Runs in the page: the box over ayat from..to, its two dots while choosing. */
export function box(o: { from: number; to: number; dots: boolean; title?: string; chip?: string; scrollTo?: number }) {
  document.querySelectorAll("[data-mock]").forEach((e) => e.remove());
  const li = (n: number) => document.querySelector<HTMLElement>(`li[data-ayah="${n}"]`)!;
  const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label^="Repeat"]');
  if (dialog) {
    ([...dialog.parentElement!.children].filter((e) => e !== dialog) as HTMLElement[]).forEach((e) => (e.style.opacity = "0"));
    if (o.title) dialog.querySelector("h2")!.textContent = o.title;
  }
  const ul = li(o.from).parentElement!;
  if (o.scrollTo) {
    const s = ul.parentElement!, r = li(o.scrollTo).getBoundingClientRect(), v = s.getBoundingClientRect();
    s.scrollTop += r.top + r.height / 2 - (v.top + v.height / 2);
  }
  const u = ul.getBoundingClientRect(), top = li(o.from).getBoundingClientRect().top - u.top + 4, bottom = li(o.to).getBoundingClientRect().bottom - u.top - 4;
  const knob = (css: string) => (o.dots ? `<i style="position:absolute;width:14px;height:14px;border-radius:50%;background:#34d399;${css}"></i>` : "");
  ul.insertAdjacentHTML("afterbegin", `<li data-mock style="position:absolute;left:-6px;right:-6px;top:${top}px;height:${bottom - top}px;border-radius:20px;background:rgba(52,211,153,.07);${o.dots ? "box-shadow:inset 0 0 0 1.5px rgba(52,211,153,.35);" : ""}z-index:0">${knob("top:-6px;right:34px")}${knob("bottom:-6px;left:34px")}</li>`);
  document.querySelectorAll<HTMLElement>("li[data-ayah]").forEach((e) => {
    const n = Number(e.dataset.ayah), inside = n >= o.from && n <= o.to;
    e.querySelector("button")!.style.background = "none";
    e.querySelector<HTMLElement>("[lang=ar]")!.style.color = inside && !e.hasAttribute("data-lit") ? "rgba(244,244,245,.72)" : "";
  });
  if (o.chip) document.querySelector('footer button[aria-label^="Repeating"] span')!.textContent = o.chip;
}
