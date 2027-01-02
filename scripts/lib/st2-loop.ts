// scripts/lib/st2-loop.ts — 第2の竹内が外れから育つ輪（採点 → 外れ → 考え → 次の予想）の1日の組み立て（純関数・DB/LLM なし）
//
// 2027-01-02 作業員W1（台帳 #1667 ①②・#1882 ④・#2227・統括役 01/02 14時台「#2235 の仕分けより先に、第2の竹内が外れから育つ輪をつなぐ」・
//   竹内さん 01/02 14時台「第2の竹内も強化されるようになっとんか…外れてる部分をちゃんと原因見つけて強化する…毎日俺にまとめて聞いてもらってもいい…
//   できる限り自動で自立して」）。台本は scripts/st2-loop.ts（晩の鎖・LLM 0）。
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 毎日の輪＝順に行う手（1 採点 → 2 外れ→考え → 3 竹内さん本人の番の予想の行 → 4 次の予想で使われて当たったか → 5 毎日の4問）。
//      2 の中は分かれ道（考えに結べた／考えが無い／考えの外＝土台・届き・書き手・正解の揺れ／本番は考えが届いていない）。5 の答えは同じ日に 1 へ戻る
//      （4問には ai_verdict の形の予想を付ける＝統括役が問いに写せば、朝の取り込み（cron second-takeuchi-data）と st2-loop がそのまま採点する）。
//   ② 前提: 入口は takeuchi_predictions（問いの予想は cron が毎朝 5:20 に owner_questions から書く・人の採点は上書きしない）と、
//      本番の見張りの竹内さん本人の番（reply_match_28d と同じ番・外れの層 app/lib/miss-layer・7b20422b6）。
//      本番のブレインは考えの表を読まない＝本番の番の外れは「考えが届いていない」。候補の考え（一手の違いの語が名前・文・軸の値にある考え）は持つが、
//      miss_thought_id は書かない（使っていない考えを「違った」とは言えない）。問いの外れは、予想の欄の（id）・決めの id8・考えの名前から結ぶ
//      （app/lib/second-takeuchi-records の missThoughtLinkOf・取り込みが書く）。
//   ③ 入れ物: 予想の行は takeuchi_predictions の今ある列（target_kind send・target_ref turn:<見張りの番の id>・predicted_by watch.brain・DDL なし＝CHECK に send がある）。
//      物差しは quality_daily の4行（scope takeuchi）: ア st2_loop:scored_new・イ st2_loop:miss_linked・ウ st2_loop:thoughts_changed・エ st2_loop:thought_used_hit。
//      エが 0 の日も 0 と書く（統括役 01/02「エが増えて初めて育っていると言える」）。
//      一覧（自由文を夜の DeepSeek で選択肢に当てる・直す／足す案・毎日の4問）は exam-cache/st2-loop/<主の日>.json（id・場面・一手の種類・数だけ・本文なし）。
//   ④ 言い直し: 「答えや送信が来たら採点し、外れたらどの考えが違ったか（無ければ考えが無い）を番ごとに残し、直した考えが次の予想で使われて当たったかを毎朝数える。
//      分からない番は毎日4問までの選択式にして竹内さんに聞き、答えを同じ日に採点へ戻す」
// テスト: scripts/lib/__tests__/st2-loop.test.ts
import { isOwnerAnswered, type St2MissLayer, type St2Prediction } from "../../app/lib/second-takeuchi-records";
import { MISS_LAYER_JA, type MissLayerId, type MissLayerMark } from "../../app/lib/miss-layer";
import { OWNER_VERDICTS } from "./takeuchi-model";
import { ST2_THOUGHT_CREATED_BY, ST2_WORK_SCENE } from "./second-takeuchi-thoughts";

const D = 86_400_000;
const iso = (s: unknown): string | null => (typeof s === "string" && Number.isFinite(Date.parse(s)) ? new Date(s).toISOString() : null);
const s0 = (x: unknown) => String(x ?? "").trim();

// ─── 入力の形（DB の列の一部・本文は持たない） ────────────────────────────────────────────────────────
export type PredRowLite = {
  target_kind: string; target_ref: string; predicted_by: string; predicted_at?: string | null;
  verdict: string | null; verdict_by?: string | null; verdict_at?: string | null; resolved_at?: string | null;
  miss_layer?: string | null; miss_thought_id?: string | null; thought_ids?: ReadonlyArray<string> | null; elements?: Record<string, unknown> | null; confidence?: string | null;
};
export type QuestionLite = {
  id: string; status?: string | null; answer?: string | null; answered_at?: string | null; owner_verdict?: string | null;
  recommended?: string | null; ai_verdict?: string | null; options?: unknown; ref_watch_turn_id?: number | string | null; created_at?: string | null; kb_id?: string | null;
};
export type ThoughtLite = {
  id: string; kind?: string | null; name?: string | null; statement?: string | null; when_yes?: string | null; axis_values?: unknown;
  status?: string | null; version?: number | null; created_at?: string | null; updated_at?: string | null; created_by?: string | null; scenes?: ReadonlyArray<string> | null;
};
export type WatchTurnLite = {
  id: number | string; customer_turn_at: string; brain_at?: string | null; staff_first_at?: string | null; verdict: string | null; scene_key?: string | null;
  missing_acts?: unknown; extra_acts?: unknown; staff_aix_types?: ReadonlyArray<string> | null;
};

// ─── 1 採点できない訳 ────────────────────────────────────────────────────────────────────────
export const ST2_UNSCORED = ["答え待ち", "任せた", "問いが退いた", "問いが無い", "同じ問いの新しい行", "印が読めない", "自由文", "送信の採点待ち", "正解の揺れ", "試験の当てすぎを見る"] as const;
export type St2Unscored = (typeof ST2_UNSCORED)[number];
const KNOWN_OWNER_VERDICTS: ReadonlySet<string> = new Set<string>([...OWNER_VERDICTS, "任せた"]);
/** 採点の無い予想の行の訳（純関数・採点済みは null）。自由文＝答えはあるが印（ア〜・①〜）で始まらない＝夜の DeepSeek で選択肢に当てる一覧へ */
export function unscoredReasonOf(r: PredRowLite, q: QuestionLite | null, o: { refsWithAiVerdict: ReadonlySet<string> }): St2Unscored | null {
  if (r.verdict) return null;
  if (r.target_kind === "send") {
    if (r.predicted_by.startsWith("exam:")) return "試験の当てすぎを見る";
    return s0((r.elements as { layer?: unknown } | null | undefined)?.layer) === "set_aside" ? "正解の揺れ" : "送信の採点待ち";
  }
  if (!q) return "問いが無い";
  if (q.status === "obsolete") return "問いが退いた";
  if (r.verdict_by === "owner_verdict") return "任せた";
  if (!isOwnerAnswered(q)) return "答え待ち";
  if (r.predicted_by === "oq.recommended" && o.refsWithAiVerdict.has(r.target_ref)) return "同じ問いの新しい行";
  const ov = s0(q.owner_verdict);
  if (ov && !KNOWN_OWNER_VERDICTS.has(ov)) return "印が読めない";
  return "自由文";
}
export function unscoredCountsOf(rows: ReadonlyArray<PredRowLite>, qById: ReadonlyMap<string, QuestionLite>): Record<St2Unscored, number> {
  const out = Object.fromEntries(ST2_UNSCORED.map((k) => [k, 0])) as Record<St2Unscored, number>;
  const withAi = new Set(rows.filter((r) => r.predicted_by === "oq.ai_verdict").map((r) => r.target_ref));
  for (const r of rows) {
    const k = unscoredReasonOf(r, r.target_kind === "owner_question" ? qById.get(r.target_ref.replace(/^oq:/, "")) ?? null : null, { refsWithAiVerdict: withAi });
    if (k) out[k]++;
  }
  return out;
}

