# Forever Friends Tracker

A small website that shows your friends' WoW Forever characters (level, class, spec, guild,
item level, achievements, last online, levels gained this week). It updates itself from the
Blizzard API every 30 minutes and is hosted free on GitHub Pages. No server needed.

```
characters.json              ← your friends list (edit this to add/remove people)
scripts/fetch.mjs            ← calls the Blizzard API, writes public/data.json
public/index.html            ← the website
public/data.json             ← the data (starts with an 8 Dec 2026 snapshot)
.github/workflows/update.yml ← runs the fetch every 30 min and publishes the site
```

## Setup (about 10 minutes)

1. **Get a Blizzard API key.** Sign in at https://develop.battle.net/access/clients,
   click *Create Client*, give it any name, leave the redirect URL empty, and save.
   Copy the **Client ID** and **Client Secret**.
2. **Put the project on GitHub.** Create a new repository (public is needed for free
   GitHub Pages), and upload all of these files, including the `.github` folder.
3. **Add the key as secrets.** In the repo: *Settings → Secrets and variables → Actions →
   New repository secret*. Add `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET`.
   Never put the secret in the code: it would be public.
4. **Turn on Pages.** *Settings → Pages → Source: GitHub Actions*.
5. **Run it.** *Actions → Update characters and deploy → Run workflow*. When it finishes,
   the site is at `https://<your-username>.github.io/<repo-name>/`.

After that it refreshes on its own every 30 minutes.

## Adding friends

Edit `characters.json` and add their full name (first name + surname), e.g. `"Anduin Wrynn"`.
For US characters, change `"region"` to `"us"` (one region per site).

## Running locally

```
BLIZZARD_CLIENT_ID=xxx BLIZZARD_CLIENT_SECRET=yyy node scripts/fetch.mjs
npx serve public        # or: python3 -m http.server -d public
```
`node scripts/fetch.mjs --mock` fakes some level-ups without calling Blizzard, to test the page.

## About the Blizzard API for WoW Forever

Blizzard hasn't documented a Forever API yet. What players found at launch, and what this
project uses:

- Namespace `profile-forever-eu` (or `-us`, `-kr`, `-tw`)
- `GET https://eu.api.blizzard.com/profile/wow/character/{first}-{surname}?namespace=profile-forever-eu`
- No realm in the URL: Forever characters are looked up by name + surname.

If Blizzard changes the namespace, set `BLIZZARD_NAMESPACE` or edit `scripts/fetch.mjs`.

Known quirks:
- A character only updates after they log out.
- Some players have seen 404s for characters that exist in the armory. When that happens the
  site keeps the last known numbers and shows a note on that card.
- Item level has at times been missing from Forever profile data; the card shows "–" then.
