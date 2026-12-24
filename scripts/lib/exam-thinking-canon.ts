// scripts/lib/exam-thinking-canon.ts — 試験のブレインの考え方の正本（7つの原則・原則ごとに点検の数を1つ・線・数の元と書き手・判定）（純関数・LLM なし・DB なし）
//
// 2026-12-24 作業員W2（竹内さんの決め KB e6d3fb79 P1・統括役の案 fb274b38・台帳 #1628）:
//   竹内さん「試験のブレインのところは試験の考え方っていうのをちゃんと最善の方にできない、やらなあかんから、それはちゃんと土台も整っていくっていう形で」
//     「そこで見つかった試験のことをまた応用して…そこでも見つかったらまた応用してっていうのを繰り返していってたら、より深く、より改善されていけるから、深く、広くできていくから」
//   原則を文だけで持つと作ったまま止まる（12/24 に試験の中だけで6つ・KB b8320f9a）。だから原則ごとに「点検の数・線・数の元（書き手）・鮮度」を持たせ、
//   今ある流れの点検（scripts/check-improve-flow.ts・scripts/lib/improve-flow-bottlenecks.ts）の行にする＝新しい見張りは作らない。
//   赤は check-improve-flow.ts --ledger で台帳へ（題「改善の流れの詰まり: 試験の考え方 ①…」）・緑に戻れば閉じる（scripts/lib/flow-ledger-sync.ts）。
//   事実を集めるのは check-improve-flow.ts の examThinkingFacts（軽い読みだけ）。ここは原則・線・数の作り方（純）・判定だけ。
//   #1622（試す決めの欄）・#1623（夜の作り直しと退役の見張り）・#1625（費用の物差し）は、原則 2・3・5 の点検の中身（parts）として作る＝ばらばらの部品にしない。
//   「今」（now）は 12/24 の統括役の数え（KB 2e17981f・b8320f9a・fb274b38）。数え直さない。
//   線（line）は 12/24 作業員W2 の案＝今の土台の直し（#1587・#1588・#1589・#1622〜#1625）が入れば届く1段目。統括役が決める・変えた時は日付とわけをここの注に残す。
//   ★ 原則を足す・数の元を変える時は、ここを先に直す（流れの点検の行・朝の1行・台帳の題はここから作られる）。
//     構造の試験 scripts/lib/__tests__/exam-thinking-canon.test.ts が、原則ごとに 行がある・数が出る・線をまたぐと赤と緑が変わる・
//     数の元が止まると赤・書き手が晩の費用0の仕事に入っている、を止める（壊した正本を止める自己点検 canonProblems も）。
import type { FlowFacts, FlowRow, FlowState } from "./improve-flow-bottlenecks";
import { QUALITY_LIMITS } from "./exam-quality";

export type ExamPrincipleKey = "purpose_production" | "problems_from_decisions" | "gold_current" | "boundary_deep" | "usable_only" | "connect_all" | "doubt_spread";

/** 数の元。file＝<exam-cache>/<name>（書き手 writer は晩の費用0の仕事の台本・JSON の at か書いた時刻で鮮度を見る）／
 *  night＝DB に書く晩の台本（<exam-cache>/night-out/<晩>/<台本>.txt の終わりの番号と時刻で動いたかを見る）／
 *  db＝本番 DB の軽い読み（その場で数える）／local＝倉庫のファイル（その場で数える）／none＝まだ無い（作る作業）＝点検が動いていない＝赤 */
export type SourceSpec =
  | { kind: "file"; name: string; writer: string; staleHours: number }
  | { kind: "night"; writer: string; staleHours: number }
  | { kind: "db"; table: string }
  | { kind: "local"; path: string }
  | { kind: "none"; plan: string };