/** 自由文の答え → 夜の DeepSeek で選択肢に当てる一覧（id8・選択肢の数・答えの字数だけ） */
export type FreeTextJob = { ref8: string; predicted_by: string; options: number; answer_chars: number };
/** 1本の見込み（DeepSeek flash・入り 約1,100字＝不一致 $0.15/M・出 30字＝$0.6/M → 約 $0.0002・余裕を見て $0.0003） */
export const ST2_FREE_TEXT_USD_PER_ITEM = 0.0003;
export function freeTextJobsOf(rows: ReadonlyArray<PredRowLite>, qById: ReadonlyMap<string, QuestionLite>): FreeTextJob[] {
  const withAi = new Set(rows.filter((r) => r.predicted_by === "oq.ai_verdict").map((r) => r.target_ref));
  const out: FreeTextJob[] = [];
  for (const r of rows) {
    if (r.target_kind !== "owner_question") continue;
    const q = qById.get(r.target_ref.replace(/^oq:/, "")) ?? null;
    if (unscoredReasonOf(r, q, { refsWithAiVerdict: withAi }) !== "自由文" || !q) continue;
    out.push({ ref8: q.id.slice(0, 8), predicted_by: r.predicted_by, options: Array.isArray(q.options) ? q.options.length : 0, answer_chars: s0(q.answer).length });
  }
  return out.sort((a, b) => (a.ref8 < b.ref8 ? -1 : a.ref8 > b.ref8 ? 1 : 0));
}
export const freeTextCostLine = (n: number): string =>
  `自由文 ${n}本を夜の DeepSeek（flash）で選択肢に当てる見込み: 約 $${(n * ST2_FREE_TEXT_USD_PER_ITEM).toFixed(3)}（1本 約1,100字の入り・30字の出）`;

// ─── 3 竹内さん本人の番の予想の行（本番の見張り） ─────────────────────────────────────────────────────
export const ST2_WATCH_PREDICTED_BY = "watch.brain";
export const ST2_WATCH_VERDICT_BY = "rule:watch_verdict";
/** 本番の層 → 予想の行の外れの層（表の CHECK の6つ）。届き・土台の層は material・出口と書き手は style・考え方と分からないは空（考えの種類は 2 で決める）・外すは採点しない */
export const WATCH_MISS_LAYER: Readonly<Record<MissLayerId, St2MissLayer | null>> = {
  set_aside: null, no_decision: "material", station: "material", tree: "material", parts: "material", exit_writer: "style", thinking: null, unknown: null,
};
export const actsOf = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.map((y) => s0(y)).filter(Boolean))].sort() : []);
/** 一手の違いの型（場面＋足りない一手＋余分な一手）＝同じ型の外れをまとめる鍵 */
export function watchTypeKeyOf(t: Pick<WatchTurnLite, "scene_key" | "missing_acts" | "extra_acts">): string {
  const m = actsOf(t.missing_acts), e = actsOf(t.extra_acts);
  return `${s0(t.scene_key) || "（場面なし）"}｜足りない ${m.join("・") || "—"}｜余分 ${e.join("・") || "—"}`;
}
/**
 * 見張りの1番 → 予想の行（target_kind send・turn:<id>・watch.brain）。当たり＝見張りの判定 一致（same／same_meaning＝mark.ok）・外れ＝ほか・
 *   外す（正解の揺れ）は当たり外れを付けない。予想・答えの欄は場面と一手の種類の字だけ（本文は入れない）。thought_ids は空（本番は考えを読まない）
 */
export function watchPredictionOf(t: WatchTurnLite, mark: MissLayerMark): St2Prediction | null {
  const basis = iso(t.customer_turn_at);
  if (!basis || !/^\d+$/.test(s0(t.id))) return null;
  const miss = actsOf(t.missing_acts), extra = actsOf(t.extra_acts);
  const setAside = !mark.ok && mark.layer === "set_aside";
  const verdict = mark.ok ? "当たり" : setAside ? null : "外れ";
  const scene = s0(t.scene_key) || "（場面なし）";
  const aix = [...new Set((t.staff_aix_types ?? []).map(s0).filter(Boolean))];
  const actual = `竹内さん: ${scene}${aix.length ? `・AIX ${aix.join("・")}` : ""}`;
  const diff = [extra.length ? `余分 ${extra.map(actJa).join("・")}` : "", miss.length ? `足りない ${miss.map(actJa).join("・")}` : ""].filter(Boolean).join("／");
  const predicted = mark.ok ? `下書き: ${scene}（竹内さんと同じ）` : `下書き: ${diff || "一手は同じ・文が違う"}`;
  const brainAt = iso(t.brain_at), staffAt = iso(t.staff_first_at);
  const layer = mark.layer;
  return {
    target_kind: "send", target_ref: `turn:${s0(t.id)}`, basis_at: basis, predicted_at: brainAt ?? basis,
    made_before: !!brainAt && !!staffAt && Date.parse(brainAt) < Date.parse(staffAt),
    predicted, predicted_option: null, confidence: null,
    elements: {
      layer: layer ?? null, sub: mark.sub ?? null, brk: mark.brk ?? null, watch_verdict: s0(t.verdict) || null, scene: s0(t.scene_key) || null,
      missing_acts: miss, extra_acts: extra, type_key: watchTypeKeyOf(t), notes: mark.notes.slice(0, 6),
    },
    thought_ids: [], predicted_by: ST2_WATCH_PREDICTED_BY, model: null, cost_usd: 0,
    actual, resolved_at: verdict ? staffAt ?? basis : null, verdict,
    miss_layer: verdict === "外れ" && layer ? WATCH_MISS_LAYER[layer] : null, miss_thought_id: null,
    verdict_by: verdict ? ST2_WATCH_VERDICT_BY : null, verdict_at: verdict ? staffAt ?? basis : null, new_axis: null,
    note: `本番の見張り（${s0(t.verdict) || "—"}）・${layer ? `層 ${MISS_LAYER_JA[layer]}` : "一致"}${setAside ? "・正解の揺れ（採点しない）" : ""}`,
  };
}

