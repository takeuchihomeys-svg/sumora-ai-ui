// scripts/lib/fit-focus-gold.ts — 当てはめの輪 (b) 重点・優先順位の正解＝竹内さんの送信の読み解き（台帳 #1721・純関数・LLM の口は持たない）
//
// 2026-12-25 作業員W2（統括役 12/25 10:32「(b)(e) の正解は形の表を使わず、(b)=竹内さんの送信の読み解き（先に答えた事・後に回した事・省いた事）」）:
//   ①形: 番ごとに1回の読み（夜・OpenAI の余り・伏せた文・scripts/fit-loop.ts --gold-b の時だけ＝既定 off）→ 正解の札
//        （お客様の言った事ごとの 扱い answered/deferred/omitted と送信の中の順 rank・竹内さんが足した事 added・送信の中身の順 order）
//        → 当てはめの輪の予測の重点（focus）と比べる数え（段ごと）。予測の流れも当て方も変えない
//   ②前提: 番＝当てはめの輪の組（今夜の組と同じ番）。お客様の塊＝この番の最初の通の直前に続くお客様の通（無い番＝こちらから送った番は points が空）。
//        竹内さんの送信＝この番の最初の通から次のお客様の通の前まで（竹内さん・書き手の分からないこちらの通。ほかの従業員の通は入れない）。
//        例外: 申込の書類が送信の中にある番は読まない（試験の決まり）・伏せた後も個人の値が残る番は読まない・画像だけの通は「（文なし）」
//   ③入れ物: 正解は札だけを残す（重点の種類×扱い×順・足した事・中身の順）。お客様の言葉の言い換え（label）は読みの助けに書かせるが残さない。
//        予測の側は重点1つ（focus）だけ＝v1 は「竹内さんの送信の一番先の重点（lead）と同じか」「中身の順の2つ目までに入るか」と、
//        竹内さんが後に回した事・触れなかった事のある番の数。優先順位の全部（順の一致）は予測に順の欄を足してから（次の版・予測の指示文が変わる）
//   ④言い直し: 竹内さんがその番の送信で、お客様の言った事のどれを先に答え、どれを後に回し（約束・あとで）、どれに触れなかったかを読んで正解にし、
//        予測の重点がそれと同じかを数える（竹内さんの一手の形から重点を決める表＝focusOfAix のような表は使わない）
import { FOCUS_KINDS, FOCUS_LABEL, type Focus } from "../../app/lib/conductor-focus";
import { buttonLabelOf, cleanFlowText, turnKeyOf, type FitRow, type FitStep, type FitUsage, type FlowItem } from "./fit-loop";

export const FOCUS_GOLD_VERSION = "focus-gold-v1";
/** 使い方の表の名札（provider-profile.profileRoleOf: judge_ で始まる＝読み解いて札を付ける係） */
export const FOCUS_GOLD_ROUTE = "judge_fit_focus";
export const HANDLED = ["answered", "deferred", "omitted"] as const;
export type Handled = (typeof HANDLED)[number];
export const HANDLED_NOTE: Readonly<Record<Handled, string>> = {
  answered: "この送信の中で答えた・応えた",
  deferred: "後に回した（確かめてご連絡・お送りしますと約束した／あとでと言った）",
  omitted: "送信のどこにも触れていない",
};
export const GOLD_LIMITS = { custLines: 8, custChars: 280, sends: 6, sendChars: 420, points: 5 } as const;

const isFocus = (x: unknown): x is Focus => typeof x === "string" && (FOCUS_KINDS as readonly string[]).includes(x);
const cut = (s: string, n: number): string => { const t = cleanFlowText(s); const cs = [...t]; return cs.length > n ? `${cs.slice(0, n).join("")}…` : t; };

