// scripts/build-route-record-snapshot.ts — 竹内さんの全部の記録（W2 の full-record）から、駅ごとの一手の数と結果の表
//   app/lib/route-record-snapshot.ts を作り直す（2026-12-27 作業員W1・#1759 柱4・LLM 0・DB 0・本文なし・会話 id も書かない）
//
// なぜ: 作戦の表の候補を2〜4つに絞る（STRATEGY_TABLE_LINE）・大きな地図の木の1行（SCENE_TREE_LINE）は、駅ごとの竹内さんの一手の数と
//   その後に内覧・申込へ進んだかを読む。竹内さん 12/24「4週間の縛りがボトルネック」＝地図・見込みは全部の記録（7/11〜）で（夜の木 scene-tree-*.json は 60日）。
//   本番のブレインは毎番ここを読む＝DB や exam-cache を読まない静的な表にする（after-decision-records.NEXT_LINE_TABLE と同じ形・数が変わったら作り直す）。
// 読む物: <dir>/turns.jsonl（scope=in の番・station・branch・act）と <dir>/turn-outcomes.jsonl（viewing14・apply30）。既定 <exam-cache>/full-record
// 数え: 駅の鍵＝分かれ道があれば「分:<分かれ道>」・無ければ駅（夜の木 scene-map-tree の1段目と同じ鍵）。
//   n＝その鍵の番・viewing＝14日の内に内覧・apply＝30日の内に申込（どちらも結果の分かる番だけ数える・分母は viewingN／applyN）。
//   acts＝その鍵の竹内さんの一手（act）ごとの [一手, 番, 30日の内に申込, 申込の分かる番]（番の多い順・2番以上・上位 10）
// 実行: npx tsx scripts/build-route-record-snapshot.ts [--dir=<full-record>] [--write]（--write が無ければ数を出すだけ）
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type Turn = { conv: string; n: number; at: string; scope?: string | null; station?: string | null; branch?: string | null; act?: string | null };
type Out = { conv: string; n: number; viewing14?: boolean | null; apply30?: boolean | null };
type Row = { n: number; viewing: number; viewingN: number; apply: number; applyN: number; acts: Map<string, { n: number; apply: number; applyN: number }> };

const dir = arg("dir", join(examCacheRoot(), "full-record"));
const raw = readFileSync(join(dir, "turns.jsonl"), "utf8");
const turns = raw.split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as Turn).filter((t) => t.scope === "in");
const outs = new Map(readFileSync(join(dir, "turn-outcomes.jsonl"), "utf8").split(/\r?\n/).filter(Boolean).map((l) => { const o = JSON.parse(l) as Out; return [`${o.conv}#${o.n}`, o] as const; }));
const rows = new Map<string, Row>();
let from = "", to = "";
for (const t of turns) {
  const key = t.branch ? `分:${t.branch}` : t.station ?? null;
  if (!key) continue;
  if (!from || t.at < from) from = t.at;
  if (!to || t.at > to) to = t.at;
  const o = outs.get(`${t.conv}#${t.n}`);
  const r = rows.get(key) ?? { n: 0, viewing: 0, viewingN: 0, apply: 0, applyN: 0, acts: new Map() };
  r.n++;
  if (o?.viewing14 != null) { r.viewingN++; if (o.viewing14) r.viewing++; }
  if (o?.apply30 != null) { r.applyN++; if (o.apply30) r.apply++; }
  if (t.act) {
    const a = r.acts.get(t.act) ?? { n: 0, apply: 0, applyN: 0 };
    a.n++;
    if (o?.apply30 != null) { a.applyN++; if (o.apply30) a.apply++; }
    r.acts.set(t.act, a);
  }
  rows.set(key, r);
}
const jst = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10);
const fp = createHash("sha256").update(raw).digest("hex").slice(0, 12);
const keys = [...rows.keys()].sort((a, b) => rows.get(b)!.n - rows.get(a)!.n || a.localeCompare(b));
const body = keys.map((k) => {
  const r = rows.get(k)!;
  const acts = [...r.acts].filter(([, a]) => a.n >= 2).sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])).slice(0, 10).map(([act, a]) => `[${JSON.stringify(act)}, ${a.n}, ${a.apply}, ${a.applyN}]`);
  return `  ${JSON.stringify(k)}: { n: ${r.n}, viewing: ${r.viewing}, viewingN: ${r.viewingN}, apply: ${r.apply}, applyN: ${r.applyN}, acts: [${acts.join(", ")}] },`;
});
console.log(`番 ${turns.length}（scope=in）・鍵 ${keys.length}・${jst(from)}〜${jst(to)}・元の指紋 ${fp}`);
for (const k of keys.slice(0, 8)) { const r = rows.get(k)!; console.log(`  ${k} n=${r.n} 内覧14 ${r.viewing}/${r.viewingN} 申込30 ${r.apply}/${r.applyN} 一手 ${r.acts.size}`); }
if (argv.includes("--write")) {
  const out = `// app/lib/route-record-snapshot.ts — 竹内さんの全部の記録の駅ごとの一手の数と結果（自動で作った表・手で直さない）
// 作り方: npx tsx scripts/build-route-record-snapshot.ts --write（元は W2 の full-record の turns.jsonl・turn-outcomes.jsonl・本文も会話 id も入れない）
// 読む所: app/lib/route-map-extras.ts（STRATEGY_TABLE_LINE の候補の並べ方・SCENE_TREE_LINE の1行・どちらも既定 off）
// 鍵＝分かれ道があれば「分:<分かれ道>」・無ければ駅。acts＝[一手, 番, 30日の内に申込, 申込の分かる番]（番の多い順）
export const ROUTE_RECORD_META = { from: ${JSON.stringify(jst(from))}, to: ${JSON.stringify(jst(to))}, turns: ${turns.length}, fingerprint: ${JSON.stringify(fp)} } as const;
export type RouteRecordAct = readonly [act: string, n: number, apply: number, applyN: number];
export type RouteRecordRow = { n: number; viewing: number; viewingN: number; apply: number; applyN: number; acts: readonly RouteRecordAct[] };
export const ROUTE_RECORD: Readonly<Record<string, RouteRecordRow>> = {
${body.join("\n")}
};
`;
  writeFileSync(join(process.cwd(), "app", "lib", "route-record-snapshot.ts"), out.replace(/\n/g, "\r\n"));
  console.log("書いた: app/lib/route-record-snapshot.ts");
}