// ─── 2 外れ → 考え ───────────────────────────────────────────────────────────────────────────
/** 一手の字（見張りの missing_acts・extra_acts の符号 → 竹内さんが読む字）。知らない符号はそのまま */
export const ACT_JA: Readonly<Record<string, string>> = {
  pickup_promise: "探す約束", pickup_done: "ピックアップ済みの知らせ", check_promise: "確認の約束", estimate_promise: "見積の約束", estimate_cover: "見積の添え書き",
  cost_amount: "費用の額", cost_items: "費用の内訳", viewing_datetime: "内覧の日時", viewing_date_ask: "内覧の日の問い", meeting_detail: "待ち合わせの詳細",
  apply_docs: "申込の書類", guarantor_detail: "保証人の詳細", photo: "写真",
};
export const actJa = (a: string): string => ACT_JA[a] ?? a;
/** 一手の違いの種類 → 考えの名前・軸の値・入る合図に探す語（候補を選ぶ語だけ・考えを決める物ではない。新しい考えが入ればその考えも拾う）。
 *  「確認」だけだと「確認の約束→何卒なし」の書き方の考えまで拾う（01/02 の dry で 8本）＝約束の返信と【確認した】の字で探す */
export const ACT_WORDS: Readonly<Record<string, readonly string[]>> = {
  pickup_promise: ["ピックアップ", "探す"], pickup_done: ["ピックアップ", "オススメ"], check_promise: ["約束の返信", "【確認した】"],
  estimate_promise: ["見積"], estimate_cover: ["見積"], cost_amount: ["費用"], cost_items: ["費用"],
  viewing_datetime: ["内覧"], viewing_date_ask: ["内覧"], meeting_detail: ["待ち合わせ", "内覧"],
  apply_docs: ["申込", "審査"], guarantor_detail: ["申込", "審査", "保証"], photo: ["写真"],
};
const thoughtText = (t: ThoughtLite): string => {
  let av = "";
  try { av = typeof t.axis_values === "string" ? t.axis_values : JSON.stringify(t.axis_values ?? ""); } catch { av = ""; }
  return `${s0(t.name)}｜${s0(t.when_yes)}｜${av}`;
};
/** 一手の違いが無い番（AIX の種類の違い・文だけの違い）は場面の字から探す語（AIX の符号と返信の場面の名前） */
export function sceneWordsOf(scene: string | null | undefined): string[] {
  const x = s0(scene), out: string[] = [];
  if (/viewing|内覧/.test(x)) out.push("内覧");
  if (/estimate|見積/.test(x)) out.push("見積");
  if (/property_check|check_result|確認/.test(x)) out.push("【確認した】", "約束の返信");
  if (/pickup|recommend|ピックアップ|オススメ/.test(x)) out.push("ピックアップ");
  if (/cost|費用/.test(x)) out.push("費用");
  if (/apply|申込|審査/.test(x)) out.push("申込");
  if (/条件/.test(x)) out.push("探す");
  if (/検討/.test(x)) out.push("検討");
  if (/了承|お礼/.test(x)) out.push("お礼");
  if (/質問/.test(x)) out.push("質問");
  return [...new Set(out)];
}
const isWork = (t: ThoughtLite) => (t.scenes ?? []).includes(ST2_WORK_SCENE);
/** 一手の違いの語（無ければ場面の語）を名前・入る合図・軸の値に持つお客様の番の考え（仕事の進め方の考えは入れない・退いた考えも入れない） */
export function actThoughtCandidates(acts: ReadonlyArray<string>, thoughts: ReadonlyArray<ThoughtLite>, scene: string | null = null): string[] {
  const byAct = [...new Set(acts.flatMap((a) => ACT_WORDS[a] ?? []))];
  const words = byAct.length ? byAct : sceneWordsOf(scene);
  if (!words.length) return [];
  return thoughts.filter((t) => t.status !== "retired" && !isWork(t) && words.some((w) => thoughtText(t).includes(w))).map((t) => t.id).sort();
}
export const ST2_SEND_LINK = ["考えが届いていない", "考えが無い", "考えの外", "正解の揺れ"] as const;
export type St2SendLink = (typeof ST2_SEND_LINK)[number];
/** 本番の番の外れ → 考えとの結び（純関数・miss_thought_id は書かない＝本番は考えを読まない） */
export function sendMissLinkOf(p: Pick<St2Prediction, "verdict" | "elements">, thoughts: ReadonlyArray<ThoughtLite>): { link: St2SendLink; candidates: string[] } | null {
  const el = (p.elements ?? {}) as { layer?: unknown; missing_acts?: unknown; extra_acts?: unknown; scene?: unknown };
  const layer = s0(el.layer);
  if (layer === "set_aside") return { link: "正解の揺れ", candidates: [] };
  if (p.verdict !== "外れ") return null;
  if (layer !== "thinking" && layer !== "unknown") return { link: "考えの外", candidates: [] };
  const c = actThoughtCandidates([...actsOf(el.missing_acts), ...actsOf(el.extra_acts)], thoughts, s0(el.scene) || null);
  return c.length ? { link: "考えが届いていない", candidates: c } : { link: "考えが無い", candidates: [] };
}

