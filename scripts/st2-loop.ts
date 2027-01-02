// scripts/st2-loop.ts — 第2の竹内が外れから育つ輪を1回まわす（台帳 #1667 ①②・#1882 ④・#2227・LLM 0・費用 0・晩の鎖）
//
// 2027-01-02 作業員W1（統括役 01/02 14時台の頼み・竹内さん 01/02 14時台「第2の竹内も強化されるようになっとんか…毎日俺にまとめて聞いてもらってもいい」）。
//   組み立ては scripts/lib/st2-loop.ts（純関数・理解の書面もそちら）。
//   1 採点: --write の時、問いの予想を全部の記録で取り込み直す（app/lib/second-takeuchi-import-server の importQuestionPredictions＝cron と同じ関数。
//     選択肢の印の採点と外れの考えの結び（（id）・決めの id8・考えの名前）が古い問いにも当たる）。自由文の答えは規則で当てない＝一覧（夜の DeepSeek・見込みを1行）。
//   2 外れ→考え: 問いの外れは取り込みが結ぶ。本番の番の外れは候補だけ（本番のブレインは考えの表を読まない＝考えが届いていない）。直す・足す案の一覧。
//   2b 考えの表へ書く（01/02 15時台 統括役「① 考えの表へ書く道」・正本 scripts/lib/st2-thought-write.ts・理解の書面もそちら）:
//     前に書いた考えの行き先（使われて当たった → 確か・2回続けて外れた／確かめで「ちがう」 → 退く・直した版が確かになった → 元の版を退く）→
//     今晩の案（問いの外れ: 結べた＝元の考えの新しい版・結べない＝竹内さんの答えの字の考え／本番の番: 同じ型 2番以上・前半と後半の確かめ）を
//     自己点検の門に通して上限 5本（効く外れの多い型から）。種は書き換えない（新しい行を足して supersedes で結ぶ）。止める ST2_THOUGHT_WRITE=off
//   2c 試験のブレインの予想で考えを採点（01/02 統括役の頼み B・#2235・正本 scripts/lib/pick-thought-score.ts）: 前の晩までの予想の控え exam-brain/pick-<晩>.json を
//     1本ずつの組（one-only）の結果と照らす（当たり＝予想したスイッチで良くなった・確か／外れ＝比べられたのに直らなかった／数えない＝予想なし・組が無い・比べられない）。
//     根拠の考え×番で1回ずつ数え、控え exam-brain/thought-score.json（晩の名で置き換え）と表の hit_n・miss_n・last_scored_at へ（考えの試験の控えの数と足した値）
//   3 竹内さん本人の番: 本番の見張り（reply_match_28d と同じ番・外れの層）を takeuchi_predictions（send・turn:<id>・watch.brain）へ upsert（人の採点は上書きしない）。
//   4 物差し: quality_daily の4行（ア〜エ・scope takeuchi・エが 0 の日も 0）。ウの行の detail に今晩書いた数。
//   5 毎日の4問: 一覧を json と標準出力に（統括役が朝に見て竹内さんに選択式で聞く・予想は ai_verdict の形で付ける・文は場面の分かる形）。
//     書いた仮（確かめ待ち）があれば、4問のうち1問はその確かめ（「この考えで合っていますか」）。
//   読む物: 予想の表（全部・数百〜千行）・問い（全部・数百行）・考え（50行ほど）・本番の見張りの竹内さん本人の番（既定 28日・--all で 7/01 から）と外れの層の材料・
//     案の元の記録（takeuchi_records の伏せた答え・決め・番の記録＝数十行）と決めの札（system_design_thinking の題・札＝数十行）。
//   書く物（--write の時だけ・JST 22〜9時だけ）: takeuchi_predictions（問いの予想の取り込み直し＋本番の番の行）・takeuchi_thoughts（上限 5本＋行き先）・quality_daily 4行。
//   json（--json・既定 <exam-cache>/st2-loop/<主の日>.json）: 番の id・問いの id・場面・一手の種類・考えの id と名前・数だけ（会話の本文なし・会話の id なし）。
// 実行: npx tsx --env-file=.env.local scripts/st2-loop.ts [--days=28 | --all | --all-if-empty] [--day=YYYY-MM-DD] [--json[=<道>]] [--write] [--no-import] [--max-write=5]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { importQuestionPredictions, secondTakeuchiPredictOn } from "../app/lib/second-takeuchi-import-server";
import { thoughtsWithKbHeir } from "../app/lib/kb-heir-server";
import { thoughtKbHeirLine } from "../app/lib/kb-heir";
import { scorePickThoughts } from "./lib/pick-thought-score-run";
import { questionPrediction, isOwnerAnswered, type QuestionRowIn, type St2Prediction } from "../app/lib/second-takeuchi-records";
import { replyCompletionFrom, COMPLETION_WINDOW_DAYS } from "./lib/owner-model-metrics";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { readProdMissLayers, readMissLayerTree } from "./lib/miss-layer-read";
import { keepHumanVerdicts, type ExistingPrediction } from "./lib/thought-exam";
import { qdWriteOk, upsertQdGroups } from "./lib/quality-daily-write";
import {
  actsOf, askListOf, customerGistOf, draftsOf, hasCustomerGist, freeTextCostLine, freeTextJobsOf, loopCountsOf, loopLineOf, loopQdRows, nightWindowMs, questionMissInOf, sendMissLinkOf, tpoGistOf, unscoredCountsOf, watchPredictionOf,
  ST2_ASK_FALLBACK, ST2_ASK_MAX, ST2_LOOP_METRICS, ST2_WATCH_PREDICTED_BY, type AskSourceIn, type PredRowLite, type QuestionLite, type SendMissIn, type St2WriteInfo, type ThoughtLite, type WatchTurnLite,
} from "./lib/st2-loop";
import {
  askedThoughtIdsOf, explicitUseIdsOf, lifecycleOf, loopEvidenceOf, questionAddCand, questionFixCand, sendAddCand, skipCountsOf, verifyAskOf, writePlanOf,
  ST2_LOOP_CREATED_BY, ST2_WRITE_MAX, type KbLite, type QuestionFull, type QuestionMaterial, type RecordLite, type SendTurnLite, type ThoughtFull, type WriteCand, type WriteSkip,
} from "./lib/st2-thought-write";