// ─── 読む材料 ─────────────────────────────────────────────────────────────────
export type GoldInput = { customer: string[]; sends: Array<{ aix: string | null; text: string }> };
/** 伏せた通の並び（fit-loop の prepareConv の items）・番の最初の通の位置 idx・次のお客様の通の位置 endIdx（無ければ -1）→ お客様の塊と竹内さんの送信 */
export function goldInputOf(items: ReadonlyArray<FlowItem>, idx: number, endIdx: number): GoldInput {
  const customer: string[] = [];
  for (let i = idx - 1; i >= 0 && items[i]?.who === "customer"; i--) customer.unshift(items[i].text);
  const end = endIdx >= 0 ? endIdx : items.length;
  const sends = items.slice(Math.max(0, idx), end).filter((x) => x.who === "takeuchi" || x.who === "ours").map((x) => ({ aix: x.aix ? x.aix.type ?? "unknown" : null, text: x.text }));
  return { customer: customer.slice(-GOLD_LIMITS.custLines), sends: sends.slice(0, GOLD_LIMITS.sends) };
}
export function goldUserOf(g: GoldInput): string {
  const L = ["【お客様の直前の発言（古い順）】"];
  if (g.customer.length) for (const x of g.customer) L.push(`- ${cut(x, GOLD_LIMITS.custChars) || "（文なし）"}`);
  else L.push("（無し＝こちらから送った番）");
  L.push("", "【竹内さんの送信（送った順）】");
  if (!g.sends.length) L.push("（無し）");
  g.sends.forEach((s, i) => L.push(`${i + 1}. ${s.aix ? `AIX【${buttonLabelOf(s.aix === "unknown" ? null : s.aix)}】` : "文"}: ${cut(s.text, GOLD_LIMITS.sendChars) || "（文なし）"}`));
  return L.join("\n");
}

// ─── 指示文（全部の番で同じ＝キャッシュ）────────────────────────────────────────
let sysCache: string | null = null;
export const GOLD_EXAMPLE = '{"points":[{"label":"空きの確認","focus":"promise_make","handled":"deferred","rank":1},{"label":"初期費用","focus":"answer","handled":"answered","rank":2},{"label":"駐車場","focus":"answer","handled":"omitted","rank":null}],"added":["propose"],"order":["promise_make","answer","propose"]}';
export function goldSystemPromptOf(): string {
  if (sysCache) return sysCache;
  sysCache = [
    `あなたは大阪の賃貸仲介の店長・竹内さんの送信を読み解く係です（${FOCUS_GOLD_VERSION}）。お客様の直前の発言と、それに竹内さんが返した送信（手で書いた文・AIX＝画面のボタンで送る決まった形の案内）を読みます。竹内さんの送信が正解で、良し悪しは付けません。`,
    "",
    "【読む事】",
    "points: お客様の直前の発言の中の、言った事・聞いた事・頼んだ事を1つずつ（多くて5つ・お礼や挨拶だけなら「お礼」の1つ）。label は16字以内の短い言い換え（名前・物件名・住所・金額・日付・電話番号は書かない）。",
    `  handled（竹内さんの扱い）: ${HANDLED.map((k) => `${k}=${HANDLED_NOTE[k]}`).join("／")}`,
    "  rank: 竹内さんの送信の中でその事に触れた順（1＝一番先）。omitted は null。",
    "  focus: 竹内さんがその事にどう応じたかの重点（下の種類から1つ・omitted は応じるならどの重点か）。",
    "added: お客様が言っていないのに竹内さんが自分から足した事（重点の種類で・送信の順に・無ければ []）。",
    "order: 竹内さんの送信の中身の順（重点の種類で・先に書いた物から・同じ種類は1回）。",
    `【重点の種類】${FOCUS_KINDS.map((k) => `${k}=${FOCUS_LABEL[k]}`).join("／")}`,
    "",
    "【決まり】",
    "・「確認してご連絡します」「お送りします」のように後で果たすと言った物は deferred（focus は promise_make）。前に約束した物の結果を出したら answered（focus は promise_keep）。",
    "・AIX は決まった形の案内。物件確認した＝確かめた結果で答えた・見積書＝費用の答え（前に約束していれば promise_keep）・物件ピックアップ／物件オススメ＝物件を出した・内覧の案内／待ち合わせ場所＝決めに行った、のように中身で読む。",
    "・お客様の発言が無い番（こちらから送った番）は points を [] にして added と order だけ。",
    "",
    "【出力】次の形の JSON を1つだけ。説明の文・お客様や竹内さんの文の写しは書かない。",
    GOLD_EXAMPLE,
  ].join("\n");
  return sysCache;
}