/** 直す・足すの案（1件から広げない: 同じ型の外れが2つ以上か、竹内さんの言葉に「いつも・全部」がある時だけ広い・確かさは狭い＝確か／広い＝仮説） */
export type St2Draft = {
  act: "直す" | "足す"; thought: string | null; candidates: string[]; kind_hint: string | null; group: string;
  refs: string[]; evidence_refs: string[]; kb8: string[]; breadth: "狭い" | "広い"; why_broad: string | null; certainty: "確か" | "仮説"; from: "問い" | "本番の番";
};
export const BROAD_WORDS_RE = /いつも|全部|すべて|全て|毎回/;
export type QuestionMissIn = { ref: string; q8: string; thought: string | null; how: string | null; kb8: string[]; candidates: string[]; miss_layer: string | null; broadWord: boolean; kbId8: string | null };
export type SendMissIn = { ref: string; typeKey: string; link: St2SendLink; candidates: string[]; scene: string | null };
const KIND_OF_LAYER: Readonly<Record<string, string>> = { axis: "axis", principle: "principle", order: "order", emphasis: "emphasis", style: "style" };
export function draftsOf(o: { questions: ReadonlyArray<QuestionMissIn>; sends: ReadonlyArray<SendMissIn> }): St2Draft[] {
  const out: St2Draft[] = [];
  const groups = new Map<string, QuestionMissIn[]>();
  for (const m of o.questions) {
    const k = m.thought ? `直す:${m.thought}` : `足す:${m.kb8[0] ?? m.kbId8 ?? m.q8}`;
    const xs = groups.get(k) ?? []; xs.push(m); groups.set(k, xs);
  }
  for (const [k, xs] of groups) {
    const broad = xs.length >= 2 || xs.some((x) => x.broadWord);
    out.push({
      act: k.startsWith("直す:") ? "直す" : "足す", thought: xs[0].thought, candidates: [...new Set(xs.flatMap((x) => x.candidates))], kind_hint: KIND_OF_LAYER[s0(xs[0].miss_layer)] ?? null,
      group: k, refs: xs.map((x) => x.ref), evidence_refs: xs.map((x) => x.ref), kb8: [...new Set(xs.flatMap((x) => [...x.kb8, ...(x.kbId8 ? [x.kbId8] : [])]))],
      breadth: broad ? "広い" : "狭い", why_broad: xs.length >= 2 ? `同じ型の答え ${xs.length}` : xs.some((x) => x.broadWord) ? "竹内さんの言葉に「いつも・全部」" : null,
      certainty: broad && !xs.some((x) => x.broadWord) ? "仮説" : "確か", from: "問い",
    });
  }
  const sg = new Map<string, SendMissIn[]>();
  for (const m of o.sends) {
    if (m.link !== "考えが届いていない" && m.link !== "考えが無い") continue;
    const xs = sg.get(m.typeKey) ?? []; xs.push(m); sg.set(m.typeKey, xs);
  }
  for (const [k, xs] of sg) {
    const c = [...new Set(xs.flatMap((x) => x.candidates))].sort();
    const broad = xs.length >= 2;
    out.push({
      act: c.length ? "直す" : "足す", thought: c.length === 1 ? c[0] : null, candidates: c, kind_hint: null, group: k,
      refs: xs.map((x) => x.ref), evidence_refs: xs.map((x) => x.ref), kb8: [], breadth: broad ? "広い" : "狭い",
      why_broad: broad ? `同じ型の番 ${xs.length}` : null, certainty: broad ? "仮説" : "確か", from: "本番の番",
    });
  }
  return out.sort((a, b) => b.refs.length - a.refs.length || (a.group < b.group ? -1 : a.group > b.group ? 1 : 0));
}

// ─── 5 毎日の4問（形・統括役 01/02「自信が低い・外れの多い型に効く・まだ答えが無い の順・1問ごとに 予想・自信・どの外れに効くか」） ─────────────
export const ST2_ASK_MAX = 4;
/** 候補の考えが無い番の選択肢（お客様の段・こちらが確かに言えるか・お客様の温度＝外れの訳に一番多く出る軸 3つ） */
export const ST2_ASK_FALLBACK: readonly string[] = ["ax:stage", "ax:certainty", "ax:temperature"];
export type St2AskKind = "迷った" | "根が分からない" | "正解が割れた" | "考えの確かめ";
/** 1問（question は竹内さんが読む文＝場面の要点 → 竹内さんの一手 → 下書きの一手 → 聞く事1つ。番の番号・型の名・予想は入れない＝turn・type_key・ai_verdict は控え） */
export type St2AskItem = {
  kind: St2AskKind; turn: string; scene: string | null; type_key: string; question: string; options: string[]; recommended: null;
  predicted: string; confidence: "低" | "中"; effects: string[]; ai_verdict: string; candidates: string[]; topic: string;
};
/**
 * missing＝竹内さんが入れて下書きに無かった一手・extra＝下書きが入れて竹内さんが入れなかった一手（見張りの符号・無ければ予想の欄の字で問う）。
 *   customer＝お客様の番の要点（tpoGistOf・場面の字から・本文は読まない）・staffAix＝竹内さんが送った AIX の種類・draftAix＝下書き（ブレイン）の AIX
 */
export type AskSourceIn = {
  ref: string; scene: string | null; typeKey: string; layer: string | null; link: St2SendLink | null; candidates: string[]; actual: string; predicted: string; at: string;
  missing?: ReadonlyArray<string>; extra?: ReadonlyArray<string>; customer?: string | null; staffAix?: ReadonlyArray<string>; draftAix?: string | null;
};
const MARKS = ["ア", "イ", "ウ", "エ"] as const;
const bare = (id: string) => id.slice(id.indexOf(":") + 1);
/** 一手の違いを「入れる・入れない」の字に（put＝入れる一手・drop＝入れない一手）。違いが無ければ空 */
export function putDropJa(put: ReadonlyArray<string>, drop: ReadonlyArray<string>, past = false): string {
  const p = past ? "を入れた" : "を入れる", d = past ? "を入れなかった" : "を入れない";
  return [put.length ? `${[...new Set(put)].map(actJa).join("・")}${p}` : "", drop.length ? `${[...new Set(drop)].map(actJa).join("・")}${d}` : ""].filter(Boolean).join("・");
}
/** AIX の種類 → 竹内さんが読むボタンの名前（正本は app/lib/aix-button-view.ts の BRAIN_AIX_LABELS・試験が同じ字か見る。静的な字なので写しを持つ＝重い import を避ける） */
export const AIX_BUTTON_JA: Readonly<Record<string, string>> = {
  estimate_sheet: "見積書送る", property_check_result: "物件確認した", acknowledge_check: "確認します", viewing_invite: "内覧日調整", meeting_place: "待ち合わせ",
  application_push: "申込へ！", property_send: "物件ピックアップ", property_recommendation: "物件オススメ", condition_hearing: "条件ヒアリング", followup_revive: "追客する",
  greeting_viewing: "内覧挨拶", property_search: "物件を探す", cost_explain: "初期費用を説明", cost_breakdown: "初期費用について", phone_call: "電話をかける",
  guarantor_info: "保証会社について", zenryoku_support: "全力サポート",
};
const aixJa = (t: string) => `AIX【${AIX_BUTTON_JA[t] ?? t}】`;
/** 見張りの場面の字 → お客様の番の要点（個人の情報なし・本番の文は読まない）。知らない場面は場面の字のまま */
export const SCENE_GIST: Readonly<Record<string, string>> = {
  "返信:条件提示": "お客様が探す条件を伝えた番", "返信:質問": "お客様が質問した番", "返信:検討中・一時保留": "お客様が「検討します」と保留した番",
  "返信:短い了承・お礼": "お客様が短いお礼・了承だけを返した番", "返信:内覧調整": "内覧の日時や場所を調整している番", "返信:物件への反応": "お客様が送った物件に反応した番",
  "返信:持ち込み物件": "お客様が自分で見つけた物件を送ってきた番",
};
const BEFORE_JA: Readonly<Record<string, string>> = {
  物件送付: "物件を送った", 募集状況の確認結果報告: "募集状況の確認の結果を伝えた", 内覧打診: "内覧に誘った", 申込打診: "申込に誘った", 見積送付: "見積を送った",
};
const TURN_JA: Readonly<Record<string, string>> = {
  検討中: "「検討します」と保留した", 質問: "質問した", "質問＋検討中": "質問しつつ「検討します」と返した", その他: "返事をした", お礼: "お礼を返した",
};
/**
 * tpo の字（例「検討中フォロー（往復: 物件送付 → 検討中｜台帳: …／ピックアップ約束なし／…」）→ お客様の番の要点の1文（純関数）。
 *   使うのは 往復（前のこちらの一手 → お客様の番の種類）と約束・見積・内覧の状態の語だけ。数・時刻・名前は捨てる（数字を含む語は使わない）
 */
