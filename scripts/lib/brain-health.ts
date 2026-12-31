// scripts/lib/brain-health.ts — 朝の1枚の「ブレインの健康」の欄（#817・純関数・新しく数えない・2026-11-27 作業員A）
//
// 今ある物差しを1つの欄に束ねる（数え直さない・渡された結果を並べるだけ）:
//   ① 届き … 部品が届いた割合（試験の辞書の届きの関所 dictReachGate の答え・core:* の割合）
//   ② 効き … on の部品の本番の効き・悪化の兆し（switch-regress-watch・rollout-watch の決定）
//   ③ 費用 … 試験と本番の費用（試験の実の払いと OpenAI の余りを分けた控えの差・確かな悪化・night-capacity の空き枠・本番の月の見込みは直近の勢いで）
//   ④ 行き止まり … 地図の行き止まりの節（#804・本番の記録に載ってから）
//   ⑤ 答え漏れ … まだ答えていない事（#814・UNANSWERED_ASKS_LINE を on にした後の material_marks.unanswered）
// 並べ方: 悪い所（持ち主つき）→ 変わらない所 → 分からない所（番が少ない・記録が無い）。
// 台帳: 悪い所だけを work_items（origin=found_gap）に積む候補にする。積むのは BRAIN_HEALTH_LEDGER=on の時だけ（既定 off・記録だけから・題で重ねない）。

import { titleHeadOf, headMergeable } from "./ledger-dedup";
import { EXAM_DEEPSEEK_DAILY_CAP_USD, EXAM_OPENAI_DAILY_CAP_USD } from "./exam-budget-canon";
import type { ExamCostWindow } from "../../app/lib/spend-daily";

export type HealthArea = "届き" | "効き" | "費用" | "行き止まり" | "答え漏れ";
export type HealthStatus = "bad" | "ok" | "unknown";
export type HealthItem = { area: HealthArea; label: string; status: HealthStatus; owner: string; why: string; next?: string };
type Env = Record<string, string | undefined>;
export const brainHealthLedgerOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => (env.BRAIN_HEALTH_LEDGER ?? "on").trim().toLowerCase() !== "off" /* 2026-11-29 統括役の決め（記録だけ＝台帳の候補を積むだけ）: 既定 on・=off で止まる */;
const DEFAULT_OWNER = "統括役";

// ── ① 届き ──────────────────────────────────────────────
/** 辞書の届きの関所の答え（スイッチごと）: 届かず＝悪い・比べる＝変わらない・印なし＝分からない */
export function reachItems(rows: ReadonlyArray<{ sw: string; verdict: "比べる" | "届かず" | "印なし"; reached?: number; targets?: number; owner?: string | null }>): HealthItem[] {
  return rows.map((r) => {
    const cnt = r.targets != null ? `${r.reached ?? 0}/${r.targets}問` : "";
    if (r.verdict === "届かず") return { area: "届き", label: r.sw, status: "bad", owner: r.owner ?? DEFAULT_OWNER, why: `on の試験で目当ての印が出た問題が少ない（${cnt}）`, next: "材料がどこで落ちるかを件数で追う（入口の条件・時刻の窓・写しの中身）" };
    if (r.verdict === "印なし") return { area: "届き", label: r.sw, status: "unknown", owner: r.owner ?? DEFAULT_OWNER, why: "届きの印が無い（印を足すのが先）" };
    return { area: "届き", label: r.sw, status: "ok", owner: r.owner ?? DEFAULT_OWNER, why: `届いた ${cnt}` };
  });
}
/** 割合の物差し（core:* の xx%・n）: n が minN 未満は分からない・line 未満は悪い */
export function shareItem(o: { label: string; pct: number | null | undefined; n: number | null | undefined; owner?: string | null; line?: number; minN?: number; area?: HealthArea }): HealthItem {
  const line = o.line ?? 50, minN = o.minN ?? 3, owner = o.owner ?? DEFAULT_OWNER, area = o.area ?? "届き";
  if (o.pct == null || !o.n || o.n < minN) return { area, label: o.label, status: "unknown", owner, why: `数が少ない（${o.n ?? 0}）` };
  return o.pct < line ? { area, label: o.label, status: "bad", owner, why: `${o.pct}%（${o.n}・線 ${line}%）`, next: "低い所の行を朝の1枚の芯の欄で読む" } : { area, label: o.label, status: "ok", owner, why: `${o.pct}%（${o.n}）` };
}

