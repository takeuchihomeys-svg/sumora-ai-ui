// app/lib/cond-scope-brain.ts — 条件の言い直しの範囲（いつも／今回だけ／条件でない）をブレインが決める線（作業員E ④・2026-12-09）
//
// 竹内さんの決定 12/09（設計知見 f77f229c）「物件検索の決め打ちは全部ブレインと連携してより精度が上がるように」:
//   今は condition-change-scope.ts の文の語（正規表現）の 2〜4 とエリアの追加の依頼がブレインの答えより強い。
//   ① 材料の1行: 文の語の読み（全部）を顧客条件の行の後ろに足す（condScopeMaterialLine）。決めるのはブレイン
//   ② 出力の欄: condition_change_items（どの項目を・足す／入れ替える／外す／ゆるめる）を JSON に足す（condScopeCallField）
//   ③ 受け取り: resolveConditionChangeScope({ brainFirst: true }) がブレインの答えを採り、強い「今回だけ」の語だけ今のまま安全側に先に残す。
//      決定論の読みと食い違った番は condition_scope_decisions.evidence に「決定論 …」で残す（condScopeDisagreeEvidence・DDL なし）
// スイッチ BRAIN_COND_SCOPE_FIRST（段階で読む・既定 off）。off の間はプロンプトも出力も判断も今まで通り（どの関数も空・undefined を返す）。
//
// 実データ（2026-12-09 作業員E・condition_scope_decisions 30日・LLM なし）:
//   ・文の語がブレインと食い違って勝った番は 3（「参考までに送りました」＝お客様が資料を送った文に強い今回だけの語が当たった／
//     「東大阪ではなく、阪急京都線付近で同じような物…」／「上本町の方もあれば」）＝正規表現の優先が効く場面は少ない
//   ・ブレインの temporary は 30日で 30番。スタッフの動きで当たり外れが付いた 10番は全部 permanent（返事「〜も含めて」「条件に加え」・人が直したまま）
//   ・3日以内に元へ戻った条件の書き込み 7行のうち 6行は scope:temporary（brain）の戻し。お客様の文は「〜ならどうですか」「〜まで広げると」
//     「ほか、〜で…ありますか」「〜を望むと家賃は」＝広げる問い。スタッフは「〜も含めて」で登録の条件に足していた
//   → ブレインに決めさせるだけでは temporary の誤りが増える恐れがあるので、欄の説明に「広げる問いは足す（permanent・op add）」を入れる（材料の書き方の直し）
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { scopeCuesOf, type ScopeDecision } from "./condition-change-scope";
import type { CondItem } from "./condition-tiers";
import { widenQuestionCue } from "./condition-intent";

type Env = Record<string, string | undefined>;
const envOf = (): Env => (typeof process !== "undefined" ? process.env : {});
export const condScopeBrainFirstOn = (env: Env = envOf()) => stagedOn("BRAIN_COND_SCOPE_FIRST", env, STAGE_OFF);

export const COND_SCOPE_ITEMS: ReadonlyArray<CondItem> = ["floor_plan", "floor_area", "area", "rent", "building_age", "floor_level", "equipment", "move_in", "walk", "initial_cost"];
export type CondScopeOp = "add" | "replace" | "remove" | "relax";
export type CondScopeItem = { item: CondItem; op: CondScopeOp; quote: string | null };

export const COND_SCOPE_ITEMS_FIELD = `"condition_change_items": "condition_change_type が非null の時だけ、言い直した項目の配列。[{\\"item\\": \\"floor_plan|floor_area|area|rent|building_age|floor_level|equipment|move_in|walk|initial_cost\\", \\"op\\": \\"add|replace|remove|relax\\", \\"quote\\": \\"お客様の言葉そのまま（30字以内）\\"}]。op: add＝今の条件に足す（〜も・〜まで広げると・〜ならどうですか・ほか〜で…ありますか）／replace＝入れ替える（〜ではなく・〜に変えて）／remove＝外す／relax＝ゆるめる（家賃を上げる・徒歩を延ばす等）。顧客条件の行の『条件の言い直しの読み』は手掛かりの正規表現の読みで、決めるのはあなた（condition_change_scope もこの読みを見て決める）。実際のスタッフは、広げる問い（〜ならどうですか・〜まで広げると・ほか〜で…ありますか）を『〜も含めて』で登録の条件に足している（30日で今回だけにした番は0）＝この形は permanent・op add。今回だけ（temporary）は『今回だけ』『一旦』『比較で』のようにお客様が期間を限った時だけ。condition_change_type が null なら null"`;

/** 未返信のお客様の発言（最後のスタッフの発言より後）。材料の読みはこれだけに当てる */
export function unrepliedCustomerTexts(messages: ReadonlyArray<{ sender: string; text: string | null }> | null | undefined): string[] {
  const list = messages ?? [];
  let i = list.length - 1;
  const out: string[] = [];
  for (; i >= 0; i--) {
    const m = list[i];
    if (m.sender === "customer") { if (m.text) out.unshift(m.text); continue; }
    if (m.sender === "staff") break;
  }
  return out;
}

const clip = (s: string, n = 20) => (s.length > n ? s.slice(0, n) + "…" : s);

/** 条件の語（間取り・家賃・駅・広さ・築・階・入居・設備 等）。広く取りすぎない＝お礼だけ・手続きの質問には当たらない */
export const COND_WORD_RE = /間取り|ワンルーム|[1-5１-５]\s*(?:SLDK|LDK|SDK|DK|K|R)(?![A-Za-z])|家賃|賃料|予算|万円|円以下|円以内|徒歩|駅|沿線|築|階以上|[0-9０-９]階|エリア|地域|平米|㎡|帖|畳|広さ|広め|初期費用|入居|設備|オートロック|独立洗面|バス・?トイレ|ペット|駐車場|宅配ボックス/i;