export function tpoGistOf(tpo: string | null | undefined): string | null {
  const t = s0(tpo);
  if (!t) return null;
  const m = /往復:\s*([^→｜]+?)\s*→\s*([^｜。）]+)/.exec(t);
  const before = m ? m[1].trim() : "", turn = m ? m[2].trim() : "";
  if (!before || !turn || /[0-9０-９]/.test(before + turn)) return null;
  const flags: string[] = [];
  if (/ピックアップ約束未履行/.test(t)) flags.push("探す約束をまだ果たしていない"); else if (/ピックアップ約束なし/.test(t)) flags.push("探す約束はしていない");
  if (/確認約束未履行/.test(t)) flags.push("確認の約束をまだ果たしていない"); else if (/確認約束報告済/.test(t)) flags.push("確認の結果は伝えた");
  if (/見積送付済/.test(t)) flags.push("見積は送った");
  if (/内覧=実施済み/.test(t)) flags.push("内覧は済んだ");
  return `こちらが${BEFORE_JA[before] ?? `「${before}」の`}後に、お客様が${TURN_JA[turn] ?? `「${turn}」の返事をした`}番${flags.length ? `（${flags.join("・")}）` : ""}`;
}
/** お客様の番の要点が無い時の字（AIX の場面の番で tpo が無い等。下書きの AIX は次の文が言う＝場面の字を繰り返さない） */
export const NO_GIST = "お客様の番（お客様の言葉の要点の記録が無い）";
/** お客様の番の要点（tpo の1文 → 返信の場面の字 → 知らない返信の場面の字そのまま → 記録が無い） */
export function customerGistOf(s: Pick<AskSourceIn, "customer" | "scene">): string {
  const c = s0(s.customer);
  if (c) return c;
  const sc = s0(s.scene);
  if (SCENE_GIST[sc]) return SCENE_GIST[sc];
  if (/^返信:./.test(sc)) return `お客様の番（場面: ${sc.replace(/^返信:/, "")}）`;
  return NO_GIST;
}
/** 要点が場面の分かる字か（tpo か返信の場面の字）＝竹内さんが問いだけで答えられる（4問の並びで同じ数なら先に出す） */
export const hasCustomerGist = (s: Pick<AskSourceIn, "customer" | "scene">): boolean => customerGistOf(s) !== NO_GIST;
/**
 * 竹内さんの一手・下書きの一手の1文ずつ（一手の符号と AIX の種類だけ・本文も場面の符号も出さない）。
 *   下書きの AIX（見張りの brain_aix）が無い番は「返信にした」とは言わない（28日で AIX を送った番の 107 は brain_aix が空＝記録が無いだけの事がある）
 */
export function sidesJaOf(s: Pick<AskSourceIn, "missing" | "extra" | "staffAix" | "draftAix">): { staff: string; draft: string } {
  const missing = [...new Set(s.missing ?? [])], extra = [...new Set(s.extra ?? [])];
  const staffAix = [...new Set((s.staffAix ?? []).map(s0).filter(Boolean))], draftAix = s0(s.draftAix);
  const j = (xs: string[]) => xs.map((a) => `「${actJa(a)}」`).join("・");
  const side = (put: string[], drop: string[]) => (put.length || drop.length
    ? `${put.length ? `${j(put)}を入れ` : ""}${put.length && drop.length ? "、" : ""}${drop.length ? `${j(drop)}は入れません` : ""}${drop.length ? "でした" : "ました"}` : "");
  const aS = side(missing, extra), aD = side(extra, missing);
  const staff = staffAix.length ? `竹内さんは ${staffAix.map(aixJa).join("・")} を送りました${aS ? `。文では${aS}` : ""}` : aS ? `竹内さんは返信で${aS}` : "竹内さんは返信しました";
  const draft = draftAix && !staffAix.includes(draftAix) ? `AI の下書きは ${aixJa(draftAix)} を選びました${aD ? `。文では${aD}` : ""}`
    : aD ? `AI の下書きは${aD}`
    : draftAix ? `AI の下書きも同じ ${aixJa(draftAix)} で、言い回しが違いました`
    : staffAix.length ? "AI の下書きは文の一手が同じで、言い回しが違いました（下書きの AIX の記録は無い）" : "AI の下書きは一手が同じで、言い回しが違いました";
  return { staff, draft };
}
/**
 * 4問までの一覧（純関数）。種: 正解が割れた（外す）・根が分からない（層 分からない）・迷った（考えが無い／候補が2つ以上）。
 *   並び: 自信が低い → 同じ型の外れの数（効く外れの多い順） → まだ問いの無い番（ref_watch_turn_id の問いがある番は外す） → 新しい順。
 *   問いの文は竹内さんがそのまま読む（統括役 01/02 15時台「番の番号や型の名でなく場面が分かる文に: お客様が何と言った番か → 竹内さんが送った文の要点 →
 *   AI の下書きの要点 → 聞く事1つ。選択肢は一目で違いが分かる言葉で」）。個人の情報・本文は入れない（場面の字・一手の種類・AIX の種類・考えの名前と言い分だけ）。
 *   オススメは付けない（一手の問い＝KB 7349b51e）。予想は控え（ai_verdict の形: 予想: ア…｜軸: …｜原則: …｜自信: 低）＝統括役が問いに写せば、答えの後に取り込みが印で採点する
 */