// ── ② 効き ──────────────────────────────────────────────
/** switch-regress-watch の答え（SwitchVerdict の形だけ受け取る） */
export function regressItems(vs: ReadonlyArray<{ name: string; onDay: string; verdict: "down" | "keep" | "unknown"; metrics: ReadonlyArray<{ metric: string; scope: string; verdict: string; why: string }> }>, ownerOf: (name: string) => string = () => DEFAULT_OWNER): HealthItem[] {
  return vs.map((v) => {
    const d = v.metrics.find((m) => m.verdict === "down");
    if (v.verdict === "down") return { area: "効き", label: v.name, status: "bad", owner: ownerOf(v.name), why: `${v.onDay} に on・${d ? `${d.metric}/${d.scope} ${d.why}` : "物差しが下がった"}`, next: "下がった番を実物で読み、原因を3つ（材料が届いていない・場面の読み違い・AIX の番を返信にした）で分ける。戻すのは段階で読む部品だけ（rollout-watch）" };
    if (v.verdict === "unknown") return { area: "効き", label: v.name, status: "unknown", owner: ownerOf(v.name), why: `${v.onDay} に on・番が少ない` };
    return { area: "効き", label: v.name, status: "ok", owner: ownerOf(v.name), why: `${v.onDay} に on・変わらない` };
  });
}
/** rollout-watch の決定（WatchDecision の形だけ）: down＝悪い（夜の見張りが1段戻した／戻す）・thin＝分からない */
export function rolloutItems(ds: ReadonlyArray<{ name: string; action: "down" | "keep" | "thin"; from: string; to?: string; why: string }>, ownerOf: (name: string) => string = () => DEFAULT_OWNER): HealthItem[] {
  return ds.map((d) => d.action === "down"
    ? { area: "効き", label: d.name, status: "bad", owner: ownerOf(d.name), why: `段 ${d.from}→${d.to ?? "?"}（${d.why}）`, next: "戻した理由の番を実物で読み、直してから段を上げ直す（竹内さんに知らせる）" }
    : d.action === "thin" ? { area: "効き", label: d.name, status: "unknown", owner: ownerOf(d.name), why: d.why }
    : { area: "効き", label: d.name, status: "ok", owner: ownerOf(d.name), why: `段 ${d.from}・${d.why}` });
}

// ── ③ 費用 ──────────────────────────────────────────────
const r2 = (n: number) => Math.round(n * 100) / 100;
/**
 * 試験の費用: 1日の上限を超えた・確かな悪化のあった本がある＝悪い。
 *   2026-12-31 作業員W2（#1625 ①・型 T5「数え方の割れ」・統括役 12/31「試験の費用の判定は実の払い（DeepSeek＋Claude）を $10 と比べ、OpenAI の余りは別の1行にする」）:
 *   前は exam_runs の前の24時間（回の記録の額＝DeepSeek と OpenAI の和・Claude は入らない）を $10 と比べ、12/31 朝は昼の OpenAI の余りの試験
 *   （nmk1890s の組 $2.74・frs-oa $4.70）を含む 14本 $18.85 で「上限を超えた」と出た（控えの差の実の払いは DeepSeek $5.52・Claude $0＝上限の内）。
 *   竹内さんの決め 061d883d→a92080dd「この分は実の支払いが増えないので、1日 $5〜10 の試験の上限（Claude と DeepSeek の実の費用）とは別に数え、報告では分けて出す」・
 *   d2c52b34「試験のopenai１日１０ドルまで　deepsheekも１日１０ドルまで」（正本 exam-budget-canon）。
 *   split＝控えの差（budget:month_sums＝llm_usage_logs の数え）の試験の分の窓（spend-daily の examWindowsOf）: 実の払いと OpenAI の余りを別々に1日の上限と比べる。
 *   控えが抜けた日を含む差（2日分以上）で超えた窓は1日分か分からない＝分からない。
 *   控えの差が無い（費用の節が落ちた）時は回の記録の和しか無く分けられない: 2つの上限の和を超えた時だけ悪い（どちらかが確かに超えた）・上限の内は変わらない・間は分からない
 */
