// scripts/st2-loop.ts — 第2の竹内が外れから育つ輪を1回まわす（台帳 #1667 ①②・#1882 ④・#2227・LLM 0・費用 0・晩の鎖）
//
// 2027-01-02 作業員W1（統括役 01/02 14時台の頼み・竹内さん 01/02 14時台「第2の竹内も強化されるようになっとんか…毎日俺にまとめて聞いてもらってもいい」）。
//   組み立ては scripts/lib/st2-loop.ts（純関数・理解の書面もそちら）。
//   1 採点: --write の時、問いの予想を全部の記録で取り込み直す（app/lib/second-takeuchi-import-server の importQuestionPredictions＝cron と同じ関数。
//     選択肢の印の採点と外れの考えの結び（（id）・決めの id8・考えの名前）が古い問いにも当たる）。自由文の答えは規則で当てない＝一覧（夜の DeepSeek・見込みを1行）。
//   2 外れ→考え: 問いの外れは取り込みが結ぶ。本番の番の外れは候補だけ（本番のブレインは考えの表を読まない＝考えが届いていない）。直す・足す案の一覧。
//   3 竹内さん本人の番: 本番の見張り（reply_match_28d と同じ番・外れの層）を takeuchi_predictions（send・turn:<id>・watch.brain）へ upsert（人の採点は上書きしない）。
//   4 物差し: quality_daily の4行（ア〜エ・scope takeuchi・エが 0 の日も 0）。
//   5 毎日の4問: 一覧を json と標準出力に（統括役が朝に見て竹内さんに選択式で聞く・予想は ai_verdict の形で付ける）。
//   読む物: 予想の表（全部・数百〜千行）・問い（全部・数百行）・考え（46行）・本番の見張りの竹内さん本人の番（既定 28日・--all で 7/01 から）と外れの層の材料。
//   書く物（--write の時だけ・JST 22〜9時だけ）: takeuchi_predictions（問いの予想の取り込み直し＋本番の番の行）・quality_daily 4行。
//   json（--json・既定 <exam-cache>/st2-loop/<主の日>.json）: 番の id・問いの id・場面・一手の種類・数だけ（本文なし・会話の id なし）。
// 実行: npx tsx --env-file=.env.local scripts/st2-loop.ts [--days=28 | --all | --all-if-empty] [--day=YYYY-MM-DD] [--json[=<道>]] [--write] [--no-import]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { importQuestionPredictions, secondTakeuchiPredictOn } from "../app/lib/second-takeuchi-import-server";
import { questionPrediction, isOwnerAnswered, type QuestionRowIn, type St2Prediction } from "../app/lib/second-takeuchi-records";
import { replyCompletionFrom, COMPLETION_WINDOW_DAYS } from "./lib/owner-model-metrics";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { readProdMissLayers, readMissLayerTree } from "./lib/miss-layer-read";
import { keepHumanVerdicts, type ExistingPrediction } from "./lib/thought-exam";
import { qdWriteOk, upsertQdGroups } from "./lib/quality-daily-write";
import {
  actsOf, askListOf, dayWindowMs, draftsOf, freeTextCostLine, freeTextJobsOf, loopCountsOf, loopLineOf, loopQdRows, questionMissInOf, sendMissLinkOf, unscoredCountsOf, watchPredictionOf,
  ST2_ASK_FALLBACK, ST2_LOOP_METRICS, ST2_WATCH_PREDICTED_BY, type AskSourceIn, type PredRowLite, type QuestionLite, type SendMissIn, type ThoughtLite, type WatchTurnLite,
} from "./lib/st2-loop";

const arg = (k: string) => process.argv.find((a) => a === `--${k}` || a.startsWith(`--${k}=`));
const val = (k: string) => { const a = arg(k); return a && a.includes("=") ? a.slice(a.indexOf("=") + 1) : undefined; };
const D = 86_400_000;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const jstHour = (ms: number) => new Date(ms + 9 * 3_600_000).getUTCHours();
const SOURCE = "scripts/st2-loop.ts";
const ALL_FROM = "2026-07-01T00:00:00+09:00";
const PRED_COLS = "target_kind, target_ref, predicted_by, predicted_at, basis_at, verdict, verdict_by, verdict_at, resolved_at, miss_layer, miss_thought_id, thought_ids, elements, confidence, predicted, actual, new_axis, note";
type PredRow = PredRowLite & { basis_at?: string | null; predicted?: string | null; actual?: string | null; new_axis?: string | null; note?: string | null };

