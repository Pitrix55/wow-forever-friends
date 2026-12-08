import fs from "node:fs/promises";
const { BLIZZARD_CLIENT_ID: id, BLIZZARD_CLIENT_SECRET: secret } = process.env;
const t = await fetch("https://oauth.battle.net/token", { method: "POST", headers: { Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=client_credentials" });
const token = (await t.json()).access_token;
const getU = async (u) => { const r = await fetch(u, { headers: { Authorization: `Bearer ${token}` } }); let b; try { b = await r.json(); } catch { b = null; } return { status: r.status, body: b }; };
await fs.mkdir("out", { recursive: true });
const o = {};
for (const ns of ["static-1.60.1_70399-forever-eu", "static-forever-eu"])
  for (const id of [62031, 62032, 62033, 62034, 62030])
    o[ns + ":" + id] = await getU(`https://eu.api.blizzard.com/data/wow/achievement/${id}?namespace=${ns}&locale=en_GB`);
for (const s of ["pitrix-ashmaker", "rup-rechtik", "dadaron-khum", "boozik-spitnecoze", "happy-todothat"]) {
  const a = await getU(`https://eu.api.blizzard.com/profile/wow/character/${s}/achievements?namespace=profile-forever-eu&locale=en_GB`);
  o["ach:" + s] = (a.body?.achievements || []).filter((x) => /Spelunker/.test(x.achievement?.name || ""));
}
await fs.writeFile("out/spel.json", JSON.stringify(o));
console.log("done");