const arg = (k: string) => process.argv.find((a) => a === `--${k}` || a.startsWith(`--${k}=`));
const val = (k: string) => { const a = arg(k); return a && a.includes("=") ? a.slice(a.indexOf("=") + 1) : undefined; };
const D = 86_400_000;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const jstHour = (ms: number) => new Date(ms + 9 * 3_600_000).getUTCHours();
const SOURCE = ST2_LOOP_CREATED_BY;
const ALL_FROM = "2026-07-01T00:00:00+09:00";
const PRED_COLS = "target_kind, target_ref, predicted_by, predicted_at, basis_at, verdict, verdict_by, verdict_at, resolved_at, miss_layer, miss_thought_id, thought_ids, elements, confidence, predicted, actual, new_axis, note";
const THOUGHT_COLS = "id, kind, name, statement, when_yes, when_no, axis_values, rank, scenes, readers, status, version, supersedes, retired_by, evidence_record_ids, kb_ids, created_by, created_at, updated_at";
type PredRow = PredRowLite & { basis_at?: string | null; predicted?: string | null; actual?: string | null; new_axis?: string | null; note?: string | null };
type ThoughtRow = ThoughtLite & ThoughtFull & { kb_ids?: string[] | null };
type QRow = QuestionLite & QuestionFull;
type WatchX = WatchTurnLite & { staff_acts: string[] | null; draft_acts: string[] | null; tpo_label: string | null; brain_aix: string | null };
/** 考えの表へ書くか（既定 on・止める時は ST2_THOUGHT_WRITE=off。予想の行と同じく SECOND_TAKEUCHI_PREDICT が off なら書かない） */
const thoughtWriteOn = () => !/^(off|0|false|no)$/i.test(String(process.env.ST2_THOUGHT_WRITE ?? "").trim());

