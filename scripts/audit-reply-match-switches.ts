// scripts/audit-reply-match-switches.ts — 返信の一致の物差しのスイッチを、本番の番で並べて数える（読むだけ・LLM 0・DB は書かない）
//
// 2026-12-23 作業員W1（統括役の頼み）: 物差しのスイッチ（記録だけ）を明朝 竹内さんに古い数字と新しい数字を並べて見せ、試験なしでまとめて on にするかを決める。
///   列＝古い数え方／BURST_ROUTE だけ／BURST_ROUTE＋AIX_BY_TEXT／3本全部／4本全部（＋AIX_BY_TEXT_KINDS・12/24 W1 が並べた）／5本（＋AIX_SAME_TEXT）／6本全部（＋AIX_ESTIMATE_BY_TEXT・12/24 W1）（計算は scripts/lib/reply-match-columns.ts・1つの番の分け方は reply-match-daily.classifyTurn）
//   出す物: 全体・竹内さんの番の 判断の一致と返信の一致／外れの元と粗い型／人が付けた型の字ごと／BURST_ROUTE と LATER_AIX の重なり／古い→3本の移り（行の id）
//   --w2=<realmiss-table.ts の道> を付けると、本物の外れの表の作り（W2）を同じ番に当て、W1 の物差しと答えが違う番を行の id で並べる
//   全件読みなので営業時間（JST 9〜22時）は回さない。お客様の文・名前は出さない（行の id・会話の頭8字・場面だけ）。
// 2026-12-25 W1（統括役 12/25 19:36・竹内さんの決め c932b191「AIX の一致は今のまま全部外れ」との食い違い）: reply_match_28d と同じ28日の窓（--main-day＝主の日・既定は JST の前の日＝self-improve と同じ）で
//   (A) classifyTurn の4列（全部 off／今の本番／KINDS だけ off／SAME_TEXT だけ off）の判断の一致・返信の一致と、答えが変わる番の id
//   (B) 朝の 90% の数（見張りの判定 same／same_meaning の割合・スイッチを読まない）の今・揃え1（押さずに手打ちの一致を外れ）・揃え2（＋押した側も外れ）と、外れに変わる番の id
//   を竹内さん・全体で出す（計算は reply-match-columns.c932Report・保存の reply_match_28d と日ごとの reply_match を並べる＝軽い読み 60行まで）。窓の初めまで読む（--days が短くても）
// 実行: npx tsx --env-file=.env.local scripts/audit-reply-match-switches.ts [--days=30] [--types=scripts/brain-exam/realmiss-types-1202-1219.json] [--w2=scripts/lib/realmiss-table.ts] [--out=<json>]
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { classifyTurn, replyMatchMeasuresOn, type WatchTurn, type TurnClass } from "./lib/reply-match-daily";
import { replyCompletionFrom } from "./lib/owner-model-metrics";
import { burstRouteOf } from "./lib/reply-match-burst-route";
import { COLUMNS, MAIN_COLUMNS, classifyWith, catOf, catKey, tallyCol, overlapOf, byHumanType, transitions, c932Report, jstDayOf, type Cat, type ColumnKey, type ColTally, type C932Stored } from "./lib/reply-match-columns";
import { isTestConversation, isNoLineTestConversation } from "../app/lib/test-conversations";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const days = Number(arg("days") ?? 30);
const jstHour = () => new Date(Date.now() + 9 * 3_600_000).getUTCHours();
type Row = WatchTurn & { id: number };
const NOW = Date.now();
/** 2026-12-25 W1（c932）: 主の日（reply_match_28d の day・既定は JST の前の日＝self-improve の mainLag 1）と窓の初めの日 */
const mainDay = arg("main-day") ?? jstDayOf(new Date(NOW - 86_400_000).toISOString());
const c932From = replyCompletionFrom(mainDay);