export type PrincipleCheck = {
  /** 数の名 */
  ja: string;
  unit: "%" | "件";
  /** up＝多いほど良い（線を下回ると赤）／down＝少ないほど良い（線を上回ると赤） */
  dir: "up" | "down";
  /** 線（割合は 0〜1）。12/24 作業員W2 の案・統括役が決める */
  line: number;
  /** 目標（線の次の段・朝の1行に出すだけ）。無ければ null */
  goal: number | null;
  /** 12/24 の今（統括役の数え・数え直さない）。value は割合なら 0〜1 */
  now: { text: string; value: number | null; kb: string[] };
};

export type ExamPrinciple = {
  no: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  key: ExamPrincipleKey;
  /** 原則の名（流れの点検の行の名＝台帳の題になる＝数を入れない・変えない） */
  title: string;
  /** 原則の中身（fb274b38 の1行） */
  body: string;
  check: PrincipleCheck;
  /** 数の元（先頭が主の元）。どれか1つでも止まっていれば赤 */
  sources: SourceSpec[];
  /** 線が 0 の数で、見えた問題がこの割合未満なら赤（見せかけの 0 を信じない・原則7 の「見える範囲を確かめる」） */
  scopeMin?: number;
  /** この原則の点検の中身を作る台帳の作業（#番号と短い名） */
  parts: string[];
  owner: string;
  /** 赤の時の次の一手 */
  next: string;
};

export const STALE_HOURS = 36;

