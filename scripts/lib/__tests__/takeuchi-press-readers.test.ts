// npx tsx scripts/lib/__tests__/takeuchi-press-readers.test.ts
// 2026-12-25 1時 作業員W2（#1682 段1・統括役の点検 1「押した AIX の数の水増し」）: 竹内さんの記録（takeuchi_records）の押した AIX（pressed_aix）を
//   番・押しの数として読むコードは、AIX の送信の2通目以降（messages 由来の aix_unknown）を落とす関所 scripts/lib/full-record-turns.dedupePressedAix を通す。
//   取り込み（second-takeuchi-records.sendRecord）は通ごとに1行を作る形のまま（12/25 本番: messages 由来 2,151 のうち 2,150 が同じ会話の ±10分に種類つきの行を持つ）。
//   新しい読み手が関所なしで pressed_aix を読み始めたら、この試験が止める（自己点検）。関所が要らない読み手は EXEMPT に理由つきで書く
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(__dirname, "..", "..", "..");
const DIRS = ["scripts", "app/lib", "app/api"];
/** 関所が要らない読み手（理由つき） */
export const EXEMPT: Record<string, string> = {
  "app/lib/second-takeuchi-records.ts": "書く側（行を作る）",
  "app/lib/second-takeuchi-import-server.ts": "書く側（取り込み・二重の印 also_in を足す）",
  "app/lib/second-takeuchi-coverage.ts": "元の数＝入った数の確かめ（通の数で数えるのが正しい）",
  "app/api/migrate-schema/route.ts": "表の形（種類の名前の CHECK）",
  // 2026-12-27 統括役: 番は messages と aix_usage_logs の送った行（番に1つ）で切る（now-button-turns.nowButtonTurnsOf）・pressed_aix は通の文と行ごとの印に読むだけで押しの数に数えない
  "scripts/now-button-label.ts": "行ごとの印を書く側（押しは aix_usage_logs の送った行で番に1つ・pressed_aix は通の文と行の印だけ）",
};
/** 関所が無いと分かっていて、持ち主に知らせた読み手（直ったら外す） */
export const KNOWN_GAPS: Record<string, string> = {
  "scripts/thought-problem-seeds.ts": "#1624（W1）: 種の正解の候補（sends）が押し1回に「1＋通の数」・場面は押した AIX の種類から作った行を含む（12/25 統括役に知らせた）",
};

/** 1つのファイルの判定（純）: pressed_aix と takeuchi_records の両方を書くコードは、関所の名前を含むか・EXEMPT／KNOWN_GAPS にあるか */
export function readerVerdict(path: string, text: string): "not_reader" | "gated" | "exempt" | "known_gap" | "missing_gate" {
  if (!/pressed_aix/.test(text) || !/takeuchi_records/.test(text)) return "not_reader";
  if (EXEMPT[path]) return "exempt";
  if (/dedupePressedAix/.test(text)) return "gated";
  if (KNOWN_GAPS[path]) return "known_gap";
  return "missing_gate";
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|cjs|mjs|js)$/.test(name) && st.size < 2_000_000) out.push(p);
  }
}

let ok = 0;
const t = (name: string, f: () => void) => { f(); ok++; console.log("ok", name); };

t("判定の自己点検: 関所なしで pressed_aix を読む＝止める・関所を通す＝通す・片方だけの語は読み手でない", () => {
  assert.equal(readerVerdict("scripts/x.ts", `sb.from("takeuchi_records").select("kind").in("kind", ["pressed_aix"])`), "missing_gate");
  assert.equal(readerVerdict("scripts/x.ts", `sb.from("takeuchi_records").in("kind", ["pressed_aix"]); const d = dedupePressedAix(rows);`), "gated");
  assert.equal(readerVerdict("scripts/x.ts", `kind: "pressed_aix"`), "not_reader");
  assert.equal(readerVerdict("app/lib/second-takeuchi-coverage.ts", `takeuchi_records pressed_aix`), "exempt");
});

t("今のコード: takeuchi_records の pressed_aix を読むファイルは全部、関所を通すか理由つきで外してある", () => {
  const files: string[] = [];
  for (const d of DIRS) walk(join(ROOT, d), files);
  assert.ok(files.length > 500, `読んだファイル ${files.length}（置き場を読めていない）`);
  const seen = new Map<string, string>();
  const bad: string[] = [];
  for (const p of files) {
    const rel = relative(ROOT, p).replace(/\\/g, "/");
    const v = readerVerdict(rel, readFileSync(p, "utf8"));
    if (v === "not_reader") continue;
    seen.set(rel, v);
    if (v === "missing_gate") bad.push(rel);
  }
  assert.deepEqual(bad, [], `関所（dedupePressedAix）なしで押した AIX を読むファイル: ${bad.join("・")}＝AIX の送信の2通目以降まで1回の押しとして数える`);
  assert.equal(seen.get("scripts/full-record-turns.ts"), "gated", "全部の記録の番の表は関所を通す");
  for (const k of [...Object.keys(EXEMPT), ...Object.keys(KNOWN_GAPS)]) assert.ok(seen.has(k), `外す名簿の ${k} はもう pressed_aix を読んでいない＝名簿から外す`);
  console.log(`   読み手 ${seen.size}: ${[...seen].map(([k, v]) => `${k.split("/").pop()} ${v}`).join("・")}`);
});

console.log(`\ntakeuchi-press-readers ok ${ok}`);