const fmtRate = (t: ColTally, a: "judge" | "reply") => (a === "judge" ? `${t.judgeRate ?? "—"}%（${t.judgeMatch}/${t.scope}）` : `${t.replyRate ?? "—"}%（${t.replyMatch}/${t.replyTurns}）`);
function printTable(title: string, ts: Record<ColumnKey, ColTally>) {
  const cols = MAIN_COLUMNS;
  console.log(`\n── ${title}（番 ${ts.old.turns}・テストの会話は除く）`);
  console.log(`  列: ${cols.map((k) => COLUMNS.find((c) => c.key === k)!.label).join(" ／ ")}`);
  const line = (name: string, f: (t: ColTally) => string) => console.log(`  ${name}: ${cols.map((k) => f(ts[k])).join(" ／ ")}`);
  line("判断の一致", (t) => fmtRate(t, "judge"));
  line("返信の一致（竹内さんが返信の番で AI も返信・中身が一致）", (t) => fmtRate(t, "reply"));
  line("竹内さんは AIX・AI は返信（判断の外れ）", (t) => String(t.aixAsReply));
  line("AI は AIX・竹内さんは返信（判断の外れ）", (t) => String(t.aixWhenReply));
  line("中身の外れ（判断は一致）", (t) => String(t.contentMiss));
  line("数える番", (t) => String(t.scope));
  for (const s of ["greeting_only", "no_ai_output"]) line(`外した（${s}）`, (t) => String(t.skipped[s] ?? 0));
  const causes = [...new Set(cols.flatMap((k) => Object.keys(ts[k].causes)))].sort();
  for (const c of causes) line(`外れの元 ${c}`, (t) => String(t.causes[c] ?? 0));
  const kinds = [...new Set(cols.flatMap((k) => ts[k].pairKinds.slice(0, 10).map((x) => x.kind)))];
  const nOf = (t: ColTally, kind: string) => t.pairKinds.find((x) => x.kind === kind)?.n ?? 0;
  kinds.sort((a, b) => nOf(ts.old, b) - nOf(ts.old, a) || a.localeCompare(b));
  console.log("  粗い型（外れの番の数）:");
  for (const kind of kinds.slice(0, 14)) console.log(`    ${kind}: ${cols.map((k) => nOf(ts[k], kind)).join(" ／ ")}`);
}

type W2Mod = {
  missSpecOf: (r: unknown, c: unknown, type: string, windowKey: string, opts?: unknown) => { spec?: unknown; skip?: string };
  guardSpecOf: (r: unknown, c: unknown, windowKey: string) => { spec?: unknown; skip?: string };
  SKIP: Record<string, string>;
};