export const EXAM_THINKING_PRINCIPLES: ReadonlyArray<ExamPrinciple> = [
  {
    no: 1, key: "purpose_production",
    title: "目的は本番（見込みを本番の数で答え合わせする）",
    body: "良い試験とは、本番の竹内さんの番の一致の伸びを当てる試験。見込みを付けた直しが、本番の数で判定され、当たっているか",
    check: { ja: "見込みの答え合わせの判定率（見込みのある台帳の行のうち、幅の中・下・上が出た割合）", unit: "%", dir: "up", line: 0.2, goal: 0.5, now: { text: "208行のうち判定 16＝8%・当たり 14", value: 0.08, kb: ["fb274b38"] } },
    sources: [{ kind: "db", table: "work_items（forecast_metric のある行の forecast_verdict）" }],
    parts: ["#1628 この正本（判定の無い行の訳を分ける）"],
    owner: "統括役",
    next: "判定の無い行（pending）の訳を分ける（7日たっていない・n が足りない・前の値が無い・夜の突き合わせが回っていない）→一番多い訳を直す（scripts/lib/metric-map-server.ts の forecastCheck・毎朝の self-improve）",
  },
  {
    no: 2, key: "problems_from_decisions",
    title: "問題は決めと第2の竹内から（試す決めの印を持つ）",
    body: "どの問題も、試す決めと考え（軸・原則）の印を持つ。竹内さんの新しい決めには、それを試す問題がある",
    check: { ja: "直近30日の竹内さんの決めのうち、試験の問題（spec.json）に id が出てくる割合", unit: "%", dir: "up", line: 0.2, goal: 0.5, now: { text: "398本のうち 41本＝10%・決めの id を持つ問題 61/595", value: 0.1, kb: ["2e17981f", "fb274b38"] } },
    sources: [
      { kind: "db", table: "system_design_thinking（直近30日の現行の決め・id だけ）" },
      { kind: "local", path: "scripts/brain-exam/spec.json" },
      // 問題の目録とつなぎ（exam_problem_index・exam_problem_kb_links）は 11/18 から止まっていた（KB 2e17981f）＝晩の作り直しが動いているか
      { kind: "night", writer: "scripts/exam-rag.ts", staleHours: STALE_HOURS },
    ],
    parts: ["#1622 試す決めの欄（bd7f9bf3c・7eca6a5d7）", "#1623 問題の目録とつなぎの晩の作り直し", "#1624 第2の竹内と試験（W1・考えの印）"],
    owner: "作業員W2",
    next: "問題の無い決めのうち一手（返信・AIX・なし・2段）を名指す物から、竹内さんの番の多い場面順に問題の種を作る（#1624）・欄の無い問題の迷う 184問を安い時間に DeepSeek で付ける（#1622 の続き）",
  },
  {
    no: 3, key: "gold_current",
    title: "正解は今の決めと合う（退役した決めの問題は見直し待ちへ）",
    body: "決めが退役・変わったら、その決めを持つ問題の正解を見直し待ちに出す。毎晩の点検の「食い違い 0」は、見える範囲を確かめてから信じる",
    check: { ja: "退役した決めを持つ問題の数（問題の文の id・試す決めの欄・結んだつなぎ）", unit: "件", dir: "down", line: 0, goal: 0, now: { text: "4＋11問（問題の文の id 4・DB のつなぎ 11）・見える決め 3/1553", value: 15, kb: ["2e17981f", "fb274b38"] } },
    sources: [
      { kind: "file", name: "problem-decisions-retired.json", writer: "scripts/exam-problem-decisions.ts", staleHours: STALE_HOURS },
      { kind: "file", name: "decision-exam-align.json", writer: "scripts/audit-decision-exam-align.ts", staleHours: STALE_HOURS },
    ],
    scopeMin: 0.95,
    parts: ["#1622 試す決めの欄", "#1623 退役の見張り（晩・台帳の見直し待ち・朝の1行）"],
    owner: "作業員W2",
    next: "台帳の「試験の正解の見直し待ち」の行ごとに、問題の正解を新しい決めで読み直し、id を新しい行に付け替える（正解が変わる問題は brain-exam の前後で悪くなった問題を確かめる）",
  },
  {
    no: 4, key: "boundary_deep",
    title: "境目を少なく深く（効く問題と守りがそろう）",
    body: "決めの境目・第2の竹内の予想が外れた番・本番の外れの多い型から選ぶ。どの直しにも効く問題が2問以上と守りがある",
    check: { ja: "効く問題が2問以上あるスイッチの割合（試験で測るスイッチのうち）", unit: "%", dir: "up", line: 0.3, goal: 0.6, now: { text: "18%（69/391）・守りのある割合 0/69", value: 0.18, kb: ["4579727a", "fb274b38"] } },
    sources: [
      { kind: "file", name: "exam-foundation.json", writer: "scripts/build-exam-foundation.ts", staleHours: STALE_HOURS },
      // 問題を近さで選ぶ記録（EXAM_PROBLEM_RAG は記録だけ）は 11/27 から止まっていた（KB 2e17981f）
      { kind: "file", name: "exam-problem-rag.json", writer: "scripts/exam-problem-rag.ts", staleHours: STALE_HOURS },
    ],
    parts: ["#1587 守りを同じ場面から・効く問題を本番の印で広げる（6e6f61512・EXAM_FOUNDATION_WIDE 既定 off）", "#1623 近さの選びの記録を晩に"],
    owner: "統括役",
    next: "#1587（6e6f61512）を合流し、EXAM_FOUNDATION_WIDE を on にするか決める（--dry の見込み 2問未満 322→182）。それでも足りないスイッチは本番の外れの多い場面から問題を足す",
  },
  {
    no: 5, key: "usable_only",
    title: "使えない試験は積まない（判断に使えた回と1回あたりの費用）",
    body: "積む前に判断に使える形に揃える。判断に使えた割合と、使えた1回あたりの費用を毎晩見る",
    check: { ja: "判断に使えた試験の回の割合（直近14晩・exam-quality と同じ見分け）", unit: "%", dir: "up", line: QUALITY_LIMITS.usable?.limit ?? 0.6, goal: 0.8, now: { text: "38%（30日 324回のうち 123回・使えなかった額 $43.26）", value: 0.38, kb: ["b8320f9a", "fb274b38"] } },
    sources: [{ kind: "file", name: "exam-quality.json", writer: "scripts/audit-exam-quality.ts", staleHours: STALE_HOURS }],
    parts: ["#1588 積む前の傘 EXAM_QUEUE_USABLE（7070faa47・4ccbd1fdb）", "#1625 費用の物差しを1つに（正は llm_usage_logs・照らしは exam_runs）"],
    owner: "作業員W2",
    next: "判断に使えなかった訳の一番多い物を直す（audit-exam-unusable の直しの候補・#1588 の傘を on）。費用は #1625 の正の数え（llm_usage_logs）で使えた1回あたりを出す",
  },
  {
    no: 6, key: "connect_all",
    title: "結果は全部つなぐ（台帳・段・見張り・第2の竹内・ブレイン）",
    body: "試験の結果を台帳・段・見張り・本番の答え合わせ・第2の竹内（外れた軸と原則→分からない所は竹内さんに聞く）・ブレインへの届きにつなぐ",
    check: { ja: "スイッチのある台帳の行のうち、試験の結果（exam_labels）が付いた割合", unit: "%", dir: "up", line: 0.3, goal: 0.8, now: { text: "14%（89/625）", value: 0.14, kb: ["4579727a", "fb274b38"] } },
    sources: [{ kind: "db", table: "work_items（switch_name のある行の exam_labels）" }],
    parts: ["#1589 exam_runs にスイッチ名（統括役の DDL の後）", "#1624 第2の竹内と試験（W1）"],
    owner: "作業員W2",
    next: "#1589: 係が exam_runs を書く所でスイッチ名を埋め、スイッチ→試験の回→台帳の exam_labels を自動で結ぶ（DDL は統括役）",
  },
  {
    no: 7, key: "doubt_spread",
    title: "自分を疑い、見つけたら型にして広げる（型の帳面）",
    body: "見張りの「0」は動いているか・見える範囲を確かめてから信じる。1件の漏れ→なぜ3段→型→全体で数える→直す→他の分野に当てる→そこで見つかった物をまた型にする",
    check: { ja: "型の帳面の型ごとの「当てた分野の数」の合計（週）", unit: "件", dir: "up", line: 1, goal: null, now: { text: "型の帳面がまだ無い（12/24 の当てはめ3回は手で: 試験の問題→本番のスイッチ→コード）", value: null, kb: ["fb274b38", "e6d3fb79"] } },
    sources: [{ kind: "none", plan: "型の帳面（台帳 #1601・統括役）: 型ごとに 数え方（費用0の当て方）・当てた分野・分野ごとの数・新しく見つかった数・次に当てる分野" }],
    parts: ["#1601 型の帳面（統括役）"],
    owner: "統括役",
    next: "#1601 で型の帳面の置き場と書き手を決め、ここの sources を file か db に変えて check-improve-flow の examThinkingFacts に読み手を足す",
  },
];