export function askListOf(src: ReadonlyArray<AskSourceIn>, o: { asked: ReadonlySet<string>; nameOf: (id: string) => string | null; statementOf?: (id: string) => string | null; max?: number; fallback?: ReadonlyArray<string> }): St2AskItem[] {
  const typeN = new Map<string, string[]>();
  for (const s of src) if (s.link !== "考えの外") { const xs = typeN.get(s.typeKey) ?? []; xs.push(s.ref); typeN.set(s.typeKey, xs); }
  const items: Array<St2AskItem & { _rank: number; _at: string; _ctx: number }> = [];
  // 考えの選択肢は「名前（言い分の頭）」＝軸の名前だけだと違いが一目で分からない
  const optOf = (x: { id: string; name: string }) => { const st = s0(o.statementOf?.(x.id)); return st && st !== x.name ? `${x.name}（${st.length > 34 ? `${st.slice(0, 33)}…` : st}）` : x.name; };
  for (const s of src) {
    if (o.asked.has(s.ref)) continue;
    const id = s.ref.replace(/^turn:/, "");
    const effects = (typeN.get(s.typeKey) ?? [s.ref]).map((x) => x.replace(/^turn:/, ""));
    const pool = s.candidates.length ? s.candidates : [...(o.fallback ?? [])];
    const names = pool.map((c) => ({ id: c, name: o.nameOf(c) })).filter((x): x is { id: string; name: string } => !!x.name).slice(0, 3);
    let kind: St2AskKind, ask: string, options: string[], confidence: "低" | "中", axis: string;
    // 一手の違いは「入れる・入れない」の字で問う（「足りない」は下書きから見た言い方で、竹内さんには読みにくい）。符号が無い入力は予想の欄の字のまま
    const actInfo = s.missing !== undefined || s.extra !== undefined;
    const missing = [...(s.missing ?? [])], extra = [...(s.extra ?? [])];
    const hasActs = missing.length + extra.length > 0;
    const aixSplit = (s.staffAix ?? []).length > 0 && !!s0(s.draftAix) && !(s.staffAix ?? []).includes(s0(s.draftAix));
    if (s.link === "正解の揺れ") {
      kind = "正解が割れた"; confidence = "低"; axis = "—（正解の揺れ）";
      if (actInfo && !hasActs && !aixSplit) {
        ask = "この番は、言い回しの違いを外れに数えますか？";
        options = ["ア 数える（竹内さんの言い回しに合わせる）", "イ 数えない（同じ一手ならどちらの言い回しでもよい）"];
      } else if (hasActs) {
        ask = "この場面の正しい一手はどちらですか？";
        options = [`ア ${putDropJa(missing, extra)}（竹内さんの送り方）`, `イ ${putDropJa(extra, missing)}（下書きの送り方）`, "ウ 場合で分ける（分け方を一言）"];
      } else {
        ask = "この場面の正しい一手はどちらですか？";
        options = [`ア ${s.actual.replace(/^竹内さん: /, "")}（竹内さんの送り方）`, `イ ${s.predicted.replace(/^下書き: /, "")}（下書きの送り方）`, "ウ 場合で分ける（分け方を一言）"];
      }
    } else if (s.layer === "unknown") {
      kind = "根が分からない"; confidence = "低"; axis = names[0] ? `${names[0].name}（${bare(names[0].id)}）` : "—（外れの根が分からない）";
      ask = "竹内さんがこの一手にした一番の訳はどれですか？";
      options = [...names.map((x, i) => `${MARKS[i]} ${optOf(x)}`), `${MARKS[names.length]} どれでもない（訳を一言）`];
    } else if (s.link === "考えが無い" || s.candidates.length >= 2) {
      kind = "迷った"; confidence = s.candidates.length >= 2 ? "中" : "低"; axis = names[0] ? `${names[0].name}（${bare(names[0].id)}）` : "—（考えが無い）";
      ask = "竹内さんの一手に一番近い考えはどれですか？";
      options = [...names.map((x, i) => `${MARKS[i]} ${optOf(x)}`), `${MARKS[names.length]} どれでもない（新しい考えを一言）`];
    } else continue;
    const sides = sidesJaOf(s);
    const question = `${customerGistOf(s)}です。${sides.staff}。${sides.draft}。${ask}`;
    const predicted = options[0];
    items.push({
      kind, turn: id, scene: s.scene, type_key: s.typeKey, question, options, recommended: null, predicted, confidence, effects, candidates: s.candidates,
      ai_verdict: `予想: ${predicted}｜軸: ${axis}｜原則: —｜自信: ${confidence}`, topic: `第2の竹内の問い（${kind}）`,
      _rank: confidence === "低" ? 0 : 1, _at: s.at, _ctx: hasCustomerGist(s) ? 0 : 1,
    });
  }
  // 並び: 自信が低い → 効く外れの多い型 → 場面の要点がある（問いだけで答えられる）→ 新しい
  items.sort((a, b) => a._rank - b._rank || b.effects.length - a.effects.length || a._ctx - b._ctx || (a._at < b._at ? 1 : a._at > b._at ? -1 : 0));
  const seenType = new Set<string>();
  const out: St2AskItem[] = [];
  for (const x of items) {
    if (seenType.has(x.type_key)) continue; // 同じ型は1問だけ（答えは型の全部の番に効く）
    seenType.add(x.type_key);
    const { _rank: _r, _at: _a, _ctx: _c, ...item } = x;
    void _r; void _a; void _c;
    out.push(item);
    if (out.length >= (o.max ?? ST2_ASK_MAX)) break;
  }
  return out;
}