/** 読む: 本番の line_watch_turns（夜だけ）か、伏せた見本の JSON（--fixture=・昼の台本の確かめ用・DB を読まない） */
async function loadRows(): Promise<Row[] | null> {
  const fx = arg("fixture");
  if (fx) {
    const xs = JSON.parse(readFileSync(fx, "utf8")) as Array<Row & { conversation_id?: string }>;
    return xs.map((r) => ({ ...r, conversation_id: r.conversation_id ?? `c${String(r.id).padStart(7, "0")}-x` }));
  }
  if (jstHour() >= 9 && jstHour() < 22) { console.log("営業時間（JST 9〜22時）は全件読みをしない（夜に回す）"); return null; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", { auth: { persistSession: false } });
  const since = new Date(Math.min(NOW - days * 86_400_000, Date.parse(`${c932From}T00:00:00+09:00`))).toISOString(); // 2026-12-25 W1: c932 の窓の初めまで読む（前の表は下で --days に切る）
  const { data, error } = await fetchAllRowsResult<Row>((f, t) => sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, conv_status, verdict, verdict_detail, brain_reply_mode, brain_action, scene_key, draft_last, staff_texts, staff_aix")
    .gte("customer_turn_at", since).not("verdict", "is", null).order("id").range(f, t), { label: "line_watch_turns" });
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** 2026-12-25 W1（c932）: 保存されている reply_match_28d（主の日・竹内さん）と窓の日ごとの reply_match（竹内さん・全体）。軽い読み（60行まで）・見本の時は読まない */
async function loadStored(): Promise<C932Stored | null> {
  if (arg("fixture")) return null;
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", { auth: { persistSession: false } });
  const [r28, daily] = await Promise.all([
    sb.from("quality_daily").select("value,n").eq("metric", "reply_match_28d").eq("scope", "takeuchi").eq("day", mainDay).limit(1),
    sb.from("quality_daily").select("day,scope,n").eq("metric", "reply_match").in("scope", ["takeuchi", "all"]).gte("day", c932From).lte("day", mainDay).range(0, 99),
  ]);
  if (r28.error || daily.error) { console.log(`（保存の数が読めない: ${String((r28.error ?? daily.error)?.message ?? "").slice(0, 80)}）`); return null; }
  const r = (r28.data ?? [])[0] as { value: number | string | null; n: number | string | null } | undefined;
  return { r28: r ? { value: r.value == null ? null : Number(r.value), n: Number(r.n ?? 0) } : null, daily: ((daily.data ?? []) as Array<{ day: string; scope: string; n: number | string | null }>).map((d) => ({ day: d.day, scope: d.scope, n: Number(d.n ?? 0) })) };
}

async function main() {
  const rowsRead = await loadRows();
  if (!rowsRead) return;
  const isTest = (c: string) => isTestConversation(c) || isNoLineTestConversation(c);
  // 2026-12-25 W1: 前からの表は今まで通り --days の窓（c932 の窓の初めまで足して読んだ分は外す・見本は全部）
  const rows = arg("fixture") ? rowsRead : rowsRead.filter((r) => Date.parse(r.customer_turn_at) >= NOW - days * 86_400_000);
  const ids = rows.map((r) => r.id);
  console.log(`読んだ: ${arg("fixture") ? `見本 ${arg("fixture")}` : "line_watch_turns"} ${rowsRead.length}行（${days}日＋c932 の窓の初め ${c932From}・全部の書き手）・前からの表は ${rows.length}行・LLM 0`);
  // 2026-12-25 W1（統括役 12/25 19:36）: 竹内さんの決め c932b191 との食い違いの数え（朝の報告の頭に置く 1・2 の数）
  const c932 = c932Report({ rows: rowsRead, isTest, prodOn: replyMatchMeasuresOn(process.env), mainDay, stored: await loadStored() });
  for (const l of c932.lines) console.log(l);

  const cls = Object.fromEntries(COLUMNS.map((c) => [c.key, classifyWith(rows, c.on, isTest)])) as Record<ColumnKey, TurnClass[]>;
  const cats = Object.fromEntries(COLUMNS.map((c) => [c.key, cls[c.key].map(catOf)])) as Record<ColumnKey, Cat[]>;
  const tallies = (pick: (c: TurnClass) => boolean) => Object.fromEntries(COLUMNS.map((c) => [c.key, tallyCol(cls[c.key].filter(pick))])) as Record<ColumnKey, ColTally>;
  printTable(`${days}日・全体`, tallies(() => true));
  printTable(`${days}日・竹内さんの番`, tallies((c) => c.writerTakeuchi));

  // 重なり（全体）
  const ov = overlapOf(ids, cats);
  console.log(`\n── BURST_ROUTE と LATER_AIX の重なり（古い数え方で判断の外れ ${ov.oldJudgeMiss}番）`);
  console.log(`  BURST_ROUTE だけで直る ${ov.burstFixes}・LATER_AIX だけで直る ${ov.laterFixes}・両方が直す（同じ番）${ov.both}・BURST だけが直す ${ov.burstOnly}・LATER だけが直す ${ov.laterOnly}${ov.laterOnly ? `（行 ${ov.laterOnlyIds.slice(0, 20).join("・")}）` : ""}`);
  console.log(`  BURST_ROUTE＋AIX_BY_TEXT の上で LATER_AIX が答えを変える番 ${ov.laterOnTopOfBurstText}${ov.laterOnTopOfBurstText ? `（行 ${ov.laterOnTopIds.slice(0, 20).join("・")}）` : ""}`
    + (ov.laterOnTopOfBurstText === 0 ? " → LATER_AIX は BURST_ROUTE が on なら要らない（変える番が0）" : ""));
  console.log(`  BURST_ROUTE の上で AIX_BY_TEXT が答えを変える番 ${ov.textOnTopOfBurst}${ov.textOnTopOfBurst ? `（行 ${ov.textOnTopIds.slice(0, 20).join("・")}）` : ""}`);
  console.log(`  3本全部の上で AIX_BY_TEXT_KINDS が答えを変える番 ${ov.kindsOnTopOfAll3}${ov.kindsOnTopOfAll3 ? `（行 ${ov.kindsOnTopIds.slice(0, 20).join("・")}）` : ""}`); // 2026-12-24 W1（列 all4 を並べた）
  console.log(`  4本全部の上で AIX_SAME_TEXT が答えを変える番 ${ov.sameTextOnTopOfAll4}${ov.sameTextOnTopOfAll4 ? `（行 ${ov.sameTextOnTopIds.slice(0, 20).join("・")}）` : ""}`); // 2026-12-24 W1（列 all5・all6 を並べた）
  console.log(`  5本の上で AIX_ESTIMATE_BY_TEXT が答えを変える番 ${ov.estimateOnTopOfAll5}${ov.estimateOnTopOfAll5 ? `（行 ${ov.estimateOnTopIds.slice(0, 20).join("・")}）` : ""}`);

  // 人が付けた型の字（外れの表の作りの型の字のファイル）
  const typesPath = arg("types") ?? "scripts/brain-exam/realmiss-types-1202-1219.json";
  let types: Record<string, string> = {};
  if (existsSync(typesPath)) { const j = JSON.parse(readFileSync(typesPath, "utf8")); types = (j.types ?? j) as Record<string, string>; }
  const tyRows = byHumanType(ids, types, cats);
  if (tyRows.length) {
    console.log(`\n── 人が付けた型の字ごと（${typesPath}・古い数え方の外れの番に付いた字・判断の一致に移った／数えない／判断の外れのまま）`);
    for (const r of tyRows) console.log(`  型${r.type}（${r.n}番）: ${MAIN_COLUMNS.map((k) => `${r.byCol[k].judgeOk}/${r.byCol[k].skip}/${r.byCol[k].judgeMiss}`).join(" ／ ")}`);
  } else console.log(`\n（型の字のファイルが無い: ${typesPath}）`);

  // 古い→3本全部の移り
  console.log("\n── 古い数え方 → 3本全部 の移り（多い順・行の id）");
  for (const x of transitions(cats.old, cats.all3, ids).slice(0, 16)) console.log(`  ${x.n}  ${x.from} → ${x.to}（例 ${x.ids.join("・")}）`);

  // 表の作り（W2）と同じ番で比べる
  const w2Path = arg("w2");
  const diffs: Array<{ id: number; conv: string; bucket: string; w2: string; w1: string; codes: string }> = [];
  if (w2Path) {
    const m = (await import(pathToFileURL(resolve(w2Path)).href)) as W2Mod;
    const prev = { a: process.env.REPLY_MATCH_AIX_BY_TEXT, l: process.env.REPLY_MATCH_LATER_AIX, b: process.env.REPLY_MATCH_BURST_ROUTE };
    process.env.REPLY_MATCH_AIX_BY_TEXT = "on"; process.env.REPLY_MATCH_LATER_AIX = "on"; process.env.REPLY_MATCH_BURST_ROUTE = "off"; // 表の作りと同じ（物差しの直し2つ on）
    const c2s = rows.map((r) => classifyTurn(r, isTest));
    for (const [k, v] of [["REPLY_MATCH_AIX_BY_TEXT", prev.a], ["REPLY_MATCH_LATER_AIX", prev.l], ["REPLY_MATCH_BURST_ROUTE", prev.b]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    const S = m.SKIP ?? {};
    const tableOnly = new Set([S.test, S.post, S.staffOnly, S.laterAix, S.unsure, S.noAccept, S.guardLaterAix].filter(Boolean));
    const buckets = new Map<string, number>();
    const bump = (b: string) => buckets.set(b, (buckets.get(b) ?? 0) + 1);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], c2 = c2s[i], w1 = cats.all3[i];
      if (c2.skip === "test") continue;
      let w2: string;
      if (c2.skip) w2 = `skip:${c2.skip}`;
      else if (c2.cause) { const o = m.missSpecOf(r, c2, types[String(r.id)] ?? "-", `${days}d`, { includeM: true }); w2 = o.spec ? "problem" : `skip:${o.skip}`; }
      else { const o = m.guardSpecOf(r, c2, `${days}d`); w2 = o.spec ? "guard" : `skip:${o.skip}`; }
      const k1 = catKey(w1);
      const w1Miss = w1.kind === "judge_miss" || w1.kind === "content_miss";
      // 順: 表と同じ決めの外し（挨拶だけ）→ 表だけの外し → 物差しだけの外し（④）→ 道の答え
      let bucket = "同じ";
      if (w2 === `skip:${S.greetingOnly}`) bucket = k1 === "skip:greeting_only" ? "同じ" : "違う: 表は挨拶だけ・物差しは数える";
      else if ([...tableOnly].some((s) => w2 === `skip:${s}`)) bucket = `表だけの外し（${w2.slice(5)}）`;
      else if (k1 === "skip:greeting_only") bucket = "違う: 物差しは挨拶だけ・表は数える";
      else if (k1 === "skip:no_ai_output") bucket = "④ 物差しだけ AI の道なしで数えない（採用済み）";
      else if (w2 === "problem") bucket = w1Miss ? "同じ" : "違う: 表は問題・物差しは一致か数えない";
      else if (w2 === `skip:${S.burstSame}` || w2 === `skip:${S.sameCode}` || w2 === "guard") bucket = w1.kind === "judge_miss" ? "違う: 表は道が一致・物差しは判断の外れ" : "同じ";
      else if (w2 === `skip:${S.guardCodeDiff}`) bucket = w1.kind === "judge_miss" ? "物差しでは新しい判断の外れ・表は守りから外すだけ（表の作りの classifyTurn は BURST off）" : "符号の細かさの違い（表は符号違い・物差しは道で一致）";
      else if (w2.startsWith("skip:")) bucket = c2.skip && w1.kind === "skip" ? "同じ" : `その他（表 ${w2}）`;
      bump(bucket);
      if (bucket.startsWith("違う") || bucket.startsWith("物差しでは新しい") || bucket.startsWith("その他")) {
        const b = burstRouteOf(r);
        diffs.push({ id: r.id, conv: String(r.conversation_id).slice(0, 8), bucket, w2, w1: k1, codes: `AI ${b.aiCodes.join("|") || "-"}・スタッフ ${b.staffCodes.join("|") || "-"}・mustNot ${b.mustNot.join("|") || "-"}` });
      }
    }
    console.log(`\n── 本物の外れの表の作り（${w2Path}）と W1 の物差し（3本全部）を同じ番で（物差しの直し2つ on・型の字 M も入れる）`);
    for (const [b, n] of [...buckets.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${n}  ${b}`);
    const byB = new Map<string, typeof diffs>();
    for (const d of diffs) byB.set(d.bucket, [...(byB.get(d.bucket) ?? []), d]);
    for (const [b, xs] of byB) {
      console.log(`\n  ${b}（${xs.length}番）`);
      for (const d of xs.slice(0, 40)) console.log(`    #${d.id} ${d.conv} 表=${d.w2} 物差し=${d.w1} ${d.codes}`);
    }
  }

  const out = arg("out");
  if (out) {
    writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), days, rows: rows.length, c932: c932.json, overlap: ov, types: tyRows, diffs, perRow: rows.map((r, i) => ({ id: r.id, conv: String(r.conversation_id).slice(0, 8), tk: cls.old[i].writerTakeuchi, ...Object.fromEntries(COLUMNS.map((c) => [c.key, catKey(cats[c.key][i])])) })) }, null, 1));
    console.log(`\n書いた: ${out}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