export function examCostItems(o: { runs: number; costUsd: number; worseLabels: readonly string[]; capUsd?: number; openaiCapUsd?: number; capacityLine?: string | null; split?: ReadonlyArray<ExamCostWindow> | null }): HealthItem[] {
  const cap = o.capUsd ?? EXAM_DEEPSEEK_DAILY_CAP_USD, capOa = o.openaiCapUsd ?? EXAM_OPENAI_DAILY_CAP_USD, out: HealthItem[] = [];
  const cl = o.capacityLine ? `・${o.capacityLine.replace(/^- /, "")}` : "";
  const ws = (o.split ?? []).filter((w) => [w.deepseekUsd, w.claudeUsd, w.openaiUsd].every((x) => typeof x === "number" && Number.isFinite(x)));
  if (ws.length) {
    const judge = (label: string, usdOf: (w: ExamCostWindow) => number, capX: number, head: string, next: string, okTail: string): HealthItem => {
      const xs = ws.map((w) => ({ w, usd: r2(usdOf(w)) }));
      const txt = xs.map((x) => `${x.w.label} $${x.usd.toFixed(2)}${x.w.gap ? "（控えが抜けた日を含む差）" : ""}`).join("・");
      const over = xs.filter((x) => x.usd > capX);
      if (over.some((x) => !x.w.gap)) return { area: "費用", label, status: "bad", owner: DEFAULT_OWNER, why: `${head} ${txt}・1日の上限 $${capX} を超えた（KB d2c52b34）`, next };
      if (over.length) return { area: "費用", label, status: "unknown", owner: DEFAULT_OWNER, why: `${head} ${txt}・上限 $${capX} を超えたのは控えが抜けた日を含む差＝1日分か分からない` };
      return { area: "費用", label, status: "ok", owner: DEFAULT_OWNER, why: `${head} ${txt}・1日の上限 $${capX}${okTail}` };
    };
    out.push(judge("試験の費用", (w) => w.deepseekUsd + w.claudeUsd, cap, "実の払い（DeepSeek＋Claude・控えの差）", "組の数を空き枠（night-capacity）の内に戻す", `／回の記録 ${o.runs}本 $${o.costUsd} は OpenAI の余りを含む照らし${cl}`));
    out.push(judge("試験の OpenAI の余り", (w) => w.openaiUsd, capOa, "OpenAI の余り（控えの差・実の払いとは別に数える KB a92080dd）", "OpenAI の試験の組を1晩の上限（EXAM_OPENAI_NIGHT_CAP_USD・余りの関所）の内に戻す", ""));
  } else if (!o.runs) out.push({ area: "費用", label: "試験の費用", status: "unknown", owner: DEFAULT_OWNER, why: "前の24時間に試験が無い" });
  else if (o.costUsd <= cap) out.push({ area: "費用", label: "試験の費用", status: "ok", owner: DEFAULT_OWNER, why: `$${o.costUsd}（${o.runs}本・上限 $${cap}・控えの差が無く回の記録の和）${cl}` });
  else if (o.costUsd > cap + capOa) out.push({ area: "費用", label: "試験の費用", status: "bad", owner: DEFAULT_OWNER, why: `$${o.costUsd}（${o.runs}本・回の記録の和＝DeepSeek と OpenAI）が2つの上限の和 $${cap + capOa} を超えた＝どちらかが上限を超えた（控えの差が無く分けられない）`, next: "組の数を空き枠（night-capacity）の内に戻す" });
  else out.push({ area: "費用", label: "試験の費用", status: "unknown", owner: DEFAULT_OWNER, why: `$${o.costUsd}（${o.runs}本）は上限 $${cap} を超えたが OpenAI の余りを含む回の記録の和（控えの差が無く分けられない・2つの上限の和 $${cap + capOa} の内）` });
  if (o.worseLabels.length) out.push({ area: "費用", label: "試験の確かな悪化", status: "bad", owner: DEFAULT_OWNER, why: `${o.worseLabels.length}本（${o.worseLabels.slice(0, 4).join("・")}）`, next: "悪化した問題を重点的に調べ、原因を3つで分けて直す（KB c2ffff73）" });
  return out;
}
/**
 * 本番の月の見込み: 特典を越えた・越える見込み＝悪い（overCredit は呼ぶ側が spend-daily の creditOverOf で決める＝直近の勢いのままの見込み）。
 *   2026-12-31 作業員W2（#1625 ②③）: 見込みは「直近の勢いのまま」と「区切りの平均の勢い」を並べる（悪いの判定は前者・後者は並べるだけ）。
 *   枠か区切りが手元の既定（控えの行に無い）の時は、その枠で悪いと決めない＝分からない（12/28 の台帳 #1984「OpenAI の月」は手元の既定の枠 $100 で積まれた行）
 */