// ─── 4 物差し（ア・イ・ウ・エ） ────────────────────────────────────────────────────────────────
export type St2LoopCounts = {
  scoredBefore: number; scoredAfter: number; scoredNew: number; scoredNewBy: Record<string, number>; dayFlow: number;
  missTotal: number; missLinked: number; missLinkedNew: number; linkedBy: Record<string, number>; sendLinks: Record<string, number>;
  thoughtsChanged: number; thoughtsChangedTotal: number; usedHit: number; usedHitNew: number; usedN: number;
};
/** 予想の行が使った考え（（id）の字の thought_ids と、取り込みが結んだ elements.used） */
export const usedIdsOf = (r: Pick<PredRowLite, "thought_ids" | "elements">): string[] => {
  const el = (r.elements ?? {}) as { used?: unknown };
  return [...new Set([...(r.thought_ids ?? []), ...(Array.isArray(el.used) ? el.used.map(s0) : [])].filter(Boolean))];
};
/** 直した・足した考え＝最初の種の取り込み（second-takeuchi-import --thoughts）の外で入った考えか、版が 2 以上 */
export const isChangedThought = (t: ThoughtLite): boolean => (s0(t.created_by) !== "" && s0(t.created_by) !== ST2_THOUGHT_CREATED_BY) || Number(t.version ?? 1) >= 2;
// 考えの版は1行ずつ（直す時は新しい行）＝変えた時は作った時。updated_at は確か・退くの印でも動くので、エ（変えた後の予想）の線には使わない
//   （使わないと、当たって confirmed にした晩に線が後ろへずれ、その当たりがエから消える）
const changedAt = (t: ThoughtLite): number => Date.parse(String(t.created_at ?? t.updated_at ?? "")) || 0;
/**
 * エ: 直した・足した考えが、変えた後の予想で使われて（既定は thought_ids か elements.used・台本は usedOf にはっきり使った物＝
 *   scripts/lib/st2-thought-write の explicitUseIdsOf を渡す＝直した版が元の考えの名前・決めで結ばれた予想を数えない）当たった数
 */