/** この番に条件の言い直しの読みを頼むか（未返信のお客様の発言に、今回だけ等の語・広げる問いの形・条件の語のどれかがある） */
export function condScopeTurnHit(messages: ReadonlyArray<{ sender: string; text: string | null }> | null | undefined): boolean {
  for (const t of unrepliedCustomerTexts(messages)) {
    const c = scopeCuesOf(t);
    if (c.temporary || c.weak || c.future || c.permanent || c.areaAsk) return true;
    if (widenQuestionCue(t)) return true;
    if (COND_WORD_RE.test(t.normalize("NFKC"))) return true;
  }
  return false;
}

/** ① 材料の1行の中身（スイッチを見ない・テスト用）。どの語も当たらなければ空 */
export function condScopeMaterialText(texts: ReadonlyArray<string>): string {
  const hits: string[] = [];
  for (const t of texts) {
    const c = scopeCuesOf(t);
    const parts: string[] = [];
    if (c.temporary) parts.push(`今回だけの語「${clip(c.temporary)}」`);
    if (c.weak) parts.push(`弱い今回だけの語「${clip(c.weak)}」`);
    if (c.future) parts.push(`これからの語「${clip(c.future)}」`);
    if (c.permanent) parts.push(`切り替えの語「${clip(c.permanent)}」`);
    if (c.areaAsk) parts.push(`エリアの追加の依頼「${clip(c.areaAsk)}」（竹内さんの決め 10/06: 希望エリアに足す）`);
    if (parts.length) hits.push(parts.join("・"));
  }
  if (!hits.length) return "";
  return `\n【条件の言い直しの読み（正規表現・材料）】${hits.join(" ／ ")}。今回だけか切り替えかを決めるのはあなた（condition_change_scope・condition_change_items）`;
}

/** ① 顧客条件の行の後ろに足す材料（off・語が無い時は空＝プロンプトは今と同じ） */
export function condScopeMaterialLine(messages: ReadonlyArray<{ sender: string; text: string | null }> | null | undefined, env?: Env): string {
  if (!condScopeBrainFirstOn(env)) return "";
  return condScopeMaterialText(unrepliedCustomerTexts(messages));
}

/** ② 呼び出しごとの出力の欄（system の固定部分は変えない＝キャッシュを壊さない。off・当たらない番は空）
 *  2026-12-09 統括役の決め（on1b で q545・q106 が off より悪化＝言葉の無い番にも欄が入ってプロンプトが変わった恐れ）:
 *  未返信のお客様の発言に、今回だけ等の語・広げる問いの形・条件の語のどれかがある番だけ足す。それ以外の番は off とプロンプトが1文字も変わらない */
export function condScopeCallField(messages: ReadonlyArray<{ sender: string; text: string | null }> | null | undefined, env?: Env): string {
  if (!condScopeBrainFirstOn(env) || !condScopeTurnHit(messages)) return "";
  return `
【出力に足す欄（条件の言い直しの項目）】JSON の最上位に次の欄も足す: ${COND_SCOPE_ITEMS_FIELD}`;
}

/** ブレインの欄を読む（形が違う物は捨てる・最大6件） */
export function normalizeCondScopeItems(v: unknown): CondScopeItem[] | null {
  if (!Array.isArray(v)) return null;
  const ops = new Set<CondScopeOp>(["add", "replace", "remove", "relax"]);
  const items = new Set<string>(COND_SCOPE_ITEMS);
  const out: CondScopeItem[] = [];
  for (const x of v) {
    const r = x as { item?: unknown; op?: unknown; quote?: unknown } | null;
    const item = typeof r?.item === "string" ? r.item.trim() : "";
    const op = typeof r?.op === "string" ? r.op.trim().toLowerCase() : "";
    if (!items.has(item) || !ops.has(op as CondScopeOp)) continue;
    const quote = typeof r?.quote === "string" && r.quote.trim() ? r.quote.trim().slice(0, 30) : null;
    out.push({ item: item as CondItem, op: op as CondScopeOp, quote });
    if (out.length >= 6) break;
  }
  return out.length ? out : null;
}

/** ③ ブレインの JSON から欄を取り出す（off・条件の言い直しでない番は undefined＝meta に何も足さない） */
export function condScopeItemsOf(parsed: unknown, conditionChangeType: string | null | undefined, env?: Env): CondScopeItem[] | null | undefined {
  if (!condScopeBrainFirstOn(env) || !conditionChangeType) return undefined;
  return normalizeCondScopeItems((parsed as { condition_change_items?: unknown } | null)?.condition_change_items);
}

/**
 * 記録の evidence（condition_scope_decisions.evidence・DDL なし）。ブレインが決めて決定論の読みと食い違った時だけ
 * 「決定論 text_permanent「ではなく」→permanent／ブレイン temporary」の形。そうでなければ今まで通りの evidence
 */
export function condScopeDisagreeEvidence(d: ScopeDecision, items?: ReadonlyArray<CondScopeItem> | null): string | null {
  const itemsTxt = items?.length ? ` 項目 ${items.map((i) => `${i.item}:${i.op}`).join(",")}` : "";
  if (d.by === "brain" && d.det && d.disagree) {
    return `決定論 ${d.det.by}「${clip(String(d.det.evidence ?? ""), 24)}」→${d.det.scope}／ブレイン ${d.scope}${itemsTxt}`.slice(0, 200);
  }
  if (d.by === "brain" && itemsTxt) return itemsTxt.trim().slice(0, 200);
  return d.evidence;
}
