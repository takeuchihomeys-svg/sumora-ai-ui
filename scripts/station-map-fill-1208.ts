// scripts/station-map-fill-1208.ts — 駅の表（station_map）の穴を埋める（作業員D・2026-12-08・統括役の頼み・A の調べから）
//
// 決まり（統括役 12/08）: 前と後の一覧を残す・行は消さない・新しい列は作らない・source に印・分からない物は空のまま一覧に（竹内さん／Cursor 向け）
//   ① 路線（realpro_lines）がある行で、ITANDI／REINS の路線が空 → 静的な表（app/lib/station-line-maps.ts＝拡張の popup-maps.js の写し）から埋める。
//      表に無い路線は埋めない（unmapped に出す）。今の値は上書きしない
//   ② 路線が空の行で、token が line_stations の駅名と完全一致 → line_stations の路線で埋め、confidence 90・source line_stations:1208（元の source は一覧に残す）。
//      source が unknown／town:／typo:／not_station の行は触らない
//   ③ line_stations にあって station_map に無い駅 → 行を足す（confidence 90・source line_stations:1208）。正式名の鍵（normStation）が同じ token が既にあれば足さない（言い方の違い・一覧に出す）
//   ④ 駅でない語が駅の行になっている物（A の調べ: 大阪府・長田区・茨城）→ source not_station・confidence 0（行は残す）
//   ⑤ 確かさ 90 未満の行で、line_stations の路線が全部その行のリアプロの路線にある → confidence 90・source line_stations:1208（元は一覧に）
// 使い方: npx tsx --env-file=.env.local scripts/station-map-fill-1208.ts            （既定 --dry: 一覧を scripts/data/station-map-fill-1208.json に書くだけ）
//         npx tsx --env-file=.env.local scripts/station-map-fill-1208.ts --write    （DB に書く）
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { mapRealproToItandi, mapRealproToReins } from "../app/lib/station-line-maps";
import { normStation } from "../app/lib/osaka-geo";

const write = process.argv.includes("--write");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が無い（--env-file で渡す）"); process.exit(1); }
const db = createClient(url, key);
const MARK = "line_stations:1208";
const NOT_STATION = ["大阪府", "長田区", "茨城"];
// line_stations 自体が怪しい駅は足さない（京阪交野線に JR 片町線の河内磐船・津田・藤阪・長尾が混ざり、河内森が抜けている・12/08 の目の確かめ）
const SUSPECT_LS = new Set(["津田", "河内磐船", "藤阪", "長尾"]);

type Row = { token: string; ward: string | null; realpro_lines: string[] | null; itandi_lines: string[] | null; reins_line: string | null; source: string | null; confidence: number | null };
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const skipSource = (s: string | null) => !s || s === "unknown" || s.startsWith("town:") || s.startsWith("typo:") || s === "not_station";

