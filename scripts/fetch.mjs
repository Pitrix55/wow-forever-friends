// Fetches WoW Forever characters from the Blizzard Profile API and writes public/data.json.
// Usage:
//   BLIZZARD_CLIENT_ID=... BLIZZARD_CLIENT_SECRET=... node scripts/fetch.mjs
//   node --env-file=.env scripts/fetch.mjs
//   node scripts/fetch.mjs --mock        (fake level-ups, no API calls; for testing the page)
// Optional env: BLIZZARD_NAMESPACE (default profile-forever-{region}), OUT (output file).
// Blizzard has not documented the Forever API yet; namespace and paths are the ones players
// found at launch. If Blizzard changes them, edit NAMESPACE / the paths below.

import fs from "node:fs/promises";
import { chronicleEvents, mergeChronicle } from "./chronicle.mjs";

const ROOT = new URL("..", import.meta.url);
const OUT = process.env.OUT ? new URL(process.env.OUT, `file://${process.cwd()}/`) : new URL("public/data.json", ROOT);
const cfg = JSON.parse(await fs.readFile(new URL("characters.json", ROOT), "utf8"));
const region = (cfg.region || "eu").toLowerCase();
const locale = cfg.locale || "en_GB";
const NAMESPACE = process.env.BLIZZARD_NAMESPACE || `profile-forever-${region}`;
const API = `https://${region}.api.blizzard.com`;
const MOCK = process.argv.includes("--mock");

// WoW Forever keeps the classic XP curve: XP needed to go from level N to N+1 (index = N).
const XP_TO_NEXT = [0, 400, 900, 1400, 2100, 2800, 3600, 4500, 5400, 6500, 7600, 8800, 10100, 11400, 12900,
  14400, 16000, 17700, 19400, 21300, 23200, 25200, 27300, 29400, 31700, 34000, 36400, 38900, 41400, 44300,
  47400, 50800, 54500, 58600, 62800, 67100, 71600, 76100, 80800, 85700, 90700, 95800, 101000, 106300,
  111800, 117500, 123200, 129100, 135100, 141200, 147500, 153900, 160400, 167100, 173900, 180800, 187900,
  195000, 202300, 209800];

// Statistics worth comparing (name as Blizzard sends it -> short label, group).
// Anything not listed here is still kept under "Other" so it can be picked on the page.
const STAT_PICK = {
  "Total kills": ["Total kills", "Combat"],
  "Creatures killed": ["Creatures killed", "Combat"],
  "Total Killing Blows": ["Killing blows", "Combat"],
  "Critters killed": ["Critters killed", "Combat"],
  "Total deaths": ["Deaths", "Deaths"],
  "Total raid and dungeon deaths": ["Dungeon deaths", "Deaths"],
  "Deaths from falling": ["Deaths from falling", "Deaths"],
  "Deaths from drowning": ["Deaths from drowning", "Deaths"],
  "Deaths from fire and lava": ["Deaths from fire and lava", "Deaths"],
  "Quests completed": ["Quests completed", "Questing"],
  "Quests abandoned": ["Quests abandoned", "Questing"],
  "Total 5-player dungeons entered": ["Dungeons entered", "Dungeons"],
  "Flight paths taken": ["Flight paths taken", "Travel"],
  "Number of times hearthed": ["Hearthstones used", "Travel"],
  "Summons accepted": ["Summons accepted", "Travel"],
  "Food eaten": ["Food eaten", "Consumables"],
  "Beverages consumed": ["Drinks", "Consumables"],
  "Health potions consumed": ["Health potions", "Consumables"],
  "Bandages used": ["Bandages used", "Consumables"],
  "Duels won": ["Duels won", "PvP"],
  "Duels lost": ["Duels lost", "PvP"],
  "Total Honorable Kills": ["Honorable kills", "PvP"],
  "Fish caught": ["Fish caught", "Fun"],
  "Total waves": ["Waves", "Fun"],
  "Total times LOL'd": ["LOLs", "Fun"],
  "Times camped": ["Times camped", "Fun"],
  "Elixirs consumed": ["Elixirs", "Consumables"],
  "Healthstones used": ["Healthstones", "Consumables"],
  "Mana potions consumed": ["Mana potions", "Consumables"],
  "Total deaths from other players": ["Killed by players", "Deaths"],
  "Resurrected by priests": ["Resurrected by priests", "Deaths"],
  "Resurrected by soulstones": ["Resurrected by soulstones", "Deaths"],
};
// Duplicates of counters above, left out.
const STAT_DROP = new Set(["Total deaths in 5-player dungeons", "Fish and other things caught", "World Honorable Kills",
  "World Killing Blows", "Total kills that grant experience or honor", "Total deaths from opposite faction",
  "Different creature types killed"]);