async function readPreds(sb: SupabaseClient): Promise<PredRow[]> {
  return fetchAllRows<PredRow>((f, t) => sb.from("takeuchi_predictions").select(PRED_COLS).order("id").range(f, t) as never, { label: "takeuchi_predictions（輪）", max: 50_000 });
}
async function readWatchExtra(sb: SupabaseClient, ids: readonly number[]): Promise<Map<number, WatchTurnLite>> {
  const out = new Map<number, WatchTurnLite>();
  type Raw = { id: number; customer_turn_at: string; brain_at: string | null; staff_first_at: string | null; verdict: string | null; scene_key: string | null; missing_acts: unknown; extra_acts: unknown; staff_aix: unknown };
  for (let i = 0; i < ids.length; i += 200) {
    const ch = ids.slice(i, i + 200);
    const { data, error } = await sb.from("line_watch_turns").select("id, customer_turn_at, brain_at, staff_first_at, verdict, scene_key, missing_acts:verdict_detail->missing_acts, extra_acts:verdict_detail->extra_acts, staff_aix").in("id", ch);
    if (error) throw new Error(`line_watch_turns（輪）: ${error.message}`);
    for (const r of (data ?? []) as Raw[]) {
      const types = Array.isArray(r.staff_aix) ? r.staff_aix.map((x) => String((x as { aix_type?: unknown } | null)?.aix_type ?? "").trim()).filter(Boolean) : [];
      out.set(Number(r.id), { id: r.id, customer_turn_at: r.customer_turn_at, brain_at: r.brain_at, staff_first_at: r.staff_first_at, verdict: r.verdict, scene_key: r.scene_key, missing_acts: r.missing_acts, extra_acts: r.extra_acts, staff_aix_types: types });
    }
  }
  return out;
}
const keyOf = (r: Pick<PredRowLite, "target_kind" | "target_ref" | "predicted_by">) => `${r.target_kind}|${r.target_ref}|${r.predicted_by}`;
/** --write でない時の「書いた後」の形（問いの予想を同じ関数で作り直し・本番の番の行を足す・人の採点は残す＝取り込みと同じ線） */
function simulateAfter(before: readonly PredRow[], watch: readonly St2Prediction[], qs: readonly QuestionLite[], thoughts: readonly (ThoughtLite & { kb_ids?: string[] | null })[]): PredRow[] {
  const live = thoughts.filter((t) => t.status !== "retired");
  const axes = new Set(live.filter((t) => t.id.startsWith("ax:")).map((t) => t.id.slice(3))), principles = new Set(live.filter((t) => t.id.startsWith("pr:")).map((t) => t.id.slice(3)));
  const built: St2Prediction[] = [];
  for (const q of qs) {
    if (q.status === "obsolete") continue;
    const p = questionPrediction(q as unknown as QuestionRowIn, { axes, principles, names: [], thoughts: live.map((t) => ({ id: t.id, kind: t.kind, name: t.name, kb_ids: t.kb_ids ?? [], status: t.status })) });
    if (p) built.push(p);
  }
  const existing = before.filter((r) => r.target_kind === "owner_question") as unknown as ExistingPrediction[];
  const merged = [...keepHumanVerdicts(built, existing).rows, ...watch];
  const by = new Map(before.map((r) => [keyOf(r), r] as const));
  for (const p of merged) by.set(keyOf(p), p as unknown as PredRow);
  return [...by.values()];
}

