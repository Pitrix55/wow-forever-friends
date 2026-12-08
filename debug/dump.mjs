import fs from "node:fs/promises";
const { BLIZZARD_CLIENT_ID: id, BLIZZARD_CLIENT_SECRET: secret } = process.env;
const t = await fetch("https://oauth.battle.net/token", { method: "POST", headers: { Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=client_credentials" });
const token = (await t.json()).access_token;
const getU = async (u) => { const r = await fetch(u, { headers: { Authorization: `Bearer ${token}` } }); let b; try { b = await r.json(); } catch { b = null; } return { status: r.status, body: b }; };
const g = (p, ns) => getU(`https://eu.api.blizzard.com${p}${p.includes("?") ? "&" : "?"}namespace=${ns}&locale=en_GB`);
await fs.mkdir("out", { recursive: true });
const o = {};
for (const ns of ["static-forever-eu", "static-classic1x-eu"]) {
  o[ns + ":index"] = await g("/data/wow/journal-instance/index", ns);
  const inst = o[ns + ":index"].body?.instances || [];
  o[ns + ":first"] = inst.length ? await g(`/data/wow/journal-instance/${inst[0].id}`, ns) : null;
  o[ns + ":media"] = inst.length ? await g(`/data/wow/media/journal-instance/${inst[0].id}`, ns) : null;
}
// achievement criteria: any timestamps?
const a = await g("/profile/wow/character/happy-todothat/achievements", "profile-forever-eu");
o.spel = (a.body?.achievements || []).filter((x) => /Spelunker/.test(x.achievement?.name || ""));
o.critCheck = await g("/profile/wow/character/happy-todothat/achievements/statistics", "profile-forever-eu");
await fs.writeFile("out/jr.json", JSON.stringify(o));
console.log("done");