// Statistic names that are not counters (they name a "most" or an average) are skipped.
const NOT_A_COUNT = /\bmost\b|average|highest|skill$|known$|learned$|at maximum|factions/i;
const SKIP_SLOTS = new Set(["SHIRT", "TABARD"]);

const slugOf = (full) => full.trim().toLowerCase().replace(/\s+/g, "-");
const today = () => new Date().toISOString().slice(0, 10);
const name = (v) => (v && typeof v === "object" ? v.name ?? v[locale] ?? Object.values(v)[0] : v) ?? null;

let prev = { characters: [] };
try { prev = JSON.parse(await fs.readFile(OUT, "utf8")); } catch {}
const prevBySlug = Object.fromEntries((prev.characters || []).map((c) => [c.slug, c]));
const itemLevels = { ...(prev.itemLevels || {}) };
const itemIcons = { ...(prev.itemIcons || {}) };
// achievement id -> level it stands for ("Reach level 25 for the first time on a Mage"), 0 when not a level one
const achLevels = { ...(prev.achLevels || {}) };
// Spelunker achievements list every dungeon (classic and new Forever ones) with a completion count.
const SPELUNKER = [62031, 62032, 62033];
let spelunker = prev.spelunker && Object.keys(prev.spelunker).length === SPELUNKER.length ? prev.spelunker : null;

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

let token = null;
async function getUrl(url) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return { notFound: true };
  if (!res.ok) throw new Error(`${res.status} on ${url.replace(API, "")}`);
  return res.json();
}
const api = (path, ns = NAMESPACE) =>
  getUrl(`${API}${path}${path.includes("?") ? "&" : "?"}namespace=${ns}&locale=${locale}`);
const soft = (p) => p.catch((e) => { console.warn(`    (skipped: ${e.message})`); return {}; });

// Item level is not in the equipment response, so it is looked up once per item and cached.
async function itemLevel(entry) {
  const id = entry.item?.id;
  if (!id) return null;
  if (itemLevels[id] != null) return itemLevels[id];
  const tries = [];
  if (entry.item.key?.href) tries.push(`${entry.item.key.href}&locale=${locale}`);
  tries.push(`${API}/data/wow/item/${id}?namespace=static-classic1x-${region}&locale=${locale}`);
  for (const url of tries) {
    try {
      const it = await getUrl(url);
      if (!it.notFound && typeof it.level === "number") return (itemLevels[id] = it.level);
    } catch {}
  }
  return null;
}

// Item icons come from the media endpoint linked in the equipment response; cached by item id.
async function itemIcon(entry) {
  const id = entry.item?.id;
  if (!id) return null;
  if (itemIcons[id]) return itemIcons[id];
  const urls = [];
  if (entry.media?.key?.href) urls.push(`${entry.media.key.href}&locale=${locale}`);
  urls.push(`${API}/data/wow/media/item/${id}?namespace=static-classic1x-${region}&locale=${locale}`);
  for (const url of urls) {
    try {
      const m = await getUrl(url);
      const icon = (m.assets || []).find((a) => a.key === "icon")?.value;
      if (icon) return (itemIcons[id] = icon);
    } catch {}
  }
  return null;
}