async function main() {
  const now = Date.now();
  const mainLag = String(process.env.SELF_IMPROVE_MAIN_LAG ?? "").trim() === "2" ? 2 : 1;
  // 主の日＝晩の日（正午より前は前の日・後はその日＝流れの点検の晩の鍵 nightKeyOf と同じ）。晩の鎖は 0時の前にも後にも回る＝
  //   「今-1日」だと 0時の前に回った晩が前の前の日の行になり、朝の点検（NIGHT_JOBS の昨夜の鍵とその次の日）から外れる。朝の手の回しは今まで通り前の日
  const mainDay = val("day") ?? jstDay(now - (mainLag === 2 ? 2 * D : 12 * 3_600_000));
  const days = Math.max(1, Math.min(200, Math.floor(Number(val("days") ?? COMPLETION_WINDOW_DAYS)) || COMPLETION_WINDOW_DAYS));
  const h = jstHour(now), daytime = h >= 9 && h < 22;
  const wantWrite = !!arg("write");
  let all = !!arg("all");
  if (daytime && (wantWrite || all)) { console.error(`9〜22時は ${wantWrite ? "--write" : "--all"} をしない（今 ${h}時・全部の記録の読みと書き込みは夜だけ）`); process.exitCode = 2; return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });

  const before = await readPreds(sb);
  if (!all && arg("all-if-empty") && !daytime && !before.some((r) => r.predicted_by === ST2_WATCH_PREDICTED_BY)) all = true; // 初めての晩は全部の記録で埋める
  const fromIso = new Date(Date.parse(all ? ALL_FROM : `${replyCompletionFrom(mainDay, days)}T00:00:00+09:00`)).toISOString();
  const toIso = new Date(Date.parse(`${mainDay}T00:00:00+09:00`) + D).toISOString();

  // 1 採点（書く時は取り込み直し＝cron と同じ関数・全部の記録）。予想の行は cron と同じスイッチ（SECOND_TAKEUCHI_PREDICT・既定 all）が off なら書かない＝quality_daily の4行だけ
  const predictOn = secondTakeuchiPredictOn();
  if (wantWrite && !predictOn) console.error("SECOND_TAKEUCHI_PREDICT=off: 予想の行（問いの取り込み直し・本番の番）は書かない（quality_daily の4行だけ書く）");
  const imp = wantWrite && predictOn && !arg("no-import") ? await importQuestionPredictions(sb, { sinceIso: "2000-01-01T00:00:00Z", write: true }) : null;
  if (imp && !imp.ok) { console.error(`問いの予想の取り込み: 落ちた（${imp.errors.slice(0, 2).join("／")}）`); process.exitCode = 1; } // 晩の鎖の記録に「落ちた」と出す（続きの数えは回す）
  const qs = await fetchAllRows<QuestionLite>((f, t) => sb.from("owner_questions").select("id, status, answer, answered_at, owner_verdict, recommended, ai_verdict, options, ref_watch_turn_id, created_at, kb_id").order("id").range(f, t) as never, { label: "owner_questions（輪）" });
  const thoughts = await fetchAllRows<ThoughtLite & { kb_ids?: string[] | null }>((f, t) => sb.from("takeuchi_thoughts").select("id, kind, name, statement, when_yes, axis_values, status, version, created_at, updated_at, created_by, scenes, kb_ids").order("id").range(f, t) as never, { label: "takeuchi_thoughts（輪）" });

  // 3 竹内さん本人の番（本番の見張り・外れの層）
  const tree = await readMissLayerTree(sb);
  const prod = await readProdMissLayers(sb, { fromIso, toIso, tree });
  const extra = await readWatchExtra(sb, prod.marks.map((m) => m.id));
  const watch = prod.marks.map((m) => { const w = extra.get(m.id); return w ? watchPredictionOf(w, m.mark) : null; }).filter((x): x is St2Prediction => !!x);
  const kept = keepHumanVerdicts(watch, before.filter((r) => r.predicted_by === ST2_WATCH_PREDICTED_BY) as unknown as ExistingPrediction[]);
  let watchWritten = 0;
  if (wantWrite && predictOn) {
    for (let i = 0; i < kept.rows.length; i += 200) {
      const { data, error } = await sb.from("takeuchi_predictions").upsert(kept.rows.slice(i, i + 200), { onConflict: "target_kind,target_ref,predicted_by" }).select("id");
      if (error) throw new Error(`takeuchi_predictions（本番の番）: ${error.message}`);
      watchWritten += (data ?? []).length;
    }
  }
  // 書いた後は読み直す・スイッチが off で書かなかった晩は前のまま（書いていない行を数えない）・dry は同じ関数で作り直した形
  const after: PredRow[] = wantWrite ? (predictOn ? await readPreds(sb) : before) : simulateAfter(before, kept.rows, qs, thoughts);

  // 採点の訳・自由文の一覧
  const qById = new Map(qs.map((q) => [q.id, q] as const));
  const unscored = unscoredCountsOf(after, qById);
  const freeText = freeTextJobsOf(after, qById);

  // 2 外れ→考え・直す／足す案
  const sendRows = after.filter((r) => r.predicted_by === ST2_WATCH_PREDICTED_BY);
  const sendLinks = sendRows.map((r) => ({ r, l: sendMissLinkOf(r as unknown as St2Prediction, thoughts) })).filter((x): x is { r: PredRow; l: NonNullable<ReturnType<typeof sendMissLinkOf>> } => !!x.l);
  const elOf = (r: PredRow) => (r.elements ?? {}) as { type_key?: string; scene?: string | null; layer?: string | null; missing_acts?: unknown; extra_acts?: unknown };
  const sMiss: SendMissIn[] = sendLinks.map(({ r, l }) => ({ ref: r.target_ref, typeKey: String(elOf(r).type_key ?? ""), link: l.link, candidates: l.candidates, scene: elOf(r).scene ?? null }));
  const qMiss = after.map((r) => questionMissInOf(r, r.target_kind === "owner_question" ? qById.get(r.target_ref.replace(/^oq:/, "")) ?? null : null)).filter((x): x is NonNullable<typeof x> => !!x);
  const drafts = draftsOf({ questions: qMiss, sends: sMiss });

  // 5 毎日の4問（問いのある番は外す）
  const asked = new Set(qs.filter((q) => q.ref_watch_turn_id != null && q.status !== "obsolete").map((q) => `turn:${q.ref_watch_turn_id}`));
  const askSrc: AskSourceIn[] = sendLinks.map(({ r, l }) => ({
    ref: r.target_ref, scene: elOf(r).scene ?? null, typeKey: String(elOf(r).type_key ?? ""), layer: elOf(r).layer ?? null, link: l.link, candidates: l.candidates,
    actual: String(r.actual ?? ""), predicted: String(r.predicted ?? ""), at: String(r.basis_at ?? r.predicted_at ?? ""),
    missing: actsOf(elOf(r).missing_acts), extra: actsOf(elOf(r).extra_acts),
  }));
  const nameById = new Map(thoughts.map((t) => [t.id, String(t.name ?? "").trim() || null] as const));
  const asks = askListOf(askSrc, { asked, nameOf: (id) => nameById.get(id) ?? null, fallback: ST2_ASK_FALLBACK });

  // 4 物差し（ア〜エ）
  const { data: prevUsed } = await sb.from("quality_daily").select("value").eq("metric", ST2_LOOP_METRICS.usedHit).eq("scope", "takeuchi").lt("day", mainDay).order("day", { ascending: false }).limit(1);
  const usedHitBefore = ((prevUsed ?? []) as Array<{ value: number | string | null }>)[0]?.value;
  const w = dayWindowMs(mainDay);
  const counts = loopCountsOf({ before, after, thoughts, dayStartMs: w.start, dayEndMs: w.end, sendLinks: sendLinks.map((x) => x.l), usedHitBefore: usedHitBefore == null ? null : Number(usedHitBefore) });
  const extraInfo = { unscored, freeText: freeText.length, asks: asks.length, drafts: { fix: drafts.filter((d) => d.act === "直す").length, add: drafts.filter((d) => d.act === "足す").length } };
  const qd = loopQdRows(mainDay, counts, extraInfo);
  const line = loopLineOf(counts, extraInfo);

  const answeredQ = qs.filter((q) => isOwnerAnswered(q)).length;
  const j = arg("json");
  if (j) {
    const out = j.includes("=") ? resolve(j.slice(j.indexOf("=") + 1)) : join(examCacheRoot(), "st2-loop", `${mainDay}.json`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({
      day: mainDay, made_at: new Date(now).toISOString(), write: wantWrite, predict_on: predictOn, window: { from: fromIso, to: toIso, all }, read: prod.read,
      counts, unscored, questions: { n: qs.length, answered: answeredQ }, import: imp ? { ok: imp.ok, built: imp.built, written: imp.written, verdicts: imp.verdicts, kept_human: imp.keptHumanVerdict } : null,
      watch: { marks: prod.marks.length, rows: kept.rows.length, kept_human: kept.kept, written: watchWritten },
      free_text: { n: freeText.length, cost_line: freeTextCostLine(freeText.length), items: freeText },
      send_misses: sendLinks.map(({ r, l }) => ({ turn: r.target_ref.replace(/^turn:/, ""), layer: elOf(r).layer ?? null, link: l.link, candidates: l.candidates, type_key: elOf(r).type_key ?? null })),
      drafts, asks,
    }, null, 1));
    console.log(`json: ${out}`);
  }
  console.log(line);
  for (const [i, a] of asks.entries()) {
    console.log(`  問${i + 1}（${a.kind}・自信 ${a.confidence}・効く外れ ${a.effects.length}番: ${a.effects.slice(0, 6).join("・")}${a.effects.length > 6 ? "…" : ""}）${a.question}`);
    console.log(`    選択肢: ${a.options.join(" ／ ")}｜予想: ${a.predicted}`);
  }
  if (wantWrite) {
    const rs = await upsertQdGroups(sb, [{ label: "第2の竹内の輪", rows: qd.map((r) => ({ ...r, source: SOURCE })) }]);
    if (!qdWriteOk(rs)) process.exitCode = 1;
    console.log(`書いた: 問いの予想 ${imp?.written ?? 0}行（取り込み直し）・本番の番 ${watchWritten}行・quality_daily ${qd.length}行`);
  } else console.log(`（dry: 書いていない・本番の番 ${kept.rows.length}行・quality_daily ${qd.length}行の予定）`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
