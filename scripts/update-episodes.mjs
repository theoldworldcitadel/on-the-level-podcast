#!/usr/bin/env node
// Pulls the On The Level Podcast YouTube RSS feed and adds any NEW episodes to episodes.json.
// Fail-safe rules (lessons from earlier episode-list breakages):
//  - Never remove, reorder or overwrite an existing episode. Only new video IDs are prepended.
//  - Any bad/empty/foreign feed => exit without touching episodes.json.
//  - Store only canonical 11-character YouTube video IDs (never pasted URLs), deduped by ID.
//  - Every new ID must pass YouTube oEmbed (public + embeddable) before it is added.
//  - Shorts are skipped (only when YouTube confirms it is a Short).
//  - When something changes, bump the service-worker cache so phones pick it up.
import { readFileSync, writeFileSync } from "node:fs";

const CHANNEL_ID = "UCmzoBHTbelmMzFjHf_uT65A";
const FEED = "https://www.youtube.com/feeds/videos.xml?channel_id=" + CHANNEL_ID;
const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const EP_FILE = new URL("../episodes.json", import.meta.url);
const SW_FILE = new URL("../sw.js", import.meta.url);

function decode(s) {
  return String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).trim();
}
function tag(block, name) {
  const m = block.match(new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">"));
  return m ? decode(m[1]) : "";
}
function guessCategory(title, desc) {
  const t = (title + " " + desc).toLowerCase();
  if (/templar|further light|prelude|empire|histor|washington|thanksgiving/.test(t)) return "historical";
  if (/myth bust|conspirac|happy new year|tradition, duty/.test(t)) return "discussion";
  return "interview";
}
function niceTitle(raw) {
  const m = raw.match(/episode\s*#?\s*(\d+)/i);
  let rest = raw.replace(/on the level podcast\.?/ig, " ").replace(/episode\s*#?\s*\d+\s*:?/ig, " ")
    .replace(/\s+/g, " ").replace(/^[\s.,:;-]+|[\s.,:;-]+$/g, "").trim();
  if (m) return "Episode " + m[1] + (rest ? ": " + rest : "");
  return rest || raw;
}
async function get(url, opts = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try { return await fetch(url, { ...opts, signal: ctl.signal, headers: { "user-agent": "otl-episode-bot/1.0" } }); }
  finally { clearTimeout(t); }
}
async function isEmbeddable(id) {
  const r = await get("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + id));
  return r.status === 200;
}
async function isShort(id) {
  try {
    const r = await get("https://www.youtube.com/shorts/" + id, { redirect: "manual" });
    return r.status === 200; // regular videos redirect (303) to /watch
  } catch { return false; }
}

async function main() {
  const existing = JSON.parse(readFileSync(EP_FILE, "utf8"));
  if (!Array.isArray(existing) || existing.length === 0) throw new Error("episodes.json unreadable or empty - refusing to run");
  const known = new Set(existing.map((e) => e.id));

  const res = await get(FEED);
  if (res.status !== 200) { console.log("Feed HTTP " + res.status + " - no changes."); return; }
  const xml = await res.text();
  if (!xml.includes("<yt:channelId>") || !xml.includes(CHANNEL_ID.slice(2))) { console.log("Feed is not the On The Level channel - no changes."); return; }
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1]);
  if (entries.length === 0) { console.log("Feed has no entries - no changes."); return; }

  const fresh = [];
  for (const e of entries) {
    const id = tag(e, "yt:videoId");
    if (!ID_RE.test(id)) { console.log("Skip malformed id: " + JSON.stringify(id)); continue; }
    if (tag(e, "yt:channelId") !== CHANNEL_ID) continue;
    if (known.has(id) || fresh.some((f) => f.id === id)) continue;
    if (!(await isEmbeddable(id))) { console.log("Skip " + id + ": not public/embeddable yet (oEmbed failed)"); continue; }
    if (await isShort(id)) { console.log("Skip " + id + ": YouTube Short"); continue; }
    const rawTitle = tag(e, "title") || "On The Level Podcast";
    const desc = tag(e, "media:description").replace(/\s+/g, " ");
    const published = tag(e, "published");
    const d = new Date(published);
    fresh.push({
      id,
      title: niceTitle(rawTitle),
      desc: desc ? (desc.length > 120 ? desc.slice(0, 117) + "..." : desc) : "On The Level Podcast",
      thumb: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg",
      date: isNaN(d) ? "" : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Chicago" }),
      published,
      category: guessCategory(rawTitle, desc)
    });
  }
  if (fresh.length === 0) { console.log("No new episodes (" + existing.length + " saved)."); return; }

  fresh.sort((a, b) => String(b.published).localeCompare(String(a.published)));
  const merged = fresh.concat(existing);
  if (merged.length < existing.length || new Set(merged.map((e) => e.id)).size !== merged.length) throw new Error("merge sanity check failed");
  writeFileSync(EP_FILE, JSON.stringify(merged, null, 1) + "\n");

  const sw = readFileSync(SW_FILE, "utf8");
  const bumped = sw.replace(/on-the-level-podcast-v(\d+)/, (_, n) => "on-the-level-podcast-v" + (+n + 1));
  writeFileSync(SW_FILE, bumped);
  console.log("Added: " + fresh.map((f) => f.id + " " + f.title).join(" | "));
}
main().catch((e) => { console.error(e.message || e); process.exit(1); });