async function loadSpelunker() {
  if (spelunker) return;
  const out = {};
  for (const id of SPELUNKER) {
    try {
      const a = await api(`/data/wow/achievement/${id}`, `static-forever-${region}`);
      if (a.notFound) return;
      out[id] = { name: a.name, criteria: (a.criteria?.child_criteria || []).map((c) => ({ id: c.id, name: c.description })) };
    } catch { return; }
  }
  spelunker = out;
}
// Dungeons from the Spelunker achievements, with boss names from the kill statistics where they exist.
function dungeonsFromAchievements(ach, bossList) {
  if (!spelunker || !ach?.achievements) return null;
  const prog = {};
  for (const a of ach.achievements) for (const c of a.criteria?.child_criteria || []) prog[c.id] = c.amount || (c.is_completed ? 1 : 0);
  const bosses = Object.fromEntries((bossList || []).map((d) => [d.name, d.bosses]));
  const list = [], tiers = [];
  for (const id of SPELUNKER) {
    const t = spelunker[id]; if (!t) continue;
    let done = 0;
    for (const c of t.criteria) {
      const n = prog[c.id] || 0;
      if (!n) continue;
      done++;
      const names = c.name.split(/ or /);
      const match = names.find((x) => bosses[x]);
      list.push({ name: match || c.name, kills: n, bosses: match ? bosses[match] : [], tier: t.name });
    }
    tiers.push({ name: t.name, done, total: t.criteria.length });
  }
  // anything the kill statistics know that the achievements do not (should not happen, kept to be safe)
  for (const d of bossList || []) if (!list.some((x) => x.name === d.name || x.name.split(/ or /).includes(d.name))) list.push(d);
  return { list: list.sort((a, b) => b.kills - a.kills), tiers };
}

// Dungeon boss kills, grouped by dungeon, from the "Boss Kills" statistics ("Bazzalan kills (Ragefire Chasm)").
function dungeonKills(body) {
  const out = {};
  for (const c of body.categories || []) for (const sub of c.sub_categories || []) {
    if (!/boss kills/i.test(sub.name)) continue;
    for (const st of sub.statistics || []) {
      const m = /^(.*?) kills \((.*)\)$/.exec(st.name || "");
      if (!m || !st.quantity) continue;
      (out[m[2]] ??= []).push({ boss: m[1], kills: st.quantity });
    }
  }
  return Object.entries(out).map(([name, bosses]) => ({ name, bosses, kills: bosses.reduce((a, b) => a + b.kills, 0) }))
    .sort((a, b) => b.kills - a.kills);
}

// Character sheet (health, mana, attributes, melee, spell, defence) from /statistics.
const eff = (x) => (x && typeof x === "object" ? x.effective ?? x.value ?? null : x ?? null);
const r1 = (x) => (typeof x === "number" ? Math.round(x * 10) / 10 : null);
function characterSheet(b) {
  const attr = (k) => (b[k] ? { base: b[k].base ?? null, value: b[k].effective ?? null } : null);
  return {
    health: b.health ?? null, power: b.power ?? null, powerType: name(b.power_type),
    strength: attr("strength"), agility: attr("agility"), stamina: attr("stamina"), intellect: attr("intellect"), spirit: attr("spirit"),
    attackPower: b.attack_power ?? null, mhMin: r1(b.main_hand_damage_min), mhMax: r1(b.main_hand_damage_max),
    mhSpeed: r1(b.main_hand_speed), mhDps: r1(b.main_hand_dps), meleeCrit: r1(eff(b.melee_crit)), meleeHit: r1(eff(b.melee_hit)),
    rangedAttackPower: b.ranged_attack_power ?? null, rangedCrit: r1(eff(b.ranged_crit)),
    spellPower: b.spell_power ?? null, healing: b.spell_healing ?? null, spellCrit: r1(eff(b.spell_crit)), spellHit: r1(eff(b.spell_hit)),
    manaRegen: b.mana_regen ?? null,
    armor: eff(b.armor), defense: eff(b.defense), dodge: r1(eff(b.dodge)), parry: r1(eff(b.parry)), block: r1(eff(b.block)),
    res: { Fire: eff(b.fire_resistance), Frost: eff(b.frost_resistance), Nature: eff(b.nature_resistance), Shadow: eff(b.shadow_resistance), Arcane: eff(b.arcane_resistance) },
  };
}
// The same numbers, as comparable statistics in an "Attributes" group.
function sheetStats(sh) {
  if (!sh) return {};
  const out = {}, put = (label, v) => { if (typeof v === "number") out[label] = { v, g: "Attributes" }; };
  put("Health", sh.health);
  if (sh.powerType === "Mana") put("Mana", sh.power);
  put("Strength", sh.strength?.value); put("Agility", sh.agility?.value); put("Stamina", sh.stamina?.value);
  put("Intellect", sh.intellect?.value); put("Spirit", sh.spirit?.value);
  put("Armor", sh.armor); put("Attack power", sh.attackPower);
  if (sh.spellPower) put("Spell power", sh.spellPower);
  return out;
}