export function spendItems(ls: ReadonlyArray<{ provider: string; spendUsd: number | string; forecastUsd: number | string; creditUsd?: number | string | null; overCredit?: boolean; paceForecastUsd?: number | null; paceUsd?: number | null; paceDays?: number | null; localDefault?: readonly string[] | null }>): HealthItem[] {
  return ls.filter((l) => Number(l.creditUsd ?? 0) > 0).map((l): HealthItem => {
    const fc = l.paceForecastUsd != null ? `直近${l.paceDays ?? "?"}日の勢い（1日 ${l.paceUsd ?? "?"}）なら区切りの終わり ${l.paceForecastUsd}・区切りの平均の勢いなら ${l.forecastUsd}` : `区切りの終わりの見込み ${l.forecastUsd}（区切りの平均の勢い・直近の勢いが無い）`;
    const label = `${l.provider} の月`;
    if (l.localDefault?.length) return { area: "費用", label, status: "unknown", owner: DEFAULT_OWNER, why: `今月 ${l.spendUsd}・${fc}・${l.localDefault.join("と")}が手元の既定（控えの行に無い・特典 ${l.creditUsd}）＝この枠では決めない` };
    return l.overCredit
      ? { area: "費用", label, status: "bad", owner: DEFAULT_OWNER, why: `今月 ${l.spendUsd}・${fc}（特典 ${l.creditUsd} を超える見込み）`, next: "振り分け（LLM_BUDGET_ROUTE）の線を見直す" }
      : { area: "費用", label, status: "ok", owner: DEFAULT_OWNER, why: `今月 ${l.spendUsd}・${fc}（特典 ${l.creditUsd}）` };
  });
}

// ── ④ 行き止まり・⑤ 答え漏れ ─────────────────────────────
/** 記録に載った数（前の日と比べる）。記録が無ければ分からない（今は #804 は手元の json・#814 は on の後） */
export function countItem(o: { area: HealthArea; label: string; now: number | null | undefined; prev?: number | null; owner?: string | null; noRecordWhy: string; next?: string }): HealthItem {
  const owner = o.owner ?? DEFAULT_OWNER;
  if (o.now == null) return { area: o.area, label: o.label, status: "unknown", owner, why: o.noRecordWhy };
  if (o.prev != null && o.now > o.prev) return { area: o.area, label: o.label, status: "bad", owner, why: `${o.prev}→${o.now}（増えた）`, next: o.next };
  return { area: o.area, label: o.label, status: "ok", owner, why: `${o.now}${o.prev != null ? `（前 ${o.prev}）` : ""}` };
}

