import fs from "node:fs/promises";
const { BLIZZARD_CLIENT_ID: id, BLIZZARD_CLIENT_SECRET: secret } = process.env;
const t = await fetch("https://oauth.battle.net/token", { method: "POST", headers: { Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=client_credentials" });
const token = (await t.json()).access_token;
const getU = async (u) => { const r = await fetch(u, { headers: { Authorization: `Bearer ${token}` } }); let b; try { b = await r.json(); } catch { b = null; } return { status: r.status, body: b }; };
await fs.mkdir("out", { recursive: true });
const o = { chars: {}, defs: {} };
const want = new Set();
for (const s of ["pitrix-ashmaker", "boozik-spitnecoze", "rup-rechtik", "dadaron-khum", "happy-todothat"]) {
  const a = (await getU(`https://eu.api.blizzard.com/profile/wow/character/${s}/achievements?namespace=profile-forever-eu&locale=en_GB`)).body;
  o.chars[s] = (a.achievements || []).map((x) => ({ id: x.id, name: x.achievement?.name, done: x.completed_timestamp ?? null,
    crit: (x.criteria?.child_criteria || []).map((c) => ({ id: c.id, amount: c.amount, done: c.is_completed })) }));
  for (const x of o.chars[s]) if (/Novice|Journeyman|Experienced|Veteran|Expert|Seasoned|Level/i.test(x.name || "") && !/Spelunker|Leatherworker|Tailor|Smith|Alchemist|Engineer|Enchanter|Skinner|Miner|Herbalist|Cook|Fisher|Aid/i.test(x.name)) want.add(x.id);
  const st = (await getU(`https://eu.api.blizzard.com/profile/wow/character/${s}/achievements/statistics?namespace=profile-forever-eu&locale=en_GB`)).body;
  o.chars[s + ":statsTimes"] = [];
  for (const c of st.categories || []) for (const sc of [c, ...(c.sub_categories || [])]) for (const x of sc.statistics || []) o.chars[s + ":statsTimes"].push([x.name, x.quantity, x.last_updated_timestamp]);
}
for (const idd of want) o.defs[idd] = (await getU(`https://eu.api.blizzard.com/data/wow/achievement/${idd}?namespace=static-forever-eu&locale=en_GB`)).body;
await fs.writeFile("out/ach.json", JSON.stringify(o));
console.log("done", want.size);