async function readPreds(sb: SupabaseClient): Promise<PredRow[]> {
  return fetchAllRows<PredRow>((f, t) => sb.from("takeuchi_predictions").select(PRED_COLS).order("id").range(f, t) as never, { label: "takeuchi_predictions（輪）", max: 50_000 });
}
async function readThoughts(sb: SupabaseClient): Promise<ThoughtRow[]> {
  return fetchAllRows<ThoughtRow>((f, t) => sb.from("takeuchi_thoughts").select(THOUGHT_COLS).order("id").range(f, t) as never, { label: "takeuchi_thoughts（輪）" });
}
async function readWatchExtra(sb: SupabaseClient, ids: readonly number[]): Promise<Map<number, WatchX>> {
  const out = new Map<number, WatchX>();
  type Raw = { id: number; customer_turn_at: string; brain_at: string | null; staff_first_at: string | null; verdict: string | null; scene_key: string | null; tpo_label: string | null; missing_acts: unknown; extra_acts: unknown; staff_acts: unknown; draft_acts: unknown; brain_aix: unknown; staff_aix: unknown };
  for (let i = 0; i < ids.length; i += 200) {
    const ch = ids.slice(i, i + 200);
    const { data, error } = await sb.from("line_watch_turns").select("id, customer_turn_at, brain_at, staff_first_at, verdict, scene_key, tpo_label, missing_acts:verdict_detail->missing_acts, extra_acts:verdict_detail->extra_acts, staff_acts:verdict_detail->staff_acts, draft_acts:verdict_detail->draft_acts, brain_aix:verdict_detail->brain_aix, staff_aix").in("id", ch);
    if (error) throw new Error(`line_watch_turns（輪）: ${error.message}`);
    for (const r of (data ?? []) as Raw[]) {
      const types = Array.isArray(r.staff_aix) ? r.staff_aix.map((x) => String((x as { aix_type?: unknown } | null)?.aix_type ?? "").trim()).filter(Boolean) : [];
      out.set(Number(r.id), {
        id: r.id, customer_turn_at: r.customer_turn_at, brain_at: r.brain_at, staff_first_at: r.staff_first_at, verdict: r.verdict, scene_key: r.scene_key, missing_acts: r.missing_acts, extra_acts: r.extra_acts, staff_aix_types: types,
        staff_acts: Array.isArray(r.staff_acts) ? actsOf(r.staff_acts) : null, draft_acts: Array.isArray(r.draft_acts) ? actsOf(r.draft_acts) : null, tpo_label: r.tpo_label, brain_aix: typeof r.brain_aix === "string" ? r.brain_aix : null,
      });
    }
  }
  return out;
}
/** 案の元の記録（伏せた答え・決め・番）と決めの札（数十行だけ） */
async function readMaterials(sb: SupabaseClient, originRefs: readonly string[], kbIds: readonly string[]): Promise<{ recs: Map<string, RecordLite>; kbs: Map<string, KbLite> }> {
  const recs = new Map<string, RecordLite>(), kbs = new Map<string, KbLite>();
  const refs = [...new Set(originRefs)];
  for (let i = 0; i < refs.length; i += 100) {
    const { data, error } = await sb.from("takeuchi_records").select("id, origin_ref, quote, verbatim, scene, kb_ids").in("origin_ref", refs.slice(i, i + 100)).is("retired_at", null);
    if (error) throw new Error(`takeuchi_records（輪）: ${error.message}`);
    for (const r of (data ?? []) as RecordLite[]) recs.set(r.origin_ref, r);
  }
  const ks = [...new Set(kbIds.filter(Boolean))];
  for (let i = 0; i < ks.length; i += 100) {
    const { data, error } = await sb.from("system_design_thinking").select("id, title, tags, is_current").in("id", ks.slice(i, i + 100));
    if (error) throw new Error(`system_design_thinking（輪）: ${error.message}`);
    for (const r of (data ?? []) as KbLite[]) kbs.set(r.id, r);
  }
  return { recs, kbs };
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
  const now = Date.now(), nowIso = new Date(now).toISOString();
  const mainLag = String(process.env.SELF_IMPROVE_MAIN_LAG ?? "").trim() === "2" ? 2 : 1;
  // 主の日＝晩の日（正午より前は前の日・後はその日＝流れの点検の晩の鍵 nightKeyOf と同じ）。晩の鎖は 0時の前にも後にも回る＝
  //   「今-1日」だと 0時の前に回った晩が前の前の日の行になり、朝の点検（NIGHT_JOBS の昨夜の鍵とその次の日）から外れる。朝の手の回しは今まで通り前の日
  const mainDay = val("day") ?? jstDay(now - (mainLag === 2 ? 2 * D : 12 * 3_600_000));
  const days = Math.max(1, Math.min(200, Math.floor(Number(val("days") ?? COMPLETION_WINDOW_DAYS)) || COMPLETION_WINDOW_DAYS));
  const maxWrite = Math.max(0, Math.min(20, Math.floor(Number(val("max-write") ?? ST2_WRITE_MAX)) || 0));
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
  if (wantWrite && !predictOn) console.error("SECOND_TAKEUCHI_PREDICT=off: 予想の行（問いの取り込み直し・本番の番）と考えの表は書かない（quality_daily の4行だけ書く）");
  const imp = wantWrite && predictOn && !arg("no-import") ? await importQuestionPredictions(sb, { sinceIso: "2000-01-01T00:00:00Z", write: true }) : null;
  if (imp && !imp.ok) { console.error(`問いの予想の取り込み: 落ちた（${imp.errors.slice(0, 2).join("／")}）`); process.exitCode = 1; } // 晩の鎖の記録に「落ちた」と出す（続きの数えは回す）
  const qs = await fetchAllRows<QRow>((f, t) => sb.from("owner_questions").select("id, topic, status, answer, answered_at, owner_verdict, recommended, ai_verdict, options, ref_watch_turn_id, created_at, kb_id").order("id").range(f, t) as never, { label: "owner_questions（輪）" });
  let thoughts = await readThoughts(sb);
  // 2027-01-02 作業員W1（#2235・統括役の頼み 3）: 考えの根拠の決め（kb_ids）は、読む時に退役の今の後継ぎへも読み替えて結ぶ（元の id は残す・app/lib/kb-heir.ts）。
  //   読み替えた写しは結ぶ所（dry の取り込みの作り直し simulateAfter）だけに渡す。書く所（考えの新しい版・行き先）は元の kb_ids のまま。
  //   書く晩は取り込み（importQuestionPredictions）が同じ読み替えで結ぶ。数は「切れた（後継ぎの無い退役）」だけが直す物
  const kbHeir = await thoughtsWithKbHeir(sb, thoughts);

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
  const after: PredRow[] = wantWrite ? (predictOn ? await readPreds(sb) : before) : simulateAfter(before, kept.rows, qs, kbHeir.rows);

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

  // 2b 考えの表へ書く（行き先 → 今晩の案 → 門 → 上限）
  const qDraftRefs = drafts.filter((d) => d.from === "問い").flatMap((d) => d.refs);
  const sDraftRefs = drafts.filter((d) => d.from === "本番の番").flatMap((d) => d.refs);
  const qKbIds = qDraftRefs.map((ref) => String(qById.get(ref.replace(/^oq:/, ""))?.kb_id ?? "")).filter(Boolean);
  const mat = await readMaterials(sb, [...qDraftRefs, ...qKbIds.map((k) => `kb:${k}`), ...sDraftRefs], qKbIds);
  const matOf = (ref: string): QuestionMaterial | null => {
    const q = qById.get(ref.replace(/^oq:/, ""));
    if (!q) return null;
    const kb = q.kb_id ? mat.kbs.get(String(q.kb_id)) ?? null : null;
    const kr = q.kb_id ? mat.recs.get(`kb:${q.kb_id}`) : undefined;
    return { q, rec: mat.recs.get(ref) ?? null, kb, kbRecIds: kr ? [kr.id] : [] };
  };
  const existing = new Set(thoughts.map((t) => t.id));
  const used = loopEvidenceOf(thoughts); // 輪の考え（退いた物も）の根拠の答え＝同じ答えから次の晩にまた版を作らない
  const sendByRef = new Map(sendRows.map((r) => [r.target_ref, r] as const));
  const sceneTurnsOf = (scene: string): SendTurnLite[] => [...extra.values()].filter((w) => w.scene_key === scene).map((w) => ({ id: String(w.id), at: w.customer_turn_at, staff_acts: w.staff_acts, draft_acts: w.draft_acts }));
  const cands: Array<WriteCand | WriteSkip> = drafts.map((d) => {
    if (d.from === "問い") {
      const mats = d.refs.map(matOf).filter((x): x is QuestionMaterial => !!x);
      return d.act === "直す" ? questionFixCand(d, mats, { base: thoughts.find((t) => t.id === d.thought), thoughts, existing, used }) : questionAddCand(d, mats, { existing, nowIso, used });
    }
    const r0 = sendByRef.get(d.refs[0]);
    const scene = String(elOf(r0 ?? ({} as PredRow)).scene ?? "");
    const recs = d.refs.map((ref) => mat.recs.get(ref)).filter((x): x is RecordLite => !!x);
    // 場面の要点の無い場面（AIX の場面）は「記録が無い」の字を言い分に入れない＝sendAddCand が場面の名前（AIX はボタンの名前）で書く
    const gs = { scene, customer: null };
    return sendAddCand(d, {
      scene, missing: actsOf(elOf(r0 ?? ({} as PredRow)).missing_acts), extra: actsOf(elOf(r0 ?? ({} as PredRow)).extra_acts), sceneTurns: sceneTurnsOf(scene),
      recIds: recs.map((x) => x.id), recScenes: recs.map((x) => String(x.scene ?? "")), gist: hasCustomerGist(gs) ? customerGistOf(gs) : null, existing,
    });
  });
  const plan = writePlanOf(cands, maxWrite);
  const life = lifecycleOf({ thoughts, preds: after, qs });
  const writeOn = wantWrite && predictOn && thoughtWriteOn();
  let thoughtsWritten = 0, lifeDone = 0;
  const writeErrors: string[] = [];
  if (writeOn) {
    // 行き先を先に（今晩書く版の元が、同じ晩に確かになった版で退く事はない＝直しの版が確かめ待ちの元には版を作らない）
    for (const c of life.changes) {
      const q = c.to === "confirmed"
        ? sb.from("takeuchi_thoughts").update({ status: "confirmed", confirmed_by: `${c.by}:${c.refs[c.refs.length - 1] ?? ""}`, confirmed_at: nowIso, updated_at: nowIso }).eq("id", c.id).eq("created_by", SOURCE).eq("status", "hypothesis")
        : sb.from("takeuchi_thoughts").update({ status: "retired", retired_by: c.by, retired_reason: c.reason, updated_at: nowIso }).eq("id", c.id).is("retired_by", null);
      const { data, error } = await q.select("id");
      if (error) writeErrors.push(`行き先 ${c.id}: ${error.message}`); else lifeDone += (data ?? []).length;
    }
    if (plan.write.length) {
      const { data, error } = await sb.from("takeuchi_thoughts").upsert(plan.write.map((c) => ({ ...c.row, created_at: nowIso, updated_at: nowIso })), { onConflict: "id", ignoreDuplicates: true }).select("id");
      if (error) writeErrors.push(`書く: ${error.message}`); else thoughtsWritten = (data ?? []).length;
    }
    if (writeErrors.length) { console.error(`考えの表: 書けなかった（${writeErrors.slice(0, 2).join("／")}）`); process.exitCode = 1; }
    thoughts = await readThoughts(sb);
  } else {
    // dry（と書かない晩）は、書いた後の形を作って数える・確かめの問いを作る（表は変えない）
    const byId = new Map<string, ThoughtRow>(thoughts.map((t) => [t.id, { ...t }] as [string, ThoughtRow]));
    for (const c of life.changes) { const t = byId.get(c.id); if (t) { t.status = c.to; t.updated_at = nowIso; if (c.to === "retired") t.retired_by = c.by; } }
    for (const c of plan.write) if (!byId.has(c.row.id)) byId.set(c.row.id, { ...c.row, created_at: nowIso, updated_at: nowIso } as unknown as ThoughtRow);
    thoughts = [...byId.values()];
  }
  const writeInfo: St2WriteInfo = {
    written: writeOn ? thoughtsWritten : 0, confirmedNew: writeOn ? plan.write.filter((c) => c.row.status === "confirmed").length : 0,
    promoted: writeOn ? life.changes.filter((c) => c.to === "confirmed").length : 0, retired: writeOn ? life.changes.filter((c) => c.to === "retired").length : 0,
    warns: life.warns.length, skipped: skipCountsOf(plan.skipped), ids: plan.write.map((c) => c.row.id),
  };

  // 2c 試験のブレインの予想で考えを採点（#2235 B・2027-01-02 作業員W1・正本 scripts/lib/pick-thought-score.ts）: 前の晩までの予想の控え（exam-brain/pick-<晩>.json）を
  //   1本ずつの組（one-only）の結果と照らし、根拠の考えを番ごとに1回数えて hit_n・miss_n・last_scored_at へ（考えの試験の控えの数と足した値・書くのは考えの表と同じ門）
  const pickScore = await scorePickThoughts(sb, { cacheRoot: examCacheRoot(), nowMs: now, write: writeOn });
  if (pickScore.error && writeOn) process.exitCode = 1;

  // 5 毎日の4問（問いのある番は外す・書いた仮があれば1問はその確かめ）
  const asked = new Set(qs.filter((q) => q.ref_watch_turn_id != null && q.status !== "obsolete").map((q) => `turn:${q.ref_watch_turn_id}`));
  const askSrc: AskSourceIn[] = sendLinks.map(({ r, l }) => {
    const w = extra.get(Number(r.target_ref.replace(/^turn:/, "")));
    return {
      ref: r.target_ref, scene: elOf(r).scene ?? null, typeKey: String(elOf(r).type_key ?? ""), layer: elOf(r).layer ?? null, link: l.link, candidates: l.candidates,
      actual: String(r.actual ?? ""), predicted: String(r.predicted ?? ""), at: String(r.basis_at ?? r.predicted_at ?? ""),
      missing: actsOf(elOf(r).missing_acts), extra: actsOf(elOf(r).extra_acts), customer: tpoGistOf(w?.tpo_label), staffAix: w?.staff_aix_types ?? [], draftAix: w?.brain_aix ?? null,
    };
  });
  const nameById = new Map(thoughts.map((t) => [t.id, String(t.name ?? "").trim() || null] as const));
  const stById = new Map(thoughts.map((t) => [t.id, String(t.statement ?? "").trim() || null] as const));
  const thoughtIds = thoughts.map((t) => t.id);
  const effectsById = new Map(plan.write.map((c) => [c.row.id, c.refs.map((x) => x.replace(/^(oq|turn):/, "").slice(0, 8))] as const));
  const verify = verifyAskOf({ thoughts, asked: askedThoughtIdsOf(qs, thoughtIds), effectsOf: (id) => effectsById.get(id) ?? [] });
  const asks = [...askListOf(askSrc, { asked, nameOf: (id) => nameById.get(id) ?? null, statementOf: (id) => stById.get(id) ?? null, fallback: ST2_ASK_FALLBACK, max: verify ? ST2_ASK_MAX - 1 : ST2_ASK_MAX }), ...(verify ? [verify] : [])];

  // 4 物差し（ア〜エ）・エは、はっきり使った考えだけ（（id）の字・thought_ids）
  const { data: prevUsed } = await sb.from("quality_daily").select("value").eq("metric", ST2_LOOP_METRICS.usedHit).eq("scope", "takeuchi").lt("day", mainDay).order("day", { ascending: false }).limit(1);
  const usedHitBefore = ((prevUsed ?? []) as Array<{ value: number | string | null }>)[0]?.value;
  const w = nightWindowMs(mainDay);
  const counts = loopCountsOf({
    before, after, thoughts, dayStartMs: w.start, dayEndMs: w.end, sendLinks: sendLinks.map((x) => x.l), usedHitBefore: usedHitBefore == null ? null : Number(usedHitBefore),
    usedOf: (r) => explicitUseIdsOf(r, qById, thoughtIds),
  });
  const extraInfo = { unscored, freeText: freeText.length, asks: asks.length, drafts: { fix: drafts.filter((d) => d.act === "直す").length, add: drafts.filter((d) => d.act === "足す").length }, write: writeInfo };
  const qd = loopQdRows(mainDay, counts, extraInfo);
  const line = loopLineOf(counts, extraInfo);

  const answeredQ = qs.filter((q) => isOwnerAnswered(q)).length;
  const j = arg("json");
  if (j) {
    const out = j.includes("=") ? resolve(j.slice(j.indexOf("=") + 1)) : join(examCacheRoot(), "st2-loop", `${mainDay}.json`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({
      day: mainDay, made_at: nowIso, write: wantWrite, predict_on: predictOn, window: { from: fromIso, to: toIso, all }, read: prod.read,
      counts, unscored, questions: { n: qs.length, answered: answeredQ }, kb_heir: kbHeir.stat ?? { error: kbHeir.error },
      pick_score: { line: pickScore.line, error: pickScore.error, written: pickScore.written, unknown: pickScore.unknown, nights: pickScore.scored.map((s) => ({ night: s.night, based_on: s.basedOn, counts: s.counts, add: s.add })) },
      import: imp ? { ok: imp.ok, built: imp.built, written: imp.written, verdicts: imp.verdicts, kept_human: imp.keptHumanVerdict } : null,
      watch: { marks: prod.marks.length, rows: kept.rows.length, kept_human: kept.kept, written: watchWritten },
      free_text: { n: freeText.length, cost_line: freeTextCostLine(freeText.length), items: freeText },
      send_misses: sendLinks.map(({ r, l }) => ({ turn: r.target_ref.replace(/^turn:/, ""), layer: elOf(r).layer ?? null, link: l.link, candidates: l.candidates, type_key: elOf(r).type_key ?? null })),
      drafts,
      thought_write: {
        on: writeOn, max: maxWrite, info: writeInfo, errors: writeErrors,
        plan: plan.write.map((c) => ({ id: c.row.id, act: c.act, from: c.from, status: c.row.status, supersedes: c.row.supersedes, name: c.row.name, refs: c.refs.map((x) => x.replace(/^(oq|turn):/, "").slice(0, 8)), effects: c.effects, note: c.note })),
        skipped: plan.skipped.map((s) => ({ group: s.group, why: s.why, refs: s.refs.map((x) => x.replace(/^(oq|turn):/, "").slice(0, 8)) })),
        life: life.changes, warns: life.warns,
      },
      asks,
    }, null, 1));
    console.log(`json: ${out}`);
  }
  console.log(line);
  console.log(`  ${thoughtKbHeirLine(kbHeir.stat, kbHeir.error)}`);
  console.log(`  ${pickScore.line}`);
  for (const c of plan.write) console.log(`  書く${writeOn ? "" : "（dry）"}: ${c.row.id}（${c.act}・${c.from}・${c.row.status === "confirmed" ? "確か" : "仮"}${c.row.supersedes ? `・元 ${c.row.supersedes}` : ""}・効く外れ ${c.effects}）${c.note}`);
  for (const c of life.changes) console.log(`  行き先${writeOn ? "" : "（dry）"}: ${c.id} → ${c.to === "confirmed" ? "確か" : "退く"}（${c.reason}）`);
  for (const x of life.warns) console.log(`  ⚠ 確かの考えが2回続けて外れ: ${x.id}（${x.refs.join("・")}）＝統括役が読む`);
  for (const [i, a] of asks.entries()) {
    console.log(`  問${i + 1}（${a.kind}・自信 ${a.confidence}・効く外れ ${a.effects.length}: ${a.effects.slice(0, 6).join("・")}${a.effects.length > 6 ? "…" : ""}${a.turn ? `・番 ${a.turn}` : ""}）${a.question}`);
    console.log(`    選択肢: ${a.options.join(" ／ ")}｜予想（控え）: ${a.predicted}`);
  }
  if (wantWrite) {
    const rs = await upsertQdGroups(sb, [{ label: "第2の竹内の輪", rows: qd.map((r) => ({ ...r, source: SOURCE })) }]);
    if (!qdWriteOk(rs)) process.exitCode = 1;
    console.log(`書いた: 問いの予想 ${imp?.written ?? 0}行（取り込み直し）・本番の番 ${watchWritten}行・考え ${thoughtsWritten}本（行き先 ${lifeDone}）・quality_daily ${qd.length}行`);
  } else console.log(`（dry: 書いていない・本番の番 ${kept.rows.length}行・考え ${plan.write.length}本と行き先 ${life.changes.length}・quality_daily ${qd.length}行の予定）`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