// ─── 答えの読み（札だけを残す＝label は捨てる）─────────────────────────────────────
export type GoldPoint = { focus: Focus | null; handled: Handled; rank: number | null };
export type FocusGold = { v: string; points: GoldPoint[]; added: Focus[]; order: Focus[]; lead: Focus | null; errors: string[] };
export function parseFocusGold(raw: string | null | undefined): FocusGold | null {
  const s = String(raw ?? "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  let j: Record<string, unknown>;
  try { j = JSON.parse(s.slice(a, b + 1)) as Record<string, unknown>; } catch { return null; }
  if (!j || typeof j !== "object") return null;
  const errors: string[] = [];
  const points: GoldPoint[] = (Array.isArray(j.points) ? (j.points as unknown[]) : []).slice(0, GOLD_LIMITS.points).flatMap((p) => {
    if (!p || typeof p !== "object") { errors.push("point"); return []; }
    const o = p as Record<string, unknown>;
    const h = String(o.handled ?? "");
    if (!(HANDLED as readonly string[]).includes(h)) { errors.push("handled"); return []; }
    const handled = h as Handled;
    const rk = Number(o.rank);
    const rank = handled === "omitted" ? null : Number.isInteger(rk) && rk >= 1 && rk <= 20 ? rk : null;
    if (handled !== "omitted" && rank === null) errors.push("rank");
    if (!isFocus(o.focus)) errors.push("point_focus");
    return [{ focus: isFocus(o.focus) ? o.focus : null, handled, rank }];
  });
  const fl = (x: unknown): Focus[] => [...new Set((Array.isArray(x) ? (x as unknown[]) : []).filter(isFocus))];
  const added = fl(j.added), order = fl(j.order);
  if (Array.isArray(j.order) && (j.order as unknown[]).length && !order.length) errors.push("order");
  const ranked = points.filter((p) => p.rank !== null && p.focus).sort((x, y) => x.rank! - y.rank!);
  const lead = order[0] ?? ranked[0]?.focus ?? added[0] ?? null;
  return { v: FOCUS_GOLD_VERSION, points, added, order, lead, errors };
}

// ─── 比べ ───────────────────────────────────────────────────────────────────
export type FocusMatch = "hit" | "in2" | "miss" | "no_gold" | "no_pred";
/** 予測の重点と正解: 一番先の重点と同じ＝hit・中身の順の2つ目までに入る＝in2・ほか miss */
export function focusMatchOf(pred: Focus | null | undefined, g: FocusGold | null | undefined): FocusMatch {
  if (!g || !g.lead) return "no_gold";
  if (!pred) return "no_pred";
  if (pred === g.lead) return "hit";
  return g.order.slice(0, 2).includes(pred) ? "in2" : "miss";
}
export type FocusStepStats = {
  n: number; hit: number; in2: number; miss: number; noGold: number; noPred: number;
  /** 一番先の重点と同じ割合・2つ目までに入る割合（分母＝正解と予測がそろった番） */
  lead1: number | null; top2: number | null;
  /** 外れの組（正解の一番先 → 予測）の多い順 */
  pairs: Array<{ gold: Focus; pred: Focus; n: number }>;
  /** 正解の側だけの数: 竹内さんが後に回した事のある番・触れなかった事のある番（正解のある番のうち） */
  deferredTurns: number; omittedTurns: number;
};
const pct1 = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);
/** 当てはめる組の行（段ごと）を正解の札と比べる。正解は 番の鍵（turnKeyOf）→ 札 */
export function focusStatsOf(rows: ReadonlyArray<FitRow>, gold: ReadonlyMap<string, FocusGold>): Partial<Record<FitStep, FocusStepStats>> {
  const by = new Map<FitStep, FitRow[]>();
  for (const r of rows) { if (r.group !== "fit") continue; if (!by.has(r.step)) by.set(r.step, []); by.get(r.step)!.push(r); }
  const out: Partial<Record<FitStep, FocusStepStats>> = {};
  for (const [step, xs] of by) {
    const c = { hit: 0, in2: 0, miss: 0, no_gold: 0, no_pred: 0 } as Record<FocusMatch, number>;
    const pm = new Map<string, number>();
    let deferredTurns = 0, omittedTurns = 0;
    for (const r of xs) {
      const g = gold.get(turnKeyOf(r)) ?? null;
      const m = focusMatchOf(r.ok ? r.ans?.focus ?? null : null, g);
      c[m]++;
      if (g && g.lead) {
        if (g.points.some((p) => p.handled === "deferred")) deferredTurns++;
        if (g.points.some((p) => p.handled === "omitted")) omittedTurns++;
      }
      if ((m === "miss" || m === "in2") && g?.lead && r.ans?.focus) { const k = `${g.lead}>${r.ans.focus}`; pm.set(k, (pm.get(k) ?? 0) + 1); }
    }
    const both = c.hit + c.in2 + c.miss;
    out[step] = {
      n: xs.length, hit: c.hit, in2: c.in2, miss: c.miss, noGold: c.no_gold, noPred: c.no_pred,
      lead1: pct1(c.hit, both), top2: pct1(c.hit + c.in2, both),
      pairs: [...pm.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => { const [gl, pr] = k.split(">") as [Focus, Focus]; return { gold: gl, pred: pr, n }; }),
      deferredTurns, omittedTurns,
    };
  }
  return out;
}