export function thoughtUsedHits(rows: ReadonlyArray<PredRowLite>, thoughts: ReadonlyArray<ThoughtLite>, usedOf: (r: PredRowLite) => string[] = usedIdsOf): { hits: number; used: number; byThought: Record<string, number> } {
  const ch = thoughts.filter(isChangedThought);
  let hits = 0, used = 0;
  const byThought: Record<string, number> = {};
  for (const t of ch) {
    const at = changedAt(t);
    for (const r of rows) {
      const p = Date.parse(String(r.predicted_at ?? "")) || 0;
      if (!(p > at) || !usedOf(r).includes(t.id)) continue;
      used++;
      if (r.verdict === "当たり") { hits++; byThought[t.id] = (byThought[t.id] ?? 0) + 1; }
    }
  }
  return { hits, used, byThought };
}
const keyOf = (r: Pick<PredRowLite, "target_kind" | "target_ref" | "predicted_by">) => `${r.target_kind}|${r.target_ref}|${r.predicted_by}`;
const byKindOf = (rs: ReadonlyArray<PredRowLite>): Record<string, number> => { const o: Record<string, number> = {}; for (const r of rs) { const k = r.predicted_by.startsWith("exam:") ? "exam" : r.predicted_by; o[k] = (o[k] ?? 0) + 1; } return o; };
export function loopCountsOf(o: {
  before: ReadonlyArray<PredRowLite>; after: ReadonlyArray<PredRowLite>; thoughts: ReadonlyArray<ThoughtLite>; dayStartMs: number; dayEndMs: number;
  sendLinks: ReadonlyArray<{ link: St2SendLink }>; usedHitBefore?: number | null; usedOf?: (r: PredRowLite) => string[];
}): St2LoopCounts {
  const scoredB = new Set(o.before.filter((r) => !!r.verdict).map(keyOf));
  const linkedB = new Set(o.before.filter((r) => r.verdict === "外れ" && !!r.miss_thought_id).map(keyOf));
  const sa = o.after.filter((r) => !!r.verdict);
  const misses = o.after.filter((r) => r.verdict === "外れ");
  const linked = misses.filter((r) => !!r.miss_thought_id);
  const linkedBy: Record<string, number> = {};
  for (const r of linked) {
    const how = s0(((r.elements ?? {}) as { miss_link?: { how?: unknown } }).miss_link?.how) || "id";
    linkedBy[how] = (linkedBy[how] ?? 0) + 1;
  }
  const sendLinks: Record<string, number> = {};
  for (const x of o.sendLinks) sendLinks[x.link] = (sendLinks[x.link] ?? 0) + 1;
  const inDay = (s: unknown) => { const t = Date.parse(String(s ?? "")); return t >= o.dayStartMs && t < o.dayEndMs; };
  const ch = o.thoughts.filter(isChangedThought);
  const uh = thoughtUsedHits(o.after, o.thoughts, o.usedOf);
  return {
    scoredBefore: scoredB.size, scoredAfter: sa.length, scoredNew: sa.filter((r) => !scoredB.has(keyOf(r))).length, scoredNewBy: byKindOf(sa.filter((r) => !scoredB.has(keyOf(r)))), dayFlow: sa.filter((r) => inDay(r.verdict_at)).length,
    missTotal: misses.length, missLinked: linked.length, missLinkedNew: linked.filter((r) => !linkedB.has(keyOf(r))).length, linkedBy, sendLinks,
    thoughtsChanged: ch.filter((t) => inDay(t.updated_at ?? t.created_at)).length, thoughtsChangedTotal: ch.length,
    usedHit: uh.hits, usedHitNew: o.usedHitBefore == null ? uh.hits : Math.max(0, uh.hits - o.usedHitBefore), usedN: uh.used,
  };
}
export type St2LoopQdRow = { day: string; metric: string; scope: "takeuchi"; value: number; n: number | null; detail: Record<string, unknown> };
export const ST2_LOOP_METRICS = { scored: "st2_loop:scored_new", linked: "st2_loop:miss_linked", changed: "st2_loop:thoughts_changed", usedHit: "st2_loop:thought_used_hit" } as const;
/** 考えの表へ書いた晩の数（scripts/lib/st2-thought-write・ウの行の detail） */
export type St2WriteInfo = { written: number; confirmedNew: number; promoted: number; retired: number; warns: number; skipped: Record<string, number>; ids: string[] };
type LoopExtra = { unscored: Record<string, number>; freeText: number; asks: number; drafts: { fix: number; add: number }; write?: St2WriteInfo | null };
/** 4行（エが 0 の日も 0 と書く） */
export function loopQdRows(day: string, c: St2LoopCounts, extra: LoopExtra): St2LoopQdRow[] {
  return [
    { day, metric: ST2_LOOP_METRICS.scored, scope: "takeuchi", value: c.scoredNew, n: c.scoredAfter, detail: { before: c.scoredBefore, new_by: c.scoredNewBy, day_flow: c.dayFlow, unscored: extra.unscored, free_text: extra.freeText, pdca: "C" } },
    { day, metric: ST2_LOOP_METRICS.linked, scope: "takeuchi", value: c.missLinked, n: c.missTotal, detail: { new: c.missLinkedNew, by: c.linkedBy, send: c.sendLinks, drafts: extra.drafts, asks: extra.asks, pdca: "A" } },
    { day, metric: ST2_LOOP_METRICS.changed, scope: "takeuchi", value: c.thoughtsChanged, n: c.thoughtsChangedTotal, detail: { pdca: "A", ...(extra.write ? { write: extra.write } : {}) } },
    { day, metric: ST2_LOOP_METRICS.usedHit, scope: "takeuchi", value: c.usedHit, n: c.usedN, detail: { new: c.usedHitNew, pdca: "C" } },
  ];
}
const writeJa = (w: St2WriteInfo | null | undefined) => w
  ? `（今晩 書いた ${w.written}〔確かから ${w.confirmedNew}〕・確かにした ${w.promoted}・退いた ${w.retired}${w.warns ? `・確かの外れ2 ${w.warns}` : ""}${Object.keys(w.skipped).length ? `・書かなかった ${Object.entries(w.skipped).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・")}` : ""}）`
  : "";
/** 台本の標準出力の1行（数だけ） */
export function loopLineOf(c: St2LoopCounts, extra: LoopExtra): string {
  const un = Object.entries(extra.unscored).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・") || "なし";
  const sl = Object.entries(c.sendLinks).map(([k, n]) => `${k} ${n}`).join("・") || "—";
  return `- 第2の竹内の輪（#1667）: ア 新しく採点 ${c.scoredNew}（採点済み ${c.scoredAfter}・その日の答え ${c.dayFlow}）・イ 外れを考えに結んだ ${c.missLinked}/${c.missTotal}（今回 +${c.missLinkedNew}）・` +
    `ウ 足した・直した考え ${c.thoughtsChanged}（全 ${c.thoughtsChangedTotal}）${writeJa(extra.write)}・エ その考えが次の予想で使われて当たった ${c.usedHit}｜未採点の訳: ${un}｜本番の番の外れ: ${sl}｜` +
    `直す案 ${extra.drafts.fix}・足す案 ${extra.drafts.add}｜毎日の4問 ${extra.asks}｜${freeTextCostLine(extra.freeText)}`;
}
/**
 * 朝の1枚の1行（quality_daily st2_loop:* の新しい晩の4行を読むだけ・純関数）。行が無ければ「書いていない」と出す（止まったのに気づく）。
 *   エが 0 の晩は「まだ育っていない」と添える（統括役 01/02「エが増えて初めて育っていると言える」）
 */
export function loopMorningLineOf(rows: ReadonlyArray<{ day: string; metric: string; value: number | string | null; n: number | string | null; detail?: unknown }>): string {
  const ms = new Set<string>(Object.values(ST2_LOOP_METRICS));
  const mine = rows.filter((r) => ms.has(r.metric));
  const days = [...new Set(mine.map((r) => r.day))].sort();
  const day = days[days.length - 1], prevDay = days[days.length - 2];
  if (!day) return "- 第2の竹内の輪（#1667）: quality_daily の st2_loop:* が無い（晩の st2-loop が書いていない＝晩の鎖の記録 conductor.log を見る）";
  const g = (d: string | undefined, m: string) => (d ? mine.find((r) => r.day === d && r.metric === m) : undefined);
  const num = (x: unknown) => (x == null || x === "" ? null : Number(x));
  const v = (d: string | undefined, m: string) => num(g(d, m)?.value);
  const dl = (m: string) => { const a = v(day, m), b = v(prevDay, m); return a != null && b != null ? `・前の晩から ${a - b >= 0 ? "+" : ""}${a - b}` : ""; };
  const w = ((g(day, ST2_LOOP_METRICS.changed)?.detail ?? {}) as { write?: St2WriteInfo }).write ?? null;
  const uh = v(day, ST2_LOOP_METRICS.usedHit) ?? 0;
  return `- 第2の竹内の輪（#1667・${day}）: ア 新しく採点 ${v(day, ST2_LOOP_METRICS.scored) ?? "—"}（採点済み ${num(g(day, ST2_LOOP_METRICS.scored)?.n) ?? "—"}）・` +
    `イ 外れを考えに結んだ ${v(day, ST2_LOOP_METRICS.linked) ?? "—"}/${num(g(day, ST2_LOOP_METRICS.linked)?.n) ?? "—"}・ウ 考えが変わった ${v(day, ST2_LOOP_METRICS.changed) ?? "—"}${writeJa(w)}・` +
    `エ 変えた考えが次の予想で使われて当たった ${uh}（使われた ${num(g(day, ST2_LOOP_METRICS.usedHit)?.n) ?? 0}${dl(ST2_LOOP_METRICS.usedHit)}）` +
    `${uh === 0 ? "｜エ 0＝まだ育っていない（書いた仮は毎日の4問の確かめの答えで動く・4問は exam-cache/st2-loop/<晩>.json）" : ""}`;
}
/** 問いの外れの行 → 直す・足す案の入力（答えの字は呼ぶ側が「いつも・全部」の有無にだけ使う） */
export function questionMissInOf(r: PredRowLite, q: QuestionLite | null): QuestionMissIn | null {
  if (r.target_kind !== "owner_question" || r.verdict !== "外れ") return null;
  const ml = ((r.elements ?? {}) as { miss_link?: { how?: unknown; kb8?: unknown; candidates?: unknown } }).miss_link;
  return {
    ref: r.target_ref, q8: r.target_ref.replace(/^oq:/, "").slice(0, 8), thought: r.miss_thought_id ?? null, how: s0(ml?.how) || (r.miss_thought_id ? "id" : null),
    kb8: Array.isArray(ml?.kb8) ? ml!.kb8.map(s0).filter(Boolean) : [], candidates: Array.isArray(ml?.candidates) ? ml!.candidates.map(s0).filter(Boolean) : [],
    miss_layer: r.miss_layer ?? null, broadWord: BROAD_WORDS_RE.test(s0(q?.answer)), kbId8: q?.kb_id ? String(q.kb_id).slice(0, 8) : null,
  };
}
/** 主の日の窓（JST の 0時〜翌 0時） */
export function dayWindowMs(day: string): { start: number; end: number } {
  const start = Date.parse(`${day}T00:00:00+09:00`);
  return { start, end: start + D };
}
/**
 * 晩の窓（JST のその日の正午〜翌日の正午＝流れの点検の晩の鍵 nightKeyOf と同じ区切り）。晩の鎖は 0時を回ってから書くことが多い＝
 *   0時〜翌0時の窓だと、その晩に書いた考え（ウ）と晩の答え（その日の答え）が窓の外に落ちる
 */
export function nightWindowMs(day: string): { start: number; end: number } {
  const start = Date.parse(`${day}T12:00:00+09:00`);
  return { start, end: start + D };
}