// ── 事実（check-improve-flow.ts の examThinkingFacts が集める）────────────────────────────────
export type PrincipleSub = { ja: string; value: number | null; n?: number | null; unit: "%" | "件" | "$"; note?: string };
/** 数の元1つの読み（principle.sources と同じ順）。file＝書いた時刻 at・無ければ missing／night＝晩の鍵・終わりの番号・時刻／db・local＝読めなければ missing */
export type SourceRaw = { at?: string | null; code?: number | null; night?: string | null; missing?: string | null };
export type PrincipleFact = {
  /** 主の数（割合は 0〜1）。分母 0 は null */
  value: number | null;
  n?: number | null;
  sources?: SourceRaw[];
  sub?: PrincipleSub[];
  /** 見えた問題と全体（見える範囲） */
  scope?: { seen: number; total: number } | null;
  missing?: string | null;
};
export type ExamThinkingFacts = Partial<Record<ExamPrincipleKey, PrincipleFact | null>>;

const H = 3_600_000;
const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);
const pct = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 1000) / 10}%`);
const ID8_RE = /\b[0-9a-f]{8}\b/g;

/** 原則1: 見込みのある行の forecast_verdict（in・below・above・pending・null）から判定率と当たり率 */
export function forecastFact(rows: ReadonlyArray<{ forecast_verdict: string | null }>): PrincipleFact {
  const judged = rows.filter((r) => r.forecast_verdict === "in" || r.forecast_verdict === "below" || r.forecast_verdict === "above").length;
  const hits = rows.filter((r) => r.forecast_verdict === "in").length;
  return {
    value: ratio(judged, rows.length), n: rows.length,
    sub: [{ ja: "当たり（幅の中）", value: hits, n: judged, unit: "件" }, { ja: "下に外れ", value: rows.filter((r) => r.forecast_verdict === "below").length, unit: "件" }],
  };
}

/** 問題1つの文から、id を探してよい欄の文（会話の id・時刻・付けた日は外す＝会話の uuid の頭8字を決めと取り違えない） */
export function problemIdText(p: Record<string, unknown>): string {
  const { conv: _c, watch: _w, at: _a, addedAt: _d, id: _i, ...rest } = p;
  void _c; void _w; void _a; void _d; void _i;
  return JSON.stringify(rest).toLowerCase();
}
/** 原則2: 直近30日の決めの頭8字と spec.json の問題から、問題に id が出てくる決めの割合・欄のある問題・考えの印のある問題 */
export function decisionProblemFact(recentDecisionIds: ReadonlyArray<string>, problems: ReadonlyArray<Record<string, unknown>>): PrincipleFact {
  const recent = new Set(recentDecisionIds.map((x) => String(x).slice(0, 8).toLowerCase()));
  const seen = new Set<string>();
  for (const p of problems) for (const m of problemIdText(p).matchAll(ID8_RE)) if (recent.has(m[0])) seen.add(m[0]);
  const withField = problems.filter((p) => Array.isArray(p.decisions) && (p.decisions as unknown[]).length > 0).length;
  const withThought = problems.filter((p) => Array.isArray(p.thoughtIds) && (p.thoughtIds as unknown[]).length > 0).length;
  return {
    value: ratio(seen.size, recent.size), n: recent.size,
    sub: [
      { ja: "試す決めの欄のある問題", value: withField, n: problems.length, unit: "件" },
      { ja: "考え（軸・原則）の印のある問題", value: withThought, n: problems.length, unit: "件", note: withThought ? undefined : "#1624 の後" },
    ],
  };
}

/** 原則3: 退役の見張り（problem-decisions-retired.json）と決めと正解の点検（decision-exam-align.json）から */
export type RetiredWatchJson = { at?: string; counts?: { problems?: number; holding?: number; retiredKb?: number; retiredRead?: number; autoLinks?: number } };
export type AlignJson = { at?: string; decisions?: number; linked?: Record<string, unknown> | unknown[]; field?: { linked?: number } };
/** specTotal＝今の spec.json の問題の数（見張りが見た問題 counts.problems と比べる＝古い spec で数えた 0 を信じない）。退役の行を1本も読めていない回（retiredRead 0）も信じない */
export function retiredFact(w: RetiredWatchJson | null | undefined, a: AlignJson | null | undefined, specTotal?: number | null): PrincipleFact {
  if (!w?.counts) return { value: null, missing: "退役の見張りの記録（problem-decisions-retired.json）が無い・形が違う（#1623 の晩の仕事が動いていない）" };
  if (w.counts.retiredRead === 0) return { value: null, missing: "退役の見張りが設計知見の退役の行を1本も読めていない（鍵・表の読みの失敗）＝0 を信じない" };
  const linked = a?.linked ? (Array.isArray(a.linked) ? a.linked.length : Object.keys(a.linked).length) : null;
  return {
    value: w.counts.holding ?? null, n: w.counts.problems ?? null,
    scope: specTotal ? { seen: w.counts.problems ?? 0, total: specTotal } : null,
    sub: [
      { ja: "退役した決め", value: w.counts.retiredKb ?? null, unit: "件" },
      { ja: "近さのつなぎの退役（作り直しで消える）", value: w.counts.autoLinks ?? null, unit: "件" },
      { ja: "毎晩の点検が見える決め", value: linked, n: a?.decisions ?? null, unit: "件" },
    ],
  };
}

/** 原則4: 試験の土台（exam-foundation.json の rows）から、試験で測るスイッチ（notExam が空）のうち効く問題2問以上の割合と守りの割合 */
export type FoundationJson = { at?: string; rows?: Array<{ sw?: string; effN?: number | null; guardN?: number | null; notExam?: unknown }> };
export function foundationFact(j: FoundationJson | null | undefined): PrincipleFact {
  if (!Array.isArray(j?.rows)) return { value: null, missing: "試験の土台（exam-foundation.json）の rows が無い" };
  const exam = j.rows.filter((r) => !r.notExam);
  const eff2 = exam.filter((r) => (r.effN ?? 0) >= 2);
  const guarded = eff2.filter((r) => (r.guardN ?? 0) >= 1);
  return {
    value: ratio(eff2.length, exam.length), n: exam.length,
    sub: [{ ja: "効く問題2問以上", value: eff2.length, n: exam.length, unit: "件" }, { ja: "そのうち守りのある", value: guarded.length, n: eff2.length, unit: "件" }],
  };
}

/** 原則5: 試験の質の物差し（exam-quality.json の nights）の直近 nights 晩から、判断に使えた回の割合・使えた1回あたりの費用・使えなかった額 */
export type QualityJson = { at?: string; nights?: Record<string, { runs?: number; usableRatio?: number | null; usdAll?: number; wastedUsd?: number }> };
/**
 * 2026-12-24 作業員W2（#1625・統括役「正は llm_usage_logs、照らしは exam_runs」）: spend＝毎時の控え（budget:month_sums）の日の差の試験の分（直近の締まった日）。
 *   あれば「使えた1回あたり」はその額で割る（照らしの回の記録の額も並べる）。無い時は今まで通り回の記録の額（照らし）
 */
export function qualityFact(j: QualityJson | null | undefined, nights = 14, spend?: { examUsd: number; days: number } | null): PrincipleFact {
  if (!j?.nights || typeof j.nights !== "object") return { value: null, missing: "試験の質の物差し（exam-quality.json）の nights が無い" };
  const keys = Object.keys(j.nights).sort().slice(-nights);
  let runs = 0, usable = 0, usd = 0, wasted = 0;
  for (const k of keys) {
    const q = j.nights[k];
    const r = Number(q?.runs) || 0;
    runs += r;
    usable += q?.usableRatio == null ? 0 : Math.round(r * q.usableRatio);
    usd += Number(q?.usdAll) || 0;
    wasted += Number(q?.wastedUsd) || 0;
  }
  return {
    value: ratio(usable, runs), n: runs,
    sub: [
      ...(spend
        ? [{ ja: `使えた1回あたりの費用（正: llm_usage_logs の控えの差・試験の ${spend.days}日 $${spend.examUsd.toFixed(2)}）`, value: usable ? Math.round((spend.examUsd / usable) * 100) / 100 : null, unit: "$" },
          { ja: "使えた1回あたりの費用（照らし: 回の記録の額）", value: usable ? Math.round((usd / usable) * 100) / 100 : null, unit: "$" }]
        : [{ ja: "使えた1回あたりの費用（照らし: 回の記録の額・正の控えの差が読めない）", value: usable ? Math.round((usd / usable) * 100) / 100 : null, unit: "$" }]),
      { ja: `使えなかった額（${keys.length}晩）`, value: Math.round(wasted * 100) / 100, unit: "$" },
    ],
  };
}

/** 原則6: スイッチのある台帳の行の exam_labels から、試験の結果が付いた割合 */
export function ledgerAttachFact(rows: ReadonlyArray<{ exam_labels: string[] | null }>): PrincipleFact {
  const withL = rows.filter((r) => Array.isArray(r.exam_labels) && r.exam_labels.length > 0).length;
  return { value: ratio(withL, rows.length), n: rows.length, sub: [{ ja: "結果の付いた行", value: withL, n: rows.length, unit: "件" }] };
}

// ── 判定（純）───────────────────────────────────────────────────────────────
const ageH = (iso: string | null | undefined, nowMs: number) => (iso && Number.isFinite(Date.parse(iso)) ? (nowMs - Date.parse(iso)) / H : null);
/** 数の元1つが止まっているか（止まっていれば訳・動いていれば null） */
export function sourceStale(s: SourceSpec, r: SourceRaw | null | undefined, nowMs: number): string | null {
  if (s.kind === "none") return `まだ無い: ${s.plan}`;
  if (r?.missing) return r.missing;
  if (s.kind === "db" || s.kind === "local") return null;
  const name = s.kind === "file" ? s.name : `${s.writer} の晩の出力`;
  if (s.kind === "night") {
    if (!r || !r.night) return `${name}が無い（晩の費用0の仕事に入っていない・まだ流れていない）`;
    if (r.code !== 0) return `${s.writer} が晩に落ちた（終わりの番号 ${r.code ?? "？"}・${r.night.slice(5)} の晩）`;
  }
  const h = ageH(r?.at, nowMs);
  if (h == null) return `${name}に書いた時刻が無い`;
  if (h > s.staleHours) return `${name}は ${Math.round(h)}時間前（線 ${s.staleHours}時間）`;
  return null;
}
const unitText = (p: ExamPrinciple, v: number | null) => (v == null ? "—" : p.check.unit === "%" ? pct(v) : `${v}件`);
const subText = (xs: ReadonlyArray<PrincipleSub> | undefined) =>
  (xs ?? []).map((x) => `・${x.ja} ${x.value == null ? "—" : x.unit === "%" ? pct(x.value) : x.unit === "$" ? `$${x.value}` : x.n != null ? `${x.value}/${x.n}` : `${x.value}`}${x.note ? `（${x.note}）` : ""}`).join("");

/** 1つの原則の判定。事実が無い（集めていない・読めない）は ？、数の元が無い・止まった・見える範囲が狭い・線を切った は赤 */
export function principleVerdict(p: ExamPrinciple, fact: PrincipleFact | null | undefined, nowMs: number): { state: FlowState; why: string } {
  const none = p.sources.find((s): s is Extract<SourceSpec, { kind: "none" }> => s.kind === "none");
  if (none) return { state: "bad", why: `点検の元がまだ無い＝この原則は見られていない: ${none.plan}` };
  if (fact === undefined) return { state: "unknown", why: "この原則の事実を集めていない（check-improve-flow の examThinkingFacts）" };
  if (fact === null) return { state: "unknown", why: "数の元を読めなかった" };
  if (fact.missing) return { state: "bad", why: fact.missing };
  const lineT = p.check.unit === "%" ? pct(p.check.line) : `${p.check.line}件`;
  const goalT = p.check.goal != null && p.check.goal !== p.check.line ? `・目標 ${p.check.unit === "%" ? pct(p.check.goal) : `${p.check.goal}件`}` : "";
  const nT = fact.n != null && p.check.unit === "%" ? `（分母 ${fact.n}）` : "";
  const valueWhy = fact.value == null ? null : `${unitText(p, fact.value)}${nT}・線 ${p.check.dir === "up" ? "≧" : "≦"}${lineT}${goalT}・12/24 の今 ${p.check.now.text}${subText(fact.sub)}`;
  // 数の元が止まっている時は、出た数も添える（止まった元の上の数＝信じない・直すのは元の方が先）
  const stale = p.sources.map((s, i) => sourceStale(s, fact.sources?.[i], nowMs)).filter((x): x is string => !!x);
  if (stale.length) return { state: "bad", why: `数の元が止まっている: ${stale.join("・")}（作ったまま止まる形・KB b8320f9a）${valueWhy ? `｜止まった元の上の数: ${valueWhy}` : ""}` };
  if (fact.value == null || valueWhy == null) return { state: "unknown", why: `数が出なかった（分母 0）${subText(fact.sub)}` };
  if (p.scopeMin != null && fact.scope && fact.scope.total > 0 && fact.scope.seen / fact.scope.total < p.scopeMin) {
    return { state: "bad", why: `見える範囲が狭い: 問題 ${fact.scope.seen}/${fact.scope.total}（${Math.round(p.scopeMin * 100)}% 未満の中の ${unitText(p, fact.value)} は信じない）` };
  }
  const ok = p.check.dir === "up" ? fact.value >= p.check.line : fact.value <= p.check.line;
  return { state: ok ? "ok" : "bad", why: valueWhy };
}

const CIRCLED = ["", "①", "②", "③", "④", "⑤", "⑥", "⑦"];
export const examThinkingFlowId = (p: ExamPrinciple) => `exam_thinking_${p.no}_${p.key}`;
/** 流れの点検の行（IMPROVE_FLOW_BOTTLENECKS の後ろに足す）。行の名は原則の名だけ（数を入れない＝台帳の題が毎回同じ） */
export function examThinkingFlowRows(principles: ReadonlyArray<ExamPrinciple> = EXAM_THINKING_PRINCIPLES): FlowRow[] {
  return principles.map((p) => ({
    id: examThinkingFlowId(p),
    label: `試験の考え方 ${CIRCLED[p.no]} ${p.title}`,
    must: `${p.check.ja}が線（${p.check.dir === "up" ? "≧" : "≦"}${p.check.unit === "%" ? pct(p.check.line) : `${p.check.line}件`}）を保ち、数の元（${p.sources.map((s) => (s.kind === "file" ? s.name : s.kind === "night" ? `${s.writer} の晩` : s.kind === "db" ? s.table : s.kind === "local" ? s.path : "（まだ無い）")).join("・")}）が止まっていない（KB e6d3fb79・fb274b38）`,
    owner: p.owner,
    next: `${p.next}（中身の作業: ${p.parts.join("・")}）`,
    kb: ["e6d3fb79", "fb274b38", ...p.check.now.kb.filter((k) => k !== "fb274b38")],
    judge: (f: FlowFacts) => principleVerdict(p, f.examThinking?.[p.key], f.nowMs),
  }));
}

/** 正本の自己点検（壊した正本を止める）: 7つ・番号の順・鍵の重なり・線と今・数の元・書き手。night と file の書き手は nightScripts（晩の費用0の仕事の台本）に入っていること */
export function canonProblems(principles: ReadonlyArray<ExamPrinciple>, nightScripts: ReadonlySet<string>): string[] {
  const out: string[] = [];
  if (principles.length !== 7) out.push(`原則は7つ（今 ${principles.length}）`);
  principles.forEach((p, i) => { if (p.no !== i + 1) out.push(`原則の番号の順が違う（${i + 1}番目が ${p.no}）`); });
  if (new Set(principles.map((p) => p.key)).size !== principles.length) out.push("原則の鍵が重なる");
  for (const p of principles) {
    const tag = `原則${p.no}`;
    if (!p.title.trim() || /\d\s*(?:%|％|件|本|問|\/)/.test(p.title)) out.push(`${tag}: 名が空か数を含む（台帳の題が毎回変わる）`);
    if (!p.sources.length) out.push(`${tag}: 数の元が無い`);
    if (!Number.isFinite(p.check.line)) out.push(`${tag}: 線が無い`);
    if (p.check.unit === "%" && (p.check.line < 0 || p.check.line > 1)) out.push(`${tag}: 割合の線は 0〜1`);
    if (!p.check.now.text.trim() || !p.check.now.kb.length || p.check.now.kb.some((k) => !/^[0-9a-f]{8}$/.test(k))) out.push(`${tag}: 12/24 の今と数えた KB（頭8字）が要る`);
    if (!p.parts.length || !p.next.trim()) out.push(`${tag}: 中身の作業と次の一手が要る`);
    for (const s of p.sources) {
      if ((s.kind === "file" || s.kind === "night") && !nightScripts.has(s.writer)) out.push(`${tag}: 書き手 ${s.writer} が晩の費用0の仕事に無い（作ったまま止まる）`);
      if ((s.kind === "file" || s.kind === "night") && !(s.staleHours > 0)) out.push(`${tag}: ${s.kind === "file" ? s.name : s.writer} の鮮度の線が無い`);
    }
  }
  return out;
}
