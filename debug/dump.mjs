import fs from "node:fs/promises";
const { BLIZZARD_CLIENT_ID: id, BLIZZARD_CLIENT_SECRET: secret } = process.env;
const t = await fetch("https://oauth.battle.net/token", { method: "POST", headers: { Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=client_credentials" });
const token = (await t.json()).access_token;
const getU = async (u) => { const r = await fetch(u, { headers: { Authorization: `Bearer ${token}` } }); let b; try { b = await r.json(); } catch { b = null; } return { status: r.status, body: b }; };
await fs.mkdir("out", { recursive: true });
const o = {};
for (const ns of ["static-forever-eu", "static-classic1x-eu"]) for (const nm of ["Bazzalan", "Relic Guardian", "Aku'mai", "Mutanus the Devourer"]) {
  const s = await getU(`https://eu.api.blizzard.com/data/wow/search/creature?namespace=${ns}&locale=en_GB&name.en_GB=${encodeURIComponent(nm)}&_pageSize=3`);
  const r = s.body?.results?.[0]?.data;
  const disp = r?.creature_displays?.[0]?.id;
  const media = disp ? await getU(`https://eu.api.blizzard.com/data/wow/media/creature-display/${disp}?namespace=${ns}&locale=en_GB`) : null;
  o[ns + ":" + nm] = { status: s.status, count: s.body?.results?.length, name: r?.name, id: r?.id, disp, media: media?.body };
}
await fs.writeFile("out/cr.json", JSON.stringify(o, null, 1));
console.log("done");
