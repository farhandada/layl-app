/**
 * The cities Settings → Time zone can find: every zone the phone knows, by
 * the city it is named for, and the ones people live in that no zone is
 * named for (Makkah is on Riyadh's). Client-safe; `pnpm test:day-zone`
 * holds that every one here is a real zone.
 */
export type City = { name: string; zone: string; also?: string };

/** Shown before anything is typed. */
const FIRST = ["Chicago", "New York", "Denver", "Los Angeles", "Toronto", "London", "Istanbul", "Cairo", "Makkah", "Dubai", "Karachi", "Delhi", "Dhaka", "Kuala Lumpur", "Jakarta"];

/** Zones still under an old spelling in what browsers list. */
const RENAMED: Record<string, string> = {
  Calcutta: "Kolkata",
  Saigon: "Ho Chi Minh City",
  Katmandu: "Kathmandu",
  Rangoon: "Yangon",
  Kiev: "Kyiv",
  Ujung_Pandang: "Makassar",
  Godthab: "Nuuk",
};

/** "city[/other words it is found by]", by zone. */
const MORE: Record<string, string> = {
  "America/Chicago": "Chicago/central cst cdt illinois,Dallas/texas central,Houston/texas central,Austin/texas central,San Antonio/texas central,Fort Worth/texas central,Plano/texas central,Irving/texas central,Minneapolis/minnesota,Milwaukee/wisconsin,St. Louis/missouri saint,Kansas City/missouri,Nashville/tennessee,Memphis/tennessee,New Orleans/louisiana,Oklahoma City",
  "America/New_York": "New York/eastern est edt,Atlanta/georgia,Boston/massachusetts,Philadelphia/pennsylvania,Washington DC/dc,Miami/florida,Orlando/florida,Tampa/florida,Charlotte/carolina,Raleigh/carolina,Baltimore/maryland,Pittsburgh/pennsylvania,Cleveland/ohio,Columbus/ohio,Buffalo,Newark/new jersey",
  "America/Detroit": "Detroit/michigan,Dearborn/michigan",
  "America/Denver": "Denver/mountain mst mdt colorado,Salt Lake City/utah,Albuquerque,El Paso/texas",
  "America/Phoenix": "Phoenix/arizona,Tucson/arizona",
  "America/Los_Angeles": "Los Angeles/pacific pst pdt california,San Francisco/california,San Diego/california,San Jose/california,Sacramento/california,Seattle/washington,Portland/oregon,Las Vegas/nevada",
  "America/Toronto": "Toronto/ontario,Ottawa/ontario,Montreal/quebec,Mississauga/ontario",
  "America/Edmonton": "Calgary/alberta,Edmonton/alberta",
  "Europe/London": "London/uk england gmt bst,Birmingham/uk england,Manchester/uk england,Leeds/uk england,Bradford/uk england,Leicester/uk england,Glasgow/uk scotland,Edinburgh/uk scotland,Cardiff/uk wales",
  "Europe/Paris": "Paris/france,Marseille/france,Lyon/france",
  "Europe/Berlin": "Berlin/germany,Frankfurt/germany,Munich/germany,Hamburg/germany,Cologne/germany",
  "Europe/Amsterdam": "Amsterdam/netherlands,Rotterdam/netherlands",
  "Europe/Madrid": "Madrid/spain,Barcelona/spain",
  "Europe/Rome": "Rome/italy,Milan/italy",
  "Europe/Zurich": "Zurich/switzerland,Geneva/switzerland",
  "Europe/Stockholm": "Stockholm/sweden,Malmo/sweden",
  "Europe/Istanbul": "Istanbul/turkey,Ankara/turkey,Izmir/turkey",
  "Africa/Cairo": "Cairo/egypt,Alexandria/egypt,Giza/egypt",
  "Africa/Casablanca": "Casablanca/morocco,Rabat/morocco,Fez/morocco,Marrakesh/morocco marrakech",
  "Africa/Lagos": "Lagos/nigeria,Abuja/nigeria,Kano/nigeria",
  "Africa/Johannesburg": "Johannesburg/south africa,Cape Town/south africa,Durban/south africa",
  "Asia/Riyadh": "Makkah/mecca saudi,Madinah/medina saudi,Riyadh/saudi,Jeddah/jiddah saudi,Dammam/saudi",
  "Asia/Jerusalem": "Jerusalem/al quds palestine",
  "Asia/Dubai": "Dubai/uae emirates,Abu Dhabi/uae emirates,Sharjah/uae emirates,Muscat/oman",
  "Asia/Qatar": "Doha/qatar",
  "Asia/Karachi": "Karachi/pakistan,Lahore/pakistan,Islamabad/pakistan,Rawalpindi/pakistan,Faisalabad/pakistan,Multan/pakistan,Peshawar/pakistan",
  "Asia/Kolkata": "Delhi/india new,Mumbai/india bombay,Hyderabad/india,Bangalore/india bengaluru,Chennai/india madras,Kolkata/india calcutta,Ahmedabad/india,Lucknow/india,Pune/india,Srinagar/kashmir",
  "Asia/Dhaka": "Dhaka/bangladesh,Chittagong/bangladesh,Sylhet/bangladesh",
  "Asia/Kuala_Lumpur": "Kuala Lumpur/malaysia,Penang/malaysia,Johor Bahru/malaysia",
  "Asia/Jakarta": "Jakarta/indonesia,Bandung/indonesia,Surabaya/indonesia",
  "Asia/Shanghai": "Shanghai/china,Beijing/china,Guangzhou/china",
  "Australia/Sydney": "Sydney/australia,Canberra/australia",
  "Australia/Melbourne": "Melbourne/australia",
};

/** "America/New_York" as a person says it: "New York". */
export function cityOf(zone: string): string {
  const last = zone.split("/").pop() ?? zone;
  return RENAMED[last] ?? last.replaceAll("_", " ");
}

let all: City[] | null = null;
export function cities(): City[] {
  if (all) return all;
  const byName = new Map<string, City>();
  for (const [zone, list] of Object.entries(MORE)) {
    for (const entry of list.split(",")) {
      const [name, also] = entry.split("/");
      byName.set(name, { name, zone, also });
    }
  }
  const known = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  for (const zone of known) {
    const name = cityOf(zone);
    if (zone.includes("/") && !zone.startsWith("Etc/") && !byName.has(name)) byName.set(name, { name, zone });
  }
  return (all = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name)));
}

/** The zone a city is on, or null for one not listed. */
export function cityZone(name: string): string | null {
  return cities().find((c) => c.name === name)?.zone ?? null;
}

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** What a search finds: every word typed begins a word of the city, its country or its zone's name. */
export function findCities(query: string, limit = 30): City[] {
  const q = plain(query);
  if (!q) return FIRST.flatMap((n) => cities().find((c) => c.name === n) ?? []);
  const typed = q.split(" ");
  const inName = (c: City) => (plain(c.name).startsWith(q) ? 0 : typed.every((t) => plain(c.name).split(" ").some((w) => w.startsWith(t))) ? 1 : 2);
  return cities()
    .filter((c) => {
      const words = `${plain(c.name)} ${c.also ?? ""}`.split(" ");
      return typed.every((t) => words.some((w) => w.startsWith(t)));
    })
    .sort((a, b) => inName(a) - inName(b))
    .slice(0, limit);
}
