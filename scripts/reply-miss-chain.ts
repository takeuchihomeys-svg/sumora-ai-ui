// scripts/reply-miss-chain.ts — 返信の一致の外れ（竹内さんの番）を「最初に切れたつなぎ」で数える夜の台本（台帳 #1722・LLM 0・DB は --write の時だけ quality_daily に数を書く・本文を出さない）
//
// 2026-12-25 作業員W1（統括役 12/25 08:25「返信の一致の外れを最初に切れたつなぎで数える…全部の記録で切れ目の件数の多い順に台帳へ」・KB f4aa3d24 ④）:
//   つなぎと順・切れの決め方は scripts/lib/reply-miss-chain.ts（純関数）。
//   読む物（竹内さんの番に絞る・本文は出さない・書かない）:
//     ① 見張り line_watch_turns の外れ（verdict_detail.staff_writer=takeuchi・verdict が same／same_meaning／na でない＝返信の一致の外れ）:
//        id・会話・時刻・判断の id・AIX の判定（verdict_detail.aix_verdict を道で切り出す）・staff_aix と staff_texts（決まった札の重点＝参考に使うだけ・出さない）
//     ② その番の判断の digest.fc だけ（brain_decision_logs・decision_id で・digest の st・lp・mm は読まない）
//     ③ 竹内さんの解剖の重点（takeuchi_compose_examples の anatomy.focus と割れの印だけ・message_id → messages の会話の id）
//     ④ 直した例の差の層: --rc=<置き場>（scripts/root-cause-diff.ts の写し *.json の turns の verdicts・会話の頭8字と時刻で番に結ぶ。
//        同じ物差しで揃えるため、晩に --to と --cache で 30日ずつ読み直した置き場を渡す）
//     ⑤ AIX の外れの原因の軸: --miss=<jsonl>（scripts/aix-miss-layers.ts --json・見張りの行 id で結ぶ）
//     ⑥ ピッカー: --root=<jsonl>（任意・scripts/audit-aix-takeuchi-root.ts --json の pickerMatch・行 id で結ぶ・無い番は分からない）
//   出す物: 全部の記録と直近 --recent 日の 最初に切れたつなぎ×件数（多い順）・どこかで切れた番・印の上位・例（見張りの行 id）・届いた材料の数・点検・判定の迷い（verdict_detail.uncertain）の数と迷いを除いた順
//   --json=<file>: 番ごとの印（行 id・会話の頭8字・時刻・最初・切れ・印・材料の有無）。本文なし
// 実行（夜 22〜8時だけ・--force-day は統括役の OK の時だけ）:
//   npx tsx --env-file=.env.local scripts/reply-miss-chain.ts --rc=<dir> --miss=<jsonl> [--rc-ruler=now|next] [--root=<jsonl>] [--days=0] [--recent=28] [--json=<file>] [--examples=3]
//   --rc-ruler: 差の層をどちらの物差しで読むか（既定 now＝今の数え・next＝出口の控えを1文ずつ・書き手の書き直しは gen）。写しの主の物差しと違う時は写しの cmp（違った番だけ載る）を読む
//   --write（2026-12-25 W1・台帳 #1722 ②・統括役「quality_daily root_chain:* と LINKS へ足してよい（記録だけ）」）: 最初に切れたつなぎの数を quality_daily に書く
//     （root_chain:all・root_chain:<つなぎ>・直近 --recent 日は :28d のように付ける・scope takeuchi・晩の鍵の日＝nightKeyOf）。行の形は lib の chainQualityRows。
//     書くのは 今の物差し（--rc-ruler=now）・全部の記録（--days なし）・点検に問題が無い時だけ（ほかは「書かない:」と出して数えは並べる）。朝の切れ目の物差し（link-break-metrics の ③ 統括→ブレイン）が読む
import { createClient } from "@supabase/supabase-js";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { verdictsOfRuler } from "./lib/root-cause-ruler";
import type { RootRuler } from "../app/lib/root-cause-diff";
import { chainOf, chainLines, chainTally, checkChain, rankLinks, chainQualityRows, CHAIN_LABEL, type ChainInput, type ChainOut } from "./lib/reply-miss-chain";
import { nightKeyOf } from "./lib/quality-chain-health";
import { focusOfTakeuchiTurn, FOCUS_KINDS } from "../app/lib/conductor-focus";
import { isTestConversation } from "../app/lib/test-conversations";
import { classifyMiss, isTextMiss, type MissRow } from "../app/lib/line-watch-miss-cause";

