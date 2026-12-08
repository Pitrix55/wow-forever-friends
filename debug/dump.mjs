import fs from "node:fs/promises";
const { BLIZZARD_CLIENT_ID: id, BLIZZARD_CLIENT_SECRET: secret } = process.env;
const t = await fetch("https://oauth.battle.net/token", { method: "POST", headers: { Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=client_credentials" });
const token = (await t.json()).access_token;
const get = async (path, ns) => { const u = `https://eu.api.blizzard.com${path}${path.includes("?") ? "&" : "?"}namespace=${ns}&locale=en_GB`; const r = await fetch(u, { headers: { Authorization: `Bearer ${token}` } }); let b; try { b = await r.json(); } catch { b = null; } return { status: r.status, body: b }; };
await fs.mkdir("out", { recursive: true });
const P = "profile-forever-eu";
for (const slug of ["happy-todothat", "pitrix-ashmaker"]) {
  const o = {};
  for (const sub of ["", "/equipment", "/specializations", "/professions", "/achievements/statistics", "/pvp-summary", "/achievements", "/status"]) o[sub || "profile"] = await get(`/profile/wow/character/${slug}${sub}`, P);
  const item = o["/equipment"].body?.equipped_items?.[0]?.item?.id;
  if (item) for (const ns of ["static-forever-eu", "static-classic1x-eu"]) o["item " + ns] = await get(`/data/wow/item/${item}`, ns);
  await fs.writeFile(`out/${slug}.json`, JSON.stringify(o, null, 1));
}
o2: { const r = await get("/data/wow/region/index", "dynamic-forever-eu"); await fs.writeFile("out/region.json", JSON.stringify(r, null, 1)); }
console.log("done");
