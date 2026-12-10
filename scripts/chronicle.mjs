// Chronicle: compares a character's previous record with the new one and returns events.
// Event time is the character's last logout (Blizzard only updates a profile after logout),
// or the refresh time when that is not newer.

const STANDINGS = ["Hated", "Hostile", "Unfriendly", "Neutral", "Friendly", "Honored", "Revered", "Exalted"];
const GOOD_LOOT = new Set(["RARE", "EPIC", "LEGENDARY"]);
const PROF_STEP = 25; // a profession event every 25 skill points (and when the cap is reached)

export function chronicleEvents(old, rec, now = Date.now()) {
  if (!old || old.level == null || !rec || rec.status !== "ok") return [];
  const t = rec.lastLogin && rec.lastLogin > (old.lastLogin || 0) ? rec.lastLogin : now;
  const ev = [];
  const add = (type, data) => ev.push({ t, slug: rec.slug, type, ...data });

  // Level-ups (one event per new level).
  if (rec.level > old.level) for (let l = old.level + 1; l <= rec.level; l++) add("level", { level: l });

  // Dungeons: final-boss kill counts went up.
  // (skipped once when the source of the list changes, so old dungeons do not show up as new)
  if (Array.isArray(old.dungeons) && Array.isArray(rec.dungeons) && (old.dungeonSrc || "stats") === (rec.dungeonSrc || "stats")) {
    const before = Object.fromEntries(old.dungeons.map((d) => [d.name, d.kills]));
    for (const d of rec.dungeons) {
      const n = d.kills - (before[d.name] || 0);
      if (n > 0) add("dungeon", { name: d.name, n, total: d.kills, first: !before[d.name] });
    }
  }

  // Reputation: moved up a standing (e.g. Friendly -> Honored).
  if (Array.isArray(old.reps) && Array.isArray(rec.reps)) {
    const before = Object.fromEntries(old.reps.map((r) => [r.name, r.standing]));
    for (const r of rec.reps) {
      const a = STANDINGS.indexOf(before[r.name]), b = STANDINGS.indexOf(r.standing);
      if (before[r.name] && b > a && b >= 3) add("rep", { name: r.name, standing: r.standing });
    }
  }

  // New rare / epic gear (an item id that was not equipped before).
  if (Array.isArray(old.gear) && old.gear.length && Array.isArray(rec.gear)) {
    const had = new Set(old.gear.map((g) => g.id));
    for (const g of rec.gear)
      if (g.id && !had.has(g.id) && GOOD_LOOT.has(g.quality))
        add("item", { name: g.name, quality: g.quality, icon: g.icon || null, slot: g.slotName || g.slot, ilvl: g.ilvl ?? null,
          id: g.id, itype: g.type || null, armor: g.armor || null, weapon: g.weapon || null, stats: g.stats || [], spells: g.spells || [], enchant: g.enchant || [], req: g.req ?? null });
  }

  // Professions: learned, every 25 points, or reached the current cap.
  if (Array.isArray(old.professions) && Array.isArray(rec.professions)) {
    const before = Object.fromEntries(old.professions.map((p) => [p.name, p]));
    for (const p of rec.professions) {
      const o = before[p.name];
      if (!o) { if (old.professions.length) add("prof", { name: p.name, skill: p.skill, learned: true }); continue; }
      if (p.skill == null || o.skill == null || p.skill <= o.skill) continue;
      const capped = p.max && p.skill >= p.max && o.skill < p.max;
      const step = Math.floor(p.skill / PROF_STEP) > Math.floor(o.skill / PROF_STEP);
      if (capped || step) add("prof", { name: p.name, skill: p.skill, max: p.max ?? null, capped: !!capped });
    }
  }

  // Joined or changed guild.
  if (rec.guild && rec.guild !== old.guild && "guild" in old) add("guild", { name: rec.guild });

  return ev;
}

// Older item events stored the item's type under "type" and so lost their event type; repair them.
const EVENT_TYPES = new Set(["level", "dungeon", "rep", "item", "prof", "guild"]);
const fixEvent = (e) => (EVENT_TYPES.has(e.type) ? e : { ...e, type: "item", itype: e.itype ?? e.type ?? null });
export function mergeChronicle(prev = [], fresh = [], keep = 400) {
  return [...fresh, ...prev].map(fixEvent).sort((a, b) => b.t - a.t).slice(0, keep);
}