async function main() {
  const rows: Row[] = [];
  for (let p = 0; p < 5; p++) {
    const { data, error } = await db.from("station_map").select("token, ward, realpro_lines, itandi_lines, reins_line, source, confidence").range(p * 1000, p * 1000 + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  const lsRows: Array<{ line_name: string; station_name: string }> = [];
  for (let p = 0; p < 5; p++) {
    const { data, error } = await db.from("line_stations").select("line_name, station_name").range(p * 1000, p * 1000 + 999);
    if (error) throw new Error(error.message);
    lsRows.push(...((data ?? []) as typeof lsRows));
    if ((data ?? []).length < 1000) break;
  }
  const lsLines = new Map<string, string[]>();
  for (const r of lsRows) { const xs = lsLines.get(r.station_name) ?? []; if (!xs.includes(r.line_name)) xs.push(r.line_name); lsLines.set(r.station_name, xs); }
  const byToken = new Map(rows.map((r) => [r.token, r]));
  const keyTokens = new Map<string, string[]>();
  for (const r of rows) { const k = normStation(r.token) || r.token; keyTokens.set(k, [...(keyTokens.get(k) ?? []), r.token]); }

  const updates: Array<{ token: string; kind: string; before: Partial<Row>; after: Partial<Row> }> = [];
  const inserts: Row[] = [];
  const unmapped: Array<{ token: string; site: "itandi" | "reins"; lines: string[] }> = [];
  const aliasSkipped: Array<{ station: string; existing: string[] }> = [];

  for (const r of rows) {
    const rp = arr(r.realpro_lines);
    if (NOT_STATION.includes(r.token) && r.source !== "not_station") {
      updates.push({ token: r.token, kind: "④駅でない語", before: { source: r.source, confidence: r.confidence }, after: { source: "not_station", confidence: 0 } });
      continue;
    }
    if (rp.length) {
      // ① 路線がある行の ITANDI／REINS の空き
      const after: Partial<Row> = {}, before: Partial<Row> = {};
      if (!arr(r.itandi_lines).length) {
        const m = mapRealproToItandi(rp);
        if (m.lines.length && !m.unmapped.length) { after.itandi_lines = m.lines; before.itandi_lines = r.itandi_lines; }
        else unmapped.push({ token: r.token, site: "itandi", lines: m.unmapped.length ? m.unmapped : rp });
      }
      if (!String(r.reins_line ?? "").trim()) {
        const m = mapRealproToReins(rp);
        if (m) { after.reins_line = m; before.reins_line = r.reins_line; } else unmapped.push({ token: r.token, site: "reins", lines: rp });
      }
      // ⑤ 確かさ 90 未満の行で、line_stations の路線が全部この行のリアプロの路線にある（同じ駅と確かめられる）→ confidence 90（元の source は一覧に）
      const lsl = lsLines.get(r.token);
      if (Number(r.confidence ?? 0) < 90 && !skipSource(r.source) && lsl && !SUSPECT_LS.has(r.token) && lsl.every((l) => rp.includes(l))
        // 同じ駅の別の書き方（なんば／難波・鶴ケ丘／鶴ヶ丘 等）で確かな行が既にある物は上げない（寄せの選び方が変わる）。JR の前置きの行は別の会社の駅と分けるため上げる（JR総持寺）
        && (r.token.startsWith("JR") || !(keyTokens.get(normStation(r.token) || r.token) ?? []).some((t) => t !== r.token && Number(byToken.get(t)?.confidence ?? 0) >= 90 && arr(byToken.get(t)?.realpro_lines).length > 0))) {
        before.source = r.source; before.confidence = r.confidence; after.source = MARK; after.confidence = 90;
      }
      if (Object.keys(after).length) updates.push({ token: r.token, kind: after.confidence === 90 ? "⑤確かさ（line_stations で確かめた）" : "①サイトの路線", before, after });
      continue;
    }
    // ② 路線が空の行
    if (skipSource(r.source)) continue;
    const ls = lsLines.get(r.token);
    if (!ls || SUSPECT_LS.has(r.token)) continue;
    const it = mapRealproToItandi(ls), re = mapRealproToReins(ls);
    if (it.unmapped.length) unmapped.push({ token: r.token, site: "itandi", lines: it.unmapped });
    if (!re) unmapped.push({ token: r.token, site: "reins", lines: ls });
    updates.push({ token: r.token, kind: "②路線の空き（line_stations）", before: { realpro_lines: r.realpro_lines, itandi_lines: r.itandi_lines, reins_line: r.reins_line, source: r.source, confidence: r.confidence },
      after: { realpro_lines: ls, itandi_lines: it.unmapped.length ? arr(r.itandi_lines) : it.lines, reins_line: re ?? r.reins_line, source: MARK, confidence: 90 } });
  }
  // ③ 表に無い駅
  for (const [st, ls] of lsLines) {
    if (byToken.has(st)) continue;
    if (SUSPECT_LS.has(st)) { aliasSkipped.push({ station: st, existing: ["line_stations が怪しい（京阪交野線に JR 片町線の駅）"] }); continue; }
    const k = normStation(st) || st;
    const ex = keyTokens.get(k);
    if (ex?.length) { aliasSkipped.push({ station: st, existing: ex }); continue; }
    const it = mapRealproToItandi(ls), re = mapRealproToReins(ls);
    if (it.unmapped.length) unmapped.push({ token: st, site: "itandi", lines: it.unmapped });
    if (!re) unmapped.push({ token: st, site: "reins", lines: ls });
    inserts.push({ token: st, ward: null, realpro_lines: ls, itandi_lines: it.unmapped.length ? [] : it.lines, reins_line: re, source: MARK, confidence: 90 });
  }

  const out = { at: new Date().toISOString(), mode: write ? "write" : "dry", counts: { updates: updates.length, inserts: inserts.length, unmapped: unmapped.length, aliasSkipped: aliasSkipped.length }, updates, inserts, unmapped, aliasSkipped };
  writeFileSync("scripts/data/station-map-fill-1208" + (process.argv.includes("--round2") ? "-r2" : "") + ".json", JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out.counts));
  const kinds = new Map<string, number>(); for (const u of updates) kinds.set(u.kind, (kinds.get(u.kind) ?? 0) + 1);
  console.log([...kinds].map(([k, n]) => `${k} ${n}`).join("・"));
  if (!write) { console.log("（--dry: 書いていない・一覧は scripts/data/station-map-fill-1208.json）"); return; }
  let ok = 0;
  for (const u of updates) { const { error } = await db.from("station_map").update(u.after).eq("token", u.token); if (error) console.error(u.token, error.message); else ok++; }
  if (inserts.length) { const { error } = await db.from("station_map").insert(inserts); if (error) console.error("insert", error.message); else ok += inserts.length; }
  console.log(`書いた: ${ok}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