// Level milestones with exact times, from class achievements such as "Novice Mage" (reach level 25).
async function levelMilestones(ach, cls) {
  const out = [];
  if (!ach?.achievements || !cls) return out;
  for (const a of ach.achievements) {
    const nm = a.achievement?.name || "";
    if (!a.completed_timestamp || !nm.endsWith(" " + cls)) continue;
    const id = a.achievement?.id ?? a.id;
    if (achLevels[id] == null) {
      try {
        const def = await api(`/data/wow/achievement/${id}`, `static-forever-${region}`);
        const m = /reach level (\d+)/i.exec(def.description || "");
        achLevels[id] = m ? Number(m[1]) : 0;
      } catch { continue; }
    }
    if (achLevels[id]) out.push({ t: a.completed_timestamp, level: achLevels[id], name: nm });
  }
  return out.sort((a, b) => a.t - b.t);
}
// Earliest "last updated" time among the statistics: the character was certainly playing by then.
function firstSeen(stats) {
  let min = null;
  for (const c of stats.categories || []) for (const sc of [c, ...(c.sub_categories || [])])
    for (const x of sc.statistics || []) if (x.last_updated_timestamp && (!min || x.last_updated_timestamp < min)) min = x.last_updated_timestamp;
  return min;
}

function flattenStats(body) {
  const out = {};
  const walk = (cat, group) => {
    for (const s of cat.statistics || []) {
      if (typeof s.quantity !== "number" || NOT_A_COUNT.test(s.name) || STAT_DROP.has(s.name)) continue;
      const [label, g] = STAT_PICK[s.name] || [s.name, group];
      out[label] = { v: s.quantity, g };
    }
    for (const sub of cat.sub_categories || []) walk(sub, group);
  };
  for (const c of body.categories || []) walk(c, "Other");
  // Boss kills are listed one per boss; add them up.
  let bosses = 0;
  for (const c of body.categories || []) for (const sub of c.sub_categories || [])
    if (/boss kills/i.test(sub.name)) for (const s of sub.statistics || []) bosses += s.quantity || 0;
  for (const k of Object.keys(out)) if (/ kills \(/.test(k)) delete out[k];
  if (bosses) out["Dungeon bosses killed"] = { v: bosses, g: "Dungeons" };
  return out;
}

// Level + progress into the level, timed at the last logout; one point per change.
function addTrack(track = [], rec) {
  const lv = Math.round((rec.level + (rec.xpMax ? Math.min(1, (rec.xp || 0) / rec.xpMax) : 0)) * 1000) / 1000;
  const t = rec.lastLogin || Date.now();
  const last = track[track.length - 1];
  if (last && (last.lv === lv || t <= last.t)) return track;
  return [...track, { t, lv }].slice(-1500);
}

function addHistory(history = [], level) {
  const h = history.slice();
  const last = h[h.length - 1];
  if (!last || last.level !== level) h.push({ d: today(), level });
  return h.slice(-120);
}

async function fetchOne(full) {
  const slug = slugOf(full);
  const old = prevBySlug[slug] || { slug, name: full };
  const base = `/profile/wow/character/${encodeURIComponent(slug)}`;
  try {
    const p = await api(base);
    if (p.notFound) {
      console.warn(`  ${full}: 404 from Blizzard, keeping last known data`);
      return { ...old, status: "not_found" };
    }
    const [media, equip, specs, profs, stats, pvp, reps, sheetRaw, ach] = await Promise.all([
      soft(api(`${base}/character-media`)),
      soft(api(`${base}/equipment`)),
      soft(api(`${base}/specializations`)),
      soft(api(`${base}/professions`)),
      soft(api(`${base}/achievements/statistics`)),
      soft(api(`${base}/pvp-summary`)),
      soft(api(`${base}/reputations`)),
      soft(api(`${base}/statistics`)),
      soft(api(`${base}/achievements`)),
    ]);
    const bossDungeons = stats.categories ? dungeonKills(stats) : null;
    const milestones = await levelMilestones(ach, name(p.character_class));
    const fromAch = dungeonsFromAchievements(ach, bossDungeons);
    const sheet = sheetRaw.health != null ? characterSheet(sheetRaw) : old.sheet ?? null;

    // Average item level of equipped gear (shirt and tabard left out).
    let ilvl = old.ilvl ?? null, gear = old.gear ?? [];
    if (equip.equipped_items) {
      const lv = [];
      gear = [];
      for (const e of equip.equipped_items) {
        const level = await itemLevel(e);
        if (!SKIP_SLOTS.has(e.slot?.type)) lv.push(level);
        gear.push({
          slot: e.slot?.type, slotName: name(e.slot), name: e.name ?? name(e.item), quality: e.quality?.type ?? null,
          ilvl: level, icon: await itemIcon(e), id: e.item?.id ?? null,
          type: [name(e.item_subclass), name(e.inventory_type)].filter(Boolean).join(" · "),
          armor: e.armor?.display?.display_string ?? (e.armor?.value ? `${e.armor.value} Armor` : null),
          // weapons: damage range, speed and damage per second, as the game shows them
          weapon: e.weapon ? { damage: e.weapon.damage?.display_string ?? null, speed: e.weapon.attack_speed?.display_string ?? null,
            dps: e.weapon.dps?.display_string ?? null } : null,
          stats: (e.stats || []).map((x) => x.display?.display_string).filter(Boolean),
          spells: (e.spells || []).map((x) => x.description).filter(Boolean),
          enchant: (e.enchantments || []).map((x) => x.display_string).filter(Boolean),
          req: e.requirements?.level?.value ?? null,
        });
      }
      const known = lv.filter((x) => typeof x === "number");
      if (known.length) ilvl = Math.round((known.reduce((a, b) => a + b, 0) / known.length) * 10) / 10;
    }

    // Spec = the talent tree with the most points in the active group.
    let spec = old.spec ?? null, talents = old.talents ?? null;
    const group = (specs.specialization_groups || []).find((g) => g.is_active) || specs.specialization_groups?.[0];
    if (group) {
      talents = group.specializations
        .map((s) => ({ name: name(s.specialization), points: (s.talents || []).reduce((a, t) => a + (t.talent_rank || 0), 0) }))
        .filter((t) => t.points > 0)
        .sort((a, b) => b.points - a.points);
      spec = talents[0]?.name ?? null;
    }

    let professions = old.professions ?? [];
    if (profs.primaries || profs.secondaries) {
      const map = (list, primary) => (list || []).map((x) => {
        const t = (x.tiers || []).slice(-1)[0] || x;
        return { name: name(x.profession), skill: t.skill_points ?? null, max: t.max_skill_points ?? null, primary };
      });
      professions = [...map(profs.primaries, true), ...map(profs.secondaries, false)];
    }

    const level = p.level ?? old.level;
    const rec = {
      slug,
      name: [p.name, p.surname].filter(Boolean).join(" ") || full,
      level,
      xp: p.experience ?? null,
      xpMax: XP_TO_NEXT[level] ?? null,
      race: name(p.race) ?? old.race,
      cls: name(p.character_class) ?? old.cls,
      spec, talents,
      guild: name(p.guild) ?? null,
      faction: name(p.faction) ?? old.faction ?? null,
      ruleset: name(p.ruleset) ?? null,
      ilvl,
      hk: pvp.honorable_kills ?? old.hk ?? null,
      achievements: p.achievement_points || null,
      lastLogin: p.last_login_timestamp ?? null,
      avatar: (media.assets || []).find((a) => a.key === "avatar")?.value || old.avatar || null,
      render: (media.assets || []).find((a) => a.key === "main-raw")?.value || old.render || null,
      gear,
      reps: reps.reputations
        ? reps.reputations.map((r) => ({ name: name(r.faction), standing: r.standing?.name ?? null, tier: r.standing?.tier ?? 0, value: r.standing?.value ?? 0, max: r.standing?.max ?? 0 }))
            .sort((a, b) => b.tier - a.tier || b.value / (b.max || 1) - a.value / (a.max || 1))
        : old.reps ?? [],
      dungeons: fromAch ? fromAch.list : bossDungeons ?? old.dungeons ?? [],
      dungeonSrc: fromAch ? "ach" : old.dungeonSrc ?? "stats",
      spelunker: fromAch ? fromAch.tiers : old.spelunker ?? [],
      professions,
      stats: { ...(stats.categories ? flattenStats(stats) : old.stats ?? {}), ...sheetStats(sheet) },
      sheet,
      status: "ok",
      fetched: new Date().toISOString(),
      history: addHistory(old.history, level),
      milestones: milestones.length ? milestones : old.milestones ?? [],
      firstSeen: (stats.categories && firstSeen(stats)) || old.firstSeen || null,
    };
    rec.track = addTrack(old.track, rec);
    console.log(`  ${rec.name}: level ${rec.level} ${rec.spec ?? ""} ${rec.cls ?? ""}, ilvl ${rec.ilvl ?? "?"}, ${Object.keys(rec.stats).length} stats`);
    return rec;
  } catch (e) {
    console.warn(`  ${full}: ${e.message}, keeping last known data`);
    return { ...old, status: "error" };
  }
}

function mockOne(full) {
  const slug = slugOf(full);
  const old = prevBySlug[slug] || { slug, name: full, level: 10 };
  const up = Math.random() < 0.4;
  const level = Math.min(60, (old.level || 10) + (up ? 1 : 0));
  const xpMax = XP_TO_NEXT[level] ?? null;
  return { ...old, level, xpMax, xp: xpMax ? Math.floor(Math.random() * xpMax) : null, status: "ok",
    fetched: new Date().toISOString(), history: addHistory(old.history, level) };
}

let source = "blizzard";
if (!MOCK) {
  token = await getToken();
  if (!token) {
    console.log("No BLIZZARD_CLIENT_ID / BLIZZARD_CLIENT_SECRET set: leaving data.json unchanged.");
    process.exit(0);
  }
} else source = "mock";

console.log(`Fetching ${cfg.characters.length} characters (${NAMESPACE})`);
if (!MOCK) await loadSpelunker();
const characters = [];
for (const full of cfg.characters) characters.push(MOCK ? mockOne(full) : await fetchOne(full));

const events = characters.flatMap((c) => chronicleEvents(prevBySlug[c.slug], c));
if (events.length) console.log(`Chronicle: ${events.length} new event(s)`);
const anyOk = characters.some((c) => c.status === "ok");
const data = {
  updated: anyOk ? new Date().toISOString() : prev.updated ?? null,
  source: anyOk ? source : prev.source ?? "none",
  region,
  characters,
  itemLevels,
  itemIcons,
  chronicle: mergeChronicle(prev.chronicle, events),
  spelunker: spelunker ?? undefined,
  achLevels,
};
await fs.writeFile(OUT, JSON.stringify(data, null, 1) + "\n");

// Did anything real change? (the refresh time and per-character fetch times do not count)
const strip = (d) => JSON.stringify({ ...d, updated: null, characters: (d.characters || []).map(({ fetched, ...c }) => c) });
const changed = strip(prev) !== strip(data);
console.log(changed ? "Data changed: will be saved to the repository." : "No change since the last saved data.");
if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
console.log(`Wrote ${OUT.pathname.split("/").slice(-2).join("/")} (${characters.filter((c) => c.status === "ok").length}/${characters.length} ok)`);