const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=").slice(1).join("=");
const has = (k: string) => process.argv.includes(`--${k}`);
const RC = arg("rc"), MISS = arg("miss"), ROOT = arg("root"), JSON_OUT = arg("json"), RC_RULER = arg("rc-ruler") || "now";
const DAYS = Number(arg("days") || 0), RECENT = Number(arg("recent") || 28), EXAMPLES = Number(arg("examples") || 3), WRITE = has("write");
const fail = (m: string): never => { console.error(`止めた: ${m}`); process.exit(1); };
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
const FOCUS_SET: ReadonlySet<string> = new Set(FOCUS_KINDS);

type Watch = { id: number; conversation_id: string; customer_turn_at: string; staff_first_at: string | null; decision_id: string | null; verdict: string; av: string | null; staff_texts: unknown; staff_aix: unknown;
  scene_key: string | null; draft_last: string | null; path: string | null; facts: unknown; extra_acts: unknown; missing_acts: unknown; sim: string | null; unc: string | null };
type RcTurn = { at: number; verdicts: Array<{ layer: string; key: string }> };

function readJsonl(path: string, label: string): Array<Record<string, unknown>> {
  if (!existsSync(path)) return fail(`${label} が無い（${path}）`);
  const out: Array<Record<string, unknown>> = [];
  readFileSync(path, "utf8").split(/\r?\n/).forEach((l, i) => { if (!l.trim()) return; try { out.push(JSON.parse(l)); } catch { fail(`${label} の ${i + 1}行が読めない`); } });
  return out;
}
/** 差の層の写し（root-cause-diff の *.json）→ 会話の頭8字ごとの番。同じ例（id8）が2つの写しにある時は新しい晩の写しを採る */
function readRc(dir: string, want: RootRuler): Map<string, RcTurn[]> {
  if (!existsSync(dir)) return fail(`--rc の置き場が無い（${dir}）`);
  const files = readdirSync(dir).filter((f) => /^(recent|past)-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse();
  if (!files.length) return fail(`--rc に写しが無い（${dir}）`);
  const seen = new Set<string>(), by = new Map<string, RcTurn[]>();
  for (const f of files) {
    type V = { layer?: string; key?: string };
    let j: { ruler?: string; turns?: Array<{ id8?: string; conv8?: string; at?: string; verdicts?: V[]; cmp?: { ruler?: string; verdicts?: V[] } }> };
    try { j = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { return fail(`--rc の ${f} が読めない`); }
    for (const t of j.turns ?? []) {
      if (!t.id8 || !t.conv8 || !t.at || seen.has(t.id8)) continue;
      seen.add(t.id8);
      const a = by.get(t.conv8) ?? [];
      // 写しの主の物差し（j.ruler・前の写しは無い＝now）と欲しい物差しが違えば cmp を読む
      a.push({ at: Date.parse(t.at), verdicts: verdictsOfRuler<V>(t, want, j.ruler === "next" ? "next" : "now").map((v) => ({ layer: String(v.layer ?? ""), key: String(v.key ?? "") })) });
      by.set(t.conv8, a);
    }
  }
  return by;
}
const firstOf = (x: unknown): Array<{ at?: string; aix_type?: string; text?: string }> => (Array.isArray(x) ? (x as Array<{ at?: string; aix_type?: string; text?: string }>) : []).slice().sort((a, b) => String(a.at ?? "").localeCompare(String(b.at ?? "")));

async function main() {
  const h = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
  if (h >= 8 && h < 22 && !has("force-day")) return fail(`昼（JST ${h}時）は読まない（夜 22〜8時・--force-day は統括役の OK の時だけ）`);
  if (!RC || !MISS) return fail("--rc=<root-cause-diff の写しの置き場> と --miss=<aix-miss-layers --json> が要る");
  if (RC_RULER !== "now" && RC_RULER !== "next") return fail(`--rc-ruler は now か next（${RC_RULER}）`);
  const rc = readRc(RC, RC_RULER as RootRuler);
  const hnet = new Map<number, string>();
  for (const r of readJsonl(MISS, "--miss")) if (typeof r.id === "number" && typeof r.cause === "string") hnet.set(r.id, r.cause);
  const picker = new Map<number, boolean>();
  if (ROOT) for (const r of readJsonl(ROOT, "--root")) if (typeof r.id === "number" && r.inScope === true && r.match === true && typeof r.pickerMatch === "boolean") picker.set(r.id, r.pickerMatch === false);

  // ① 見張りの外れ（竹内さんの番）
  const since = DAYS > 0 ? new Date(Date.now() - DAYS * 86_400_000).toISOString() : "2026-01-01T00:00:00Z";
  const { data: wData, error: we } = await fetchAllRowsResult<Watch>((f, t) => sb.from("line_watch_turns")
    // verdict_detail は分けに要る欄と判定の迷いの印（uncertain）だけ（理由・文の理由・事実の差の文は読まない）
    .select("id, conversation_id, customer_turn_at, staff_first_at, decision_id, verdict, av:verdict_detail->>aix_verdict, staff_texts, staff_aix, scene_key, draft_last, path:verdict_detail->>path, facts:verdict_detail->facts, extra_acts:verdict_detail->extra_acts, missing_acts:verdict_detail->missing_acts, sim:verdict_detail->>sim, unc:verdict_detail->>uncertain")
    .eq("verdict_detail->>staff_writer", "takeuchi").not("verdict", "is", null).not("verdict", "in", "(na,same,same_meaning)").gte("customer_turn_at", since)
    .order("id").range(f, t), { max: 20_000, label: "line_watch_turns（竹内さんの外れ）" });
  if (we || !wData) return fail(`line_watch_turns: ${we?.message}`);
  const watch = wData.filter((w) => !isTestConversation(w.conversation_id)); // 試しの会話（YUMA ほか）は数えない
  // ② 判断の digest.fc
  const decIds = [...new Set(watch.map((w) => w.decision_id).filter((v): v is string => !!v))];
  const fcOf = new Map<string, string | null>();
  for (let i = 0; i < decIds.length; i += 100) {
    const chunk = decIds.slice(i, i + 100);
    const { data, error } = await fetchAllRowsResult<{ id: string; fc: string | null }>((f, t) => sb.from("brain_decision_logs").select("id, fc:digest->>fc").in("id", chunk).order("id").range(f, t), { max: 1_000, label: "brain_decision_logs（重点 fc）" });
    if (error || !data) return fail(`brain_decision_logs: ${error?.message}`);
    for (const d of data) fcOf.set(d.id, d.fc);
  }
  // ③ 竹内さんの解剖の重点（会話の id は messages から）
  const { data: aData, error: ae } = await fetchAllRowsResult<{ message_id: string | null; sent_at: string; focus: string | null; votes: unknown }>((f, t) => sb.from("takeuchi_compose_examples")
    .select("message_id, sent_at, focus:anatomy->>focus, votes:anatomy->focus_votes").not("anatomy", "is", null).order("message_id").range(f, t), { max: 20_000, label: "takeuchi_compose_examples（解剖の重点）" });
  if (ae || !aData) return fail(`takeuchi_compose_examples: ${ae?.message}`);
  const msgIds = [...new Set(aData.map((a) => a.message_id).filter((v): v is string => !!v))];
  const convOfMsg = new Map<string, string>();
  for (let i = 0; i < msgIds.length; i += 100) { // id の並びは URL に載る＝100ずつ（判断の id と同じ）
    const chunk = msgIds.slice(i, i + 100);
    const { data, error } = await fetchAllRowsResult<{ id: string; conversation_id: string }>((f, t) => sb.from("messages").select("id, conversation_id").in("id", chunk).order("id").range(f, t), { max: 1_000, label: "messages（解剖の会話）" });
    if (error || !data) return fail(`messages: ${error?.message}`);
    for (const m of data) convOfMsg.set(String(m.id), String(m.conversation_id));
  }
  const anat = new Map<string, Array<{ at: number; focus: string | null }>>();
  for (const a of aData) {
    const conv = a.message_id ? convOfMsg.get(String(a.message_id)) : undefined;
    if (!conv) continue;
    const split = a.focus == null && Array.isArray(a.votes);
    if (!split && !(a.focus && FOCUS_SET.has(a.focus))) continue;
    const xs = anat.get(conv) ?? [];
    xs.push({ at: Date.parse(a.sent_at), focus: split ? null : a.focus });
    anat.set(conv, xs);
  }

  // 番ごとに組む
  const outs: ChainOut[] = [];
  const cover = { rc: 0, hnet: 0, fc: 0, anat: 0, rule: 0, picker: 0, mc: 0, doubt: 0 };
  const rows: Array<Record<string, unknown>> = [];
  for (const w of watch) {
    const turnMs = Date.parse(w.customer_turn_at), firstMs = w.staff_first_at ? Date.parse(w.staff_first_at) : turnMs;
    const cands = (rc.get(w.conversation_id.slice(0, 8)) ?? []).filter((x) => x.at >= turnMs - 60_000 && x.at <= firstMs + 30 * 60_000).sort((a, b) => Math.abs(a.at - firstMs) - Math.abs(b.at - firstMs));
    const rcT = cands[0] ?? null;
    const near = (anat.get(w.conversation_id) ?? []).filter((x) => Math.abs(x.at - firstMs) <= 3 * 60_000).sort((a, b) => Math.abs(a.at - firstMs) - Math.abs(b.at - firstMs))[0];
    const aix0 = firstOf(w.staff_aix)[0], txt0 = firstOf(w.staff_texts)[0];
    const route: "aix" | "reply" = aix0 && (!txt0 || String(aix0.at ?? "") <= String(txt0.at ?? "")) ? "aix" : "reply";
    const rule = aix0 || txt0 ? focusOfTakeuchiTurn({ route, aixType: aix0?.aix_type ?? null, text: String(txt0?.text ?? "") }) : null;
    const fc = w.decision_id ? fcOf.get(w.decision_id) ?? null : null;
    // 返信の道の文の外れの分け（毎週の表と同じ classifyMiss・分けの名前だけ使う＝理由の文は持たない）
    const missRow: MissRow = { scene_key: w.scene_key, verdict: w.verdict, draft_last: w.draft_last, staff_texts: (Array.isArray(w.staff_texts) ? w.staff_texts : null) as MissRow["staff_texts"], staff_aix: (Array.isArray(w.staff_aix) ? w.staff_aix : null) as MissRow["staff_aix"],
      verdict_detail: { path: w.path, facts: w.facts, extra_acts: w.extra_acts, missing_acts: w.missing_acts, sim: w.sim } };
    const mc = isTextMiss(missRow) ? classifyMiss(missRow).cause : null;
    const input: ChainInput = { id: Number(w.id), at: w.customer_turn_at, hasDecision: !!w.decision_id, av: w.av, fc, goldAnatomy: near?.focus ?? null, goldRule: rule, pickerMiss: picker.has(Number(w.id)) ? picker.get(Number(w.id))! : null, rc: rcT ? rcT.verdicts : null, hnet: hnet.has(Number(w.id)) ? { cause: hnet.get(Number(w.id))! } : null, mc, judgeDoubt: w.unc === "true" };
    if (input.rc) cover.rc++;
    if (input.hnet) cover.hnet++;
    if (fc) cover.fc++;
    if (input.goldAnatomy) cover.anat++;
    if (rule) cover.rule++;
    if (input.pickerMiss != null) cover.picker++;
    if (mc) cover.mc++;
    if (input.judgeDoubt) cover.doubt++;
    const o = chainOf(input);
    outs.push(o);
    rows.push({ id: o.id, conv: w.conversation_id.slice(0, 8), at: o.at, verdict: w.verdict, first: o.first, broken: o.broken, why: o.why, focusRef: o.focusRef, mc, doubt: !!o.doubt, has: { rc: !!input.rc, hnet: !!input.hnet, fc: !!fc, anat: !!input.goldAnatomy } });
  }

  const recentFrom = Date.now() - RECENT * 86_400_000;
  console.log(`返信の一致の外れ（竹内さんの番・見張り line_watch_turns・${DAYS > 0 ? `直近 ${DAYS}日` : "全部の記録"}）${outs.length}番`);
  console.log(`届いた材料: 直した例の差の層 ${cover.rc}（物差し ${RC_RULER}）・AIX の外れの印 ${cover.hnet}・重点 fc ${cover.fc}・解剖の重点 ${cover.anat}・決まった札の重点 ${cover.rule}（参考）・ピッカーの比べ ${cover.picker}・文の外れの分け ${cover.mc}・判定の迷い ${cover.doubt}`);
  for (const l of chainLines(DAYS > 0 ? `直近 ${DAYS}日` : "全部の記録", outs, EXAMPLES)) console.log(l);
  for (const l of chainLines(`直近 ${RECENT}日`, outs.filter((o) => Date.parse(o.at) >= recentFrom), EXAMPLES)) console.log(l);
  // 台帳の案（全部の記録で件数の多い順・つなぎだけ）
  const t = chainTally(outs);
  const ranked = rankLinks(t), sure = rankLinks(t, true);
  console.log(`■ 台帳の案（全部の記録・最初に切れたつなぎの件数の多い順）`);
  ranked.forEach(([l, n], k) => console.log(`  ${k + 1}. ${CHAIN_LABEL[l]} ${n}番（どこかで切れた番 ${t.any.get(l) ?? 0}${t.doubt.get(l) ? `・うち判定の迷い ${t.doubt.get(l)}` : ""}）`));
  if (sure.map(([l]) => l).join(",") !== ranked.map(([l]) => l).join(",")) console.log(`  判定の迷いを除くと: ${sure.map(([l, n], k) => `${k + 1}. ${CHAIN_LABEL[l]} ${n}`).join("・")}`);
  const bad = checkChain(outs, t);
  console.log(bad.length ? `点検の問題 ${bad.length}: ${bad.slice(0, 8).join("／")}` : "点検: 問題なし（最初の印の和＝番の数・最初は切れた中で一番上・切れはつなぎの順）");
  // 2026-12-25 W1（#1722 ②）: quality_daily root_chain:*（記録だけ）。物差しを混ぜない・全部の記録の数だけ・壊れた数は残さない
  if (WRITE) {
    if (RC_RULER !== "now") console.log("書かない: --write は今の物差し（--rc-ruler=now）の時だけ（next は数えを並べるだけ＝物差しを混ぜない）");
    else if (DAYS > 0) console.log("書かない: --write は全部の記録（--days なし）の時だけ（root_chain:all は全部の記録の数）");
    else if (bad.length) console.log("書かない: 点検に問題がある（数えの形が壊れた数は残さない）");
    else {
      const day = nightKeyOf(Date.now());
      const q = chainQualityRows(outs, { day, recentFromMs: recentFrom, recentDays: RECENT, ruler: RC_RULER, source: "scripts/reply-miss-chain.ts（#1722 ②）" });
      const { error } = await sb.from("quality_daily").upsert(q, { onConflict: "day,metric,scope" });
      if (error) return fail(`quality_daily: ${error.message}`);
      console.log(`quality_daily に ${q.length}行（${day}・root_chain:*・scope takeuchi）`);
    }
  }
  if (JSON_OUT) { writeFileSync(JSON_OUT, rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : "")); console.log(`番ごとの印 ${rows.length}行 → ${JSON_OUT}`); }
  if (bad.length) process.exit(1);
}
main().catch((e) => { console.error(`止めた: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300)); process.exit(1); });