// ── 束ねる ──────────────────────────────────────────────
const ORDER: HealthArea[] = ["効き", "届き", "答え漏れ", "行き止まり", "費用"];
/** 朝の1枚の欄（悪い所→変わらない所→分からない所・短く） */
export function brainHealthLines(items: ReadonlyArray<HealthItem>, maxBad = 8): string[] {
  const by = (s: HealthStatus) => items.filter((x) => x.status === s).sort((a, b) => ORDER.indexOf(a.area) - ORDER.indexOf(b.area));
  const bad = by("bad"), ok = by("ok"), unk = by("unknown");
  const group = (xs: HealthItem[]) => ORDER.map((a) => { const g = xs.filter((x) => x.area === a); return g.length ? `${a} ${g.length}（${g.slice(0, 4).map((x) => x.label).join("・")}${g.length > 4 ? "…" : ""}）` : ""; }).filter(Boolean).join("・");
  return [
    `### ブレインの健康（悪い ${bad.length}・変わらない ${ok.length}・分からない ${unk.length}）`,
    ...(bad.length ? bad.slice(0, maxBad).map((x) => `- 悪い｜${x.area}｜${x.label}｜${x.owner}｜${x.why.slice(0, 90)}`) : ["- 悪い所: なし"]),
    ...(bad.length > maxBad ? [`- 悪い所 ほか ${bad.length - maxBad}`] : []),
    `- 変わらない: ${group(ok) || "なし"}`,
    `- 分からない（番が少ない・記録が無い）: ${group(unk) || "なし"}`,
  ];
}
export type HealthLedgerRow = { title: string; owner: string; next: string; area: string; priority: number };
/** 台帳に積む候補（悪い所だけ・既に開いている題は積まない）。積むかは呼ぶ側が brainHealthLedgerOn で決める */
export function brainHealthLedger(items: ReadonlyArray<HealthItem>, openTitles: readonly string[]): HealthLedgerRow[] {
  // 2026-12-10 作業員F（二重の台帳の行の根本 その2）: 題の全文で比べていたので、ラベルの（…）が毎朝変わると同じ行をもう1行足していた → 題の頭（「（」の前）で比べる
  const keyOf = (t: string) => { const h = titleHeadOf(t); return headMergeable(h) ? h : t.replace(/\s/g, ""); };
  const have = new Set(openTitles.map(keyOf));
  return items.filter((x) => x.status === "bad").map((x) => ({ title: `ブレインの健康: ${x.area}: ${x.label}`, owner: x.owner, next: `${x.why}${x.next ? `／次: ${x.next}` : ""}`.slice(0, 400), area: "ブレインの健康", priority: x.area === "効き" ? 10 : 20 }))
    .filter((r) => !have.has(keyOf(r.title)));
}

