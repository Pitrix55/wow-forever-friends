// Fetches WoW Forever characters from the Blizzard Profile API and writes public/data.json.
// Usage:
//   BLIZZARD_CLIENT_ID=... BLIZZARD_CLIENT_SECRET=... node scripts/fetch.mjs
//   node scripts/fetch.mjs --mock      (fake level-ups, no API calls; for testing the page)
// Optional: BLIZZARD_NAMESPACE (default profile-forever-{region}).
// Note: Blizzard has not documented the Forever API yet; the namespace and paths below are
// the ones players found at launch. If Blizzard changes them, edit NAMESPACE / paths here.

import fs from "node:fs/promises";

const ROOT = new URL("..", import.meta.url);
const OUT = new URL("public/data.json", ROOT);
const cfg = JSON.parse(await fs.readFile(new URL("characters.json", ROOT), "utf8"));
const region = (cfg.region || "eu").toLowerCase();
const locale = cfg.locale || "en_GB";
const NAMESPACE = process.env.BLIZZARD_NAMESPACE || `profile-forever-${region}`;
const API = `https://${region}.api.blizzard.com`;
const MOCK = process.argv.includes("--mock");

const slugOf = (full) => full.trim().toLowerCase().replace(/\s+/g, "-");
const today = () => new Date().toISOString().slice(0, 10);

let prev = { characters: [] };
try { prev = JSON.parse(await fs.readFile(OUT, "utf8")); } catch {}
const prevBySlug = Object.fromEntries((prev.characters || []).map((c) => [c.slug, c]));

async function getToken() {
  const { BLIZZARD_CLIENT_ID: id, BLIZZARD_CLIENT_SECRET: secret } = process.env;
  if (!id || !secret) return null;
  const res = await fetch("https://oauth.battle.net/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) throw new Error(`Token request failed: ${res.status} ${await res.text()}`);
  return (await res.json()).access_token;
}

async function api(token, path) {
  const url = `${API}${path}${path.includes("?") ? "&" : "?"}namespace=${NAMESPACE}&locale=${locale}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return { notFound: true };
  if (!res.ok) throw new Error(`${res.status} on ${path}`);
  return res.json();
}

const name = (v) => (v && typeof v === "object" ? v.name ?? v[locale] ?? Object.values(v)[0] : v) ?? null;

function addHistory(history = [], level) {
  const h = history.slice();
  const last = h[h.length - 1];
  if (!last || last.level !== level) h.push({ d: today(), level });
  return h.slice(-120);
}

async function fetchOne(token, full) {
  const slug = slugOf(full);
  const old = prevBySlug[slug] || { slug, name: full };
  const base = encodeURIComponent(slug);
  try {
    const [p, media] = await Promise.all([
      api(token, `/profile/wow/character/${base}`),
      api(token, `/profile/wow/character/${base}/character-media`).catch(() => ({})),
    ]);
    if (p.notFound) {
      console.warn(`  ${full}: 404 from Blizzard, keeping last known data`);
      return { ...old, status: "not_found" };
    }
    const avatar = (media.assets || []).find((a) => a.key === "avatar")?.value || old.avatar || null;
    const level = p.level ?? old.level;
    const rec = {
      slug,
      name: [p.name, p.surname].filter(Boolean).join(" ") || full,
      level,
      race: name(p.race) ?? old.race,
      cls: name(p.character_class) ?? old.cls,
      spec: name(p.active_spec) ?? null,
      guild: name(p.guild) ?? null,
      faction: name(p.faction) ?? old.faction ?? null,
      ilvl: p.equipped_item_level ?? p.average_item_level ?? null,
      achievements: p.achievement_points ?? null,
      lastLogin: p.last_login_timestamp ?? null,
      ruleset: name(p.ruleset) ?? null,
      avatar,
      status: "ok",
      fetched: new Date().toISOString(),
      history: addHistory(old.history, level),
    };
    console.log(`  ${rec.name}: level ${rec.level} ${rec.race ?? ""} ${rec.cls ?? ""}`);
    return rec;
  } catch (e) {
    console.warn(`  ${full}: ${e.message}, keeping last known data`);
    return { ...old, status: "error" };
  }
}

function mockOne(full) {
  const slug = slugOf(full);
  const old = prevBySlug[slug] || { slug, name: full, level: 10 };
  const level = Math.min(60, (old.level || 10) + (Math.random() < 0.4 ? 1 : 0));
  return { ...old, level, status: "ok", fetched: new Date().toISOString(), history: addHistory(old.history, level) };
}

let source = "blizzard";
let token = null;
if (!MOCK) {
  token = await getToken();
  if (!token) {
    console.log("No BLIZZARD_CLIENT_ID / BLIZZARD_CLIENT_SECRET set: leaving data.json unchanged.");
    process.exit(0);
  }
} else source = "mock";

console.log(`Fetching ${cfg.characters.length} characters (${NAMESPACE})`);
const characters = [];
for (const full of cfg.characters) characters.push(MOCK ? mockOne(full) : await fetchOne(token, full));

const anyOk = characters.some((c) => c.status === "ok");
const data = {
  updated: anyOk ? new Date().toISOString() : prev.updated ?? null,
  source: anyOk ? source : prev.source ?? "none",
  region,
  characters,
};
await fs.writeFile(OUT, JSON.stringify(data, null, 2) + "\n");
console.log(`Wrote public/data.json (${characters.filter((c) => c.status === "ok").length}/${characters.length} ok)`);
