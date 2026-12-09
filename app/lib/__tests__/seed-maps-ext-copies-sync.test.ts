// app/lib/__tests__/seed-maps-ext-copies-sync.test.ts — サーバーの写し（seed-maps・osaka-transit-data・transitData）と拡張の写しが食い違わないか
// 実行: npx tsx app/lib/__tests__/seed-maps-ext-copies-sync.test.ts
//
// 2026-12-09 作業員C（統括役の頼み: cursor-ext 2.8.341 を main に合わせる時に「seed-maps・AUTO_RULES・osaka-transit の写しを揃える」）
//   拡張は Cursor の版をそのまま採る（Claude は拡張を編集しない）。サーバー側の写しを拡張の正本に揃え、ずれが再び入らないように止める。
//   見る物:
//   ① app/api/seed-maps/route.ts の STATION_WARD_MAP・STATION_LINE_MAP・NEIGHBORHOOD_WARD_MAP・LINE_STATION_ORDER
//      ＝ chrome-extension/popup-maps.js（正本）＝ chrome-extension/resolution-core.js（一括・自動の写し）
//   ② app/lib/osaka-transit-data.ts の EXT_* ＝ popup-maps.js（scripts/build-osaka-transit-data.ts の出力が古くないか）
//   ③ chrome-extension/osaka-transit.js の lines・groups ＝ サーバーの transitData()（osaka-geo から作り直していない時に止める）
//   AUTO_RULES（app/lib/auto-procedure-rules.ts ↔ page-script.js の _AXLX_RULES_DONE）は auto-procedure-rules.test.ts が見る。
// 直し方: ① 拡張を正本として seed-maps を揃える ②③ npx tsx scripts/build-osaka-transit-data.ts を流す（拡張の生成物は日付だけ変わるなら戻してよい）
import { readFileSync } from "fs";
import { join } from "path";
import vm from "vm";
import * as transitDataTs from "../osaka-transit-data";
import { transitData } from "../transit-route";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, extra = "") => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}\n      ${extra}`); } };

const root = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

/** 名前の直後の { ... } を評価して取り出す（const / var・型注釈あり可・文字列とコメントは飛ばす） */
function grab(src: string, name: string): Record<string, unknown> | null {
  const m = new RegExp(String.raw`(?:const|var|let)\s+${name}\b[^=]*=\s*\{`).exec(src);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let d = 0, inStr: string | null = null;
  for (let k = open; k < src.length; k++) {
    const ch = src[k];
    if (inStr) { if (ch === "\\") { k++; continue; } if (ch === inStr) inStr = null; continue; }
    if (ch === '"' || ch === "'" || ch === "`") { inStr = ch; continue; }
    if (ch === "/" && src[k + 1] === "/") { k = src.indexOf("\n", k); continue; }
    if (ch === "{") d++;
    else if (ch === "}") { d--; if (d === 0) return vm.runInNewContext("(" + src.slice(open, k + 1) + ")", {}) as Record<string, unknown>; }
  }
  return null;
}
function diffKeys(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = JSON.stringify(a[k]), y = JSON.stringify(b[k]);
    if (x !== y) out.push(`${k}: 左=${x ?? "(無し)"} 右=${y ?? "(無し)"}`);
  }
  return out;
}

const seed = read("app/api/seed-maps/route.ts");
const popup = read("chrome-extension/popup-maps.js");
const core = read("chrome-extension/resolution-core.js");

console.log("■ ① seed-maps の表 ＝ 拡張の正本（popup-maps）＝ resolution-core");
for (const n of ["STATION_WARD_MAP", "STATION_LINE_MAP", "NEIGHBORHOOD_WARD_MAP", "LINE_STATION_ORDER"]) {
  const s = grab(seed, n), p = grab(popup, n), c = grab(core, n);
  t(`${n} が3つとも読める`, !!s && !!p && !!c, `seed=${!!s} popup=${!!p} core=${!!c}`);
  if (!s || !p || !c) continue;
  const d1 = diffKeys(s, p), d2 = diffKeys(p, c);
  t(`${n}: seed-maps ＝ popup-maps（${Object.keys(s).length}件）`, d1.length === 0, d1.slice(0, 5).join(" / "));
  t(`${n}: popup-maps ＝ resolution-core`, d2.length === 0, d2.slice(0, 5).join(" / "));
}

console.log("■ ② osaka-transit-data.ts の EXT_* ＝ popup-maps");
const td = transitDataTs as unknown as Record<string, Record<string, unknown>>;
for (const n of ["STATION_WARD_MAP", "NEIGHBORHOOD_WARD_MAP", "MULTI_WARD_MAP", "ADJACENT_AREA_MAP", "LINE_ALIAS_MAP", "STATION_HUB_MAP", "LINE_STATION_ORDER"]) {
  const p = grab(popup, n);
  const s = td[`EXT_${n}`];
  t(`EXT_${n} が読める`, !!p && !!s);
  if (!p || !s) continue;
  const d = diffKeys(s, p);
  t(`EXT_${n} ＝ popup-maps の ${n}`, d.length === 0, d.slice(0, 5).join(" / "));
}

console.log("■ ③ 拡張の osaka-transit.js ＝ サーバーの transitData()");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ext = require(join(root, "chrome-extension/osaka-transit.js")) as { lines: Record<string, string[]>; groups: unknown };
const data = transitData() as unknown as { lines: Record<string, string[]>; groups: unknown };
const dl = diffKeys(data.lines as Record<string, unknown>, ext.lines as Record<string, unknown>);
t(`lines が同じ（${Object.keys(data.lines).length}路線）`, dl.length === 0, dl.slice(0, 5).join(" / "));
t("groups が同じ", JSON.stringify(data.groups) === JSON.stringify(ext.groups));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
