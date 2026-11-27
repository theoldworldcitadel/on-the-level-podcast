# Episode auto-update (added 2026-11-26)

- `episodes.json` is the episode list. `.github/workflows/update-episodes.yml` runs hourly (at :17 UTC) and on demand,
  runs `scripts/update-episodes.mjs`, and commits + republishes GitHub Pages only when a new episode appears.
- The app loads `episodes.json` fresh on every open (network-first in the service worker), merges it with the
  built-in list in `index.html`, and also checks the YouTube feed live through rss2json as a backup.

## Past mistakes this guards against
1. Hard-coded episode list only: new episodes never appeared until someone edited `index.html` (Ep 35 and 36 were missing).
2. Service worker cached the old page/list on phones (fixed in SW v3; episodes.json is network-first too).
3. Runtime feed relied only on free third-party proxies (rss2json, allorigins); allorigins was down (HTTP 522), so
   a phone could see "no new episodes".
4. Video IDs were not validated: links, pasted URLs or partial IDs could be saved to the phone forever and open a
   broken YouTube link. Now only 11-character IDs are accepted, saved lists are cleaned on load, and new IDs must
   pass YouTube oEmbed.

## Rules for any future change
- Never delete or overwrite an existing episode; only add new IDs (deduped by ID).
- Empty, failed, or wrong-channel feed = no change.
- Store the 11-character video ID only, never a URL. Thumbnails are built from the ID.
- Bump `CACHE_NAME` in `sw.js` when the app shell changes (the script does it automatically on new episodes).
- Untitled-number uploads keep YouTube's own title; numbering is only taken from the title (Ep 35 was labeled by hand).