// ── 閉じる（2026-12-31 統括役・台帳 #2162・柱9「正本1つ・同じ型は束ねる・退役は消さない・毎朝数える」）──────────────
//   見つけた所: brainHealthLedger は悪い所の行を足すだけで閉じる手が無かった＝12/31 の朝に開いた「ブレインの健康: %」52本のうち、
//   今朝も悪いのは4本・悪くない2本・今朝の点検に項目そのものが無い46本（届き 43＝届きの点検は前の晩の組だけを見る・古い「一番弱い節」2・外れた項目 1）。
//   しかも題の頭が同じ開いた行があると新しい行を足さない＝古い行が新しい晩の「届かず」を吸い込み、中身が古いまま残っていた。
//   理解の書面（直す前・CLAUDE.md 8）:
//   ① 形＝毎朝の繰り返しの中の分かれ道: 今朝も悪い→そのまま／悪くない→done／一番弱い節が別の節に変わった→dropped／
//      今朝の点検に出ない（HEALTH_CLOSE_MIN_AGE_DAYS 日以上前の行）→dropped／分からない・新しい行→そのまま。閉じてから足す（同じ朝に悪ければ新しい行が立つ）
//   ② 前提: 入口＝その朝の items と開いた「ブレインの健康: %」の行。例外: 項目が HEALTH_CLOSE_MIN_ITEMS より少ない朝（読みの失敗）は閉じない・
//      found_gap でない行（竹内さんの頼み等）は閉じない（KB e5927f92）・1朝に HEALTH_CLOSE_MAX まで
//   ③ 入れ物: 台帳の stage（done／dropped）・done_at・next_step の頭に1行（前の行は消さない）。done は「点検で緑に戻った（」の頭＝4点の門（#1601・pattern-book.AUTO_GAP_CLOSE_RE）が
//      点検の台本が自分で閉じた行として外す・dropped は「閉じた理由:」の頭＝理由の無い dropped の点検（stall-detectors.DROP_REASON_RE）に当たらない
//   ④ 言い直し: 点検が出さなくなった自分の行は、作った点検が毎朝自分で閉じ、訳を残す
//   止める: BRAIN_HEALTH_LEDGER_CLOSE=off（既定 on・記録だけの台帳の片付け）
export type HealthOpenRow = { id: number; title: string; created_at: string | null; origin?: string | null };
export type HealthClose = { id: number; title: string; stage: "done" | "dropped"; why: string };
export const HEALTH_CLOSE_MIN_ITEMS = 8;
export const HEALTH_CLOSE_MIN_AGE_DAYS = 7;
export const HEALTH_CLOSE_MAX = 60;
/** 1つの値だけが今の物になる項目の頭（今朝は別の値が今の物＝前の値の行は外れた） */
export const HEALTH_SINGLE_VALUE_HEADS: readonly string[] = ["地図の一番弱い節"];
export const brainHealthCloseOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => (env.BRAIN_HEALTH_LEDGER_CLOSE ?? "on").trim().toLowerCase() !== "off";
const HEALTH_PREFIX = "ブレインの健康: ";
/** 閉じる行（純関数・どれも訳の文を持つ）。題の比べは brainHealthLedger と同じ鍵（「（」の前の頭） */
export function brainHealthLedgerClose(items: ReadonlyArray<HealthItem>, open: ReadonlyArray<HealthOpenRow>, nowMs: number): HealthClose[] {
  if (items.length < HEALTH_CLOSE_MIN_ITEMS) return [];
  const keyOf = (t: string) => { const h = titleHeadOf(t); return headMergeable(h) ? h : t.replace(/\s/g, ""); };
  const rank = (s: HealthStatus) => (s === "bad" ? 0 : s === "unknown" ? 1 : 2);
  const today = new Map<string, HealthItem>();
  for (const x of items) { const k = keyOf(`${HEALTH_PREFIX}${x.area}: ${x.label}`); const was = today.get(k); if (!was || rank(x.status) < rank(was.status)) today.set(k, x); }
  const single = (label: string) => HEALTH_SINGLE_VALUE_HEADS.find((h) => label.startsWith(`${h}: `)) ?? null;
  const out: HealthClose[] = [];
  for (const r of open) {
    if (out.length >= HEALTH_CLOSE_MAX) break;
    if (!r.title.startsWith(HEALTH_PREFIX) || (r.origin != null && r.origin !== "found_gap")) continue;
    const it = today.get(keyOf(r.title));
    if (it) { if (it.status === "ok") out.push({ id: r.id, title: r.title, stage: "done", why: `今朝の点検で悪くない（${it.why}）` }); continue; }
    const rest = r.title.slice(HEALTH_PREFIX.length), sep = rest.indexOf(": ");
    const area = sep > 0 ? rest.slice(0, sep) : "", label = sep > 0 ? rest.slice(sep + 2) : rest;
    const head = single(label);
    if (head) {
      const now = items.find((x) => x.area === area && single(x.label) === head);
      if (now) { out.push({ id: r.id, title: r.title, stage: "dropped", why: `今の${head}は「${now.label.slice(head.length + 2)}」（この値は外れた・${now.status === "bad" ? "今の値の行が残る" : "今の値は悪くない"}）` }); continue; }
    }
    const days = r.created_at ? Math.floor((nowMs - Date.parse(r.created_at)) / 86_400_000) : NaN;
    if (!Number.isFinite(days) || days < HEALTH_CLOSE_MIN_AGE_DAYS) continue;
    out.push({ id: r.id, title: r.title, stage: "dropped", why: area === "届き"
      ? `今朝の点検に出ない・${days}日前の行（届きの点検は前の晩の組だけを見る＝その晩の試験の話。新しい晩で届かなければ新しい行が立つ）`
      : `今朝の点検に項目が無い・${days}日前の行（点検の項目から外れた）` });
  }
  return out;
}