// ─── 正解の行（手元の置き場・札と数だけ）──────────────────────────────────────────
export type GoldRow = {
  v: string; night: string; conv: string; n: number; at: string; model: string;
  ok: boolean; err: string | null; ms: number; usage: FitUsage; usd: number;
  gold: FocusGold | null;
  /** 読んだ材料の大きさだけ（お客様の通の数・竹内さんの通の数・文の字数） */
  sizes: { cust: number; sends: number; chars: number };
};
/** 番ごとに一番新しい読めた行（読めなかった行は数えない） */
export function goldMapOf(rows: ReadonlyArray<GoldRow>): Map<string, FocusGold> {
  const m = new Map<string, FocusGold>();
  for (const r of rows) if (r.ok && r.gold && r.gold.v === FOCUS_GOLD_VERSION) m.set(turnKeyOf(r), r.gold);
  return m;
}
/** 段ごとの1行（表示用） */
export function focusLineOf(fb: Partial<Record<FitStep, FocusStepStats>> | null | undefined, steps: ReadonlyArray<FitStep>): string {
  const xs = steps.filter((s) => fb?.[s]);
  if (!xs.length) return "(b) 重点: 正解の読みが無い＝測れない（--gold-b で竹内さんの送信を読む）";
  const f = (x: number | null) => (x === null ? "—" : `${x}%`);
  const first = fb![xs[0]]!;
  return `(b) 重点（竹内さんの送信の一番先の重点と同じ／中身の順の2つ目まで）: ${xs.map((s) => `${s} ${f(fb![s]!.lead1)}／${f(fb![s]!.top2)}（n ${fb![s]!.hit + fb![s]!.in2 + fb![s]!.miss}）`).join("・")}`
    + `｜竹内さんが後に回した事のある番 ${first.deferredTurns}・触れなかった事のある番 ${first.omittedTurns}｜正解の読みが無い番 ${first.noGold}`;
}
