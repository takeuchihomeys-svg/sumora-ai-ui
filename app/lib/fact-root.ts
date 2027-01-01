// app/lib/fact-root.ts — 文の外れのうち「事実が違う」1つ（種類×側）ごとに、なぜ違ったか（根）を決める（台帳 #2221・#2217 の事実の層・純関数・DB/LLM なし）
//
// 2027-01-01 作業員W1（竹内さん 01/01 13時台「事実が違うところは、なんで事実が違うんか…根本的な部分をちゃんと知られへんかったら…材料とか届いてないと
//   何か連携できてない部分とかがあるっていう可能性もあるし、何か取り切れてないところとかがあるとか、土台がないとかあるから」・KB 178b3086・統括役の頼み）
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 事実の違い1つ（種類 money／datetime／property／name × 側 conflict／draftOnly／staffOnly）ごとの分かれ道。根は下の順で最初に当たった1つ。
//      正しい値（スタッフの値）がどこにあったか（書き手の材料・判定の窓の会話・窓より前の会話・DB の記録・どこにも無い）と、
//      違う値（下書きの値）がどこから来たか（会話・材料・記録にある／どこにも無い）の2つで決める。
//   ② 前提: 入口は見張りの番（line_watch_turns の verdict_detail.facts＝種類の名前だけ）と試験の答案。値は呼ぶ側が文から factTokensOf（edit-diff・判定と同じ物差し）で
//      読み直す（DB に値は残っていない）。出口は根と層と連携の切れ目だけ（値・本文は返さない）。例外: 読み直しで字が取れない番は「分からない」。
//      書き手の材料（writerMats）が無い番は「材料を見ていない」として、窓の会話だけで「届いていた」を決める（unseen に残す）。
//   ③ 入れ物: #2217 の外れの層（app/lib/miss-layer.ts）の印（LayerFlag）に変えて、同じ朝の1枚と quality_daily（fact_root:*）に出す。
//      土台が無い・連携の切れ（材料に載らない・取り切れていない）は「土台の穴の型」として台帳に入れ切る（app/lib/foundation-gap.ts）。
//   ④ 竹内さんの言葉の言い直し: 日付や数字が違った時、正しい値が AI に届く所にあったのに違う値を書いたのか（読み違い・作った値）、届いていなかったのか
//      （材料に載らない・取り切れていない）、そもそも記録する所が無いのか（土台）、スタッフだけが知る事なのか（AIX の番）、書き方の差なのか（物差し）を
//      1つずつ決めて数え、多い根から直す。
import { factTokensOf, type FactKind } from "./edit-diff";
import type { LayerFlag, LedgerItem, LinkStage, MissLayerId } from "./miss-layer";

export type FactSide = "conflict" | "draftOnly" | "staffOnly";
export const FACT_SIDES: readonly FactSide[] = ["conflict", "draftOnly", "staffOnly"];
export const FACT_SIDE_JA: Readonly<Record<FactSide, string>> = { conflict: "食い違い", draftOnly: "下書きだけ", staffOnly: "スタッフだけ" };
export const FACT_KIND_JA: Readonly<Record<FactKind, string>> = { money: "金額", datetime: "日時", property: "物件", name: "名前" };
export const FACT_KINDS_ALL: readonly FactKind[] = ["money", "datetime", "property", "name"];

export type FactRootId = "measure" | "staff_only" | "no_foundation" | "not_captured" | "not_loaded" | "fabricated" | "misread" | "omitted" | "over_state" | "unknown";
/** 根を決める順（最初に当たった根）。材料の届き（取り切れない・載らない）は作った値・読み違いより先＝届いていない値は書き手が書けない（根を先に見る） */
export const FACT_ROOT_ORDER: readonly FactRootId[] = ["measure", "staff_only", "no_foundation", "not_captured", "not_loaded", "fabricated", "misread", "omitted", "over_state", "unknown"];
export const FACT_ROOT_JA: Readonly<Record<FactRootId, string>> = {
  measure: "物差しの揺れ（書き方の差）", staff_only: "スタッフだけが知る（AIX の番）", no_foundation: "土台が無い（会話にも記録にも無い）",
  not_captured: "取り切れていない（窓より前の会話にだけある）", not_loaded: "材料に載らない（DB の記録にだけある）",
  fabricated: "作った値（下書きの値がどこにも無い）", misread: "読み違い・選び違い（正しい値は届いていた）", omitted: "書き落とし（正しい値は届いていた）",
  over_state: "言い足し（下書きの値は会話・記録にある）", unknown: "分からない",
};
/** 土台の穴の根（台帳に入れ切る型・app/lib/foundation-gap.ts） */
export const FACT_FOUNDATION_ROOTS: ReadonlySet<FactRootId> = new Set(["no_foundation", "not_captured", "not_loaded"]);
/** #2217 の層の名前（竹内さん・統括役の字: ブレイン／書き手／材料／連携／土台／物差し）と、外れの層（miss-layer）の印の形 */
export type FactRootLayer = "ブレイン" | "書き手" | "材料" | "連携" | "土台" | "物差し" | "判断" | "分からない";
const ROOT_FLAG: Readonly<Record<FactRootId, { layerJa: FactRootLayer; layer: MissLayerId; part: string; stage: LinkStage | null }>> = {
  measure: { layerJa: "物差し", layer: "set_aside", part: "正解", stage: null },
  staff_only: { layerJa: "判断", layer: "thinking", part: "判断", stage: "used" },
  no_foundation: { layerJa: "土台", layer: "parts", part: "事実の記録", stage: "has" },
  not_captured: { layerJa: "材料", layer: "parts", part: "会話の窓", stage: "delivered" },
  not_loaded: { layerJa: "連携", layer: "parts", part: "DB の記録", stage: "delivered" },
  fabricated: { layerJa: "書き手", layer: "exit_writer", part: "書き手", stage: "reflected" },
  misread: { layerJa: "書き手", layer: "exit_writer", part: "書き手", stage: "used" },
  omitted: { layerJa: "書き手", layer: "exit_writer", part: "書き手", stage: "used" },
  over_state: { layerJa: "書き手", layer: "exit_writer", part: "書き手", stage: "reflected" },
  unknown: { layerJa: "分からない", layer: "unknown", part: "正解", stage: null },
};

/** 1番の入力（文は呼ぶ側の手元だけ・ここから外へ出さない） */
export type FactRootInput = {
  draft: string;
  staff: string;
  /** 判定の事実の違い（verdict_detail.facts・種類の名前だけ） */
  facts: { conflict?: readonly string[]; draftOnly?: readonly string[]; staffOnly?: readonly string[] } | null | undefined;
  /** 判定の窓の会話（見張りは番の4日前〜番の最後のお客様の発言・judgeTurn の staffFactGround と同じ） */
  convWindow: string;
  /** 番の最後のお客様の発言までの会話の全部（4日より前も）。読んでいない時は null */
  convAll: string | null;
  /** その会話の DB の記録の値（送った物件・内覧の日時と物件・お客様の名前・送った物件の家賃）。読んでいない時は null */
  records: Partial<Record<FactKind, readonly string[]>> | null;
  /** 書き手に渡した材料の文（ai_reply_examples の reply_context_snapshot の materials・sceneMaterials・lastStaffMsgHead）。無い時は null */
  writerMats: string | null;
  /** ブレインの方向（読み違いの値がブレインから来たかを見る）。無い時は null */
  brainDir?: string | null;
  /** スタッフだけが知る事の手打ちの印（line-watch-judge の staffFactsOf が1つ以上） */
  staffOnlyFacts?: boolean;
  /** スタッフが同じまとまりで押した AIX の種類 */
  pressedAix?: readonly string[];
  /** その番にスタッフが送った記録（送った物件の sent_at がスタッフの送信〜30分）＝探した結果・人だけが知る。読んでいない時は無し */
  recordsThisTurn?: Partial<Record<FactKind, readonly string[]>> | null;
};
export type FactReach = "writer_mats" | "window" | "before_window" | "records" | "nowhere";
export type FactRootItem = {
  kind: FactKind; side: FactSide; root: FactRootId; layerJa: FactRootLayer;
  /** 正しい値（スタッフの値）の届き・違う値（下書きの値）の出所（値は持たない） */
  staffReach: FactReach | null; draftSource: "found" | "nowhere" | null;
  /** 見ていない所（writer_mats・conv_all・records） */
  unseen: string[];
  /** 根の訳（値を入れない短い札） */
  why: string;
};

const nfkc = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");
const flat = (s: string | null | undefined) => nfkc(s).replace(/[\s,，]/g, "");
const uniq = <T,>(xs: readonly T[]): T[] => [...new Set(xs)];

/** 事実の字を比べる形に（金額＝円の数・日付＝d:月/日・時刻＝t:時:分・今日明日＝r:・曜日＝w:・物件と名前は空白を落とした字） */
export function canonFactToken(kind: FactKind, tok: string): string {
  const t = flat(tok);
  if (kind === "money") {
    const m = t.match(/^([0-9][0-9.]*)(万円|万|円)$/);
    if (!m) return `m:${t}`;
    const v = parseFloat(m[1]) * (m[2].startsWith("万") ? 10_000 : 1);
    return Number.isFinite(v) ? `m:${Math.round(v)}` : `m:${t}`;
  }
  if (kind === "datetime") {
    // ありえない日付・時刻（判定の字の読みが空白を落として「12/5 10:00」を「12/51」と読む等）は値にしない（x:＝書き方の差の側）
    let m = t.match(/^([0-9]{1,2})[/月]([0-9]{1,2})日?$/);
    if (m) return Number(m[1]) >= 1 && Number(m[1]) <= 12 && Number(m[2]) >= 1 && Number(m[2]) <= 31 ? `d:${Number(m[1])}/${Number(m[2])}` : `x:${t}`;
    m = t.match(/^([0-9]{1,2})[:時]([0-9]{0,2})分?$/);
    if (m) return Number(m[1]) <= 29 && Number(m[2] || "0") <= 59 ? `t:${Number(m[1])}:${String(Number(m[2] || "0")).padStart(2, "0")}` : `x:${t}`;
    if (/^(?:本日|今日)$/.test(t)) return "r:today";
    if (/^(?:明日|あした)$/.test(t)) return "r:tomorrow";
    if (/^明後日$/.test(t)) return "r:day_after";
    if (/^(?:今週|来週|今月|来月|月末|月初)$/.test(t)) return `r:${t}`;
    m = t.match(/^[(（]([月火水木金土日])[)）]$/);
    if (m) return `w:${m[1]}`;
    return `x:${t}`;
  }
  if (kind === "property") { const m = t.match(/^([0-9]{2,4})号室$/); return m ? `room:${Number(m[1])}` : `p:${t}`; }
  return `n:${t.replace(/(?:さん|様)$/, "")}`;
}
/** 値でない字（今日・明日・曜日・週や月の言葉・ありえない日付と時刻）＝書き方の差に入る字 */
const isSoft = (c: string) => c.startsWith("r:") || c.startsWith("w:") || c.startsWith("x:");
export function canonSetOf(kind: FactKind, text: string | null | undefined): Set<string> {
  return new Set([...factTokensOf(String(text ?? ""))[kind]].map((x) => canonFactToken(kind, x)));
}
/** 空白で区切ってから読む形（判定の字の読みは空白を落としてつなぐ＝「12/5 10:00」が「12/51」「0:00」になる。区切って読むと同じなら物差しの揺れ） */
export function canonSetLooseOf(kind: FactKind, text: string | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const chunk of String(text ?? "").split(/\s+/)) for (const c of canonSetOf(kind, chunk)) out.add(c);
  return out;
}

/** 字 c が参照の文にあるか（金額と日時は字の形で・物件と名前は空白を落とした字の含み） */
function inText(kind: FactKind, c: string, text: string | null | undefined, canon?: Set<string>): boolean {
  if (text == null) return false;
  if (kind === "money" || kind === "datetime") return (canon ?? canonSetOf(kind, text)).has(c);
  const body = c.replace(/^(?:p|n|room):/, "");
  if (!body) return false;
  const f = flat(text);
  if (c.startsWith("room:")) return f.includes(`${body}号室`);
  return f.includes(body);
}
/** 字 c が記録の値にあるか（物件と名前は含みの両向き・4字以上） */
function inRecords(kind: FactKind, c: string, recs: readonly string[] | undefined): boolean {
  if (!recs?.length) return false;
  if (kind === "money" || kind === "datetime") return recs.some((r) => canonSetOf(kind, r).has(c) || canonFactToken(kind, r) === c);
  const body = c.replace(/^(?:p|n|room):/, "");
  if (c.startsWith("room:")) return recs.some((r) => flat(r).replace(/号室$/, "") === body || flat(r).includes(`${body}号室`));
  return recs.some((r) => { const f = flat(r); return !!f && (f.includes(body) || (f.length >= 4 && body.includes(f))); });
}

type Where = { mats: boolean; window: boolean; before: boolean; records: boolean };
function whereOf(kind: FactKind, c: string, x: FactRootInput, cache: Map<string, Set<string>>): Where {
  const cs = (key: string, text: string | null) => { if (text == null) return undefined; let s = cache.get(key); if (!s) { s = canonSetOf(kind, text); cache.set(key, s); } return s; };
  const mats = inText(kind, c, x.writerMats, cs(`m:${kind}`, x.writerMats));
  const window = inText(kind, c, x.convWindow, cs(`w:${kind}`, x.convWindow));
  const all = x.convAll != null && inText(kind, c, x.convAll, cs(`a:${kind}`, x.convAll));
  return { mats, window, before: all && !window, records: inRecords(kind, c, x.records?.[kind]) };
}
/** 正しい値の届き（値が2つ以上ある時は一番届いていない値で決める＝1つでも届いていなければ、そこが切れ目） */
function reachOf(ws: readonly Where[]): FactReach {
  const rank = (w: Where): number => (w.mats ? 0 : w.window ? 1 : w.before ? 2 : w.records ? 3 : 4);
  const worst = Math.max(...ws.map(rank));
  return (["writer_mats", "window", "before_window", "records", "nowhere"] as const)[worst];
}
/** 名前と物件の書き方の差（片方の字がもう片方に含まれる＝呼び方・略し方） */
function sameByContain(a: readonly string[], b: readonly string[]): boolean {
  const body = (c: string) => c.replace(/^(?:p|n|room):/, "");
  return a.length > 0 && a.every((x) => b.some((y) => body(y).includes(body(x)) || body(x).includes(body(y))));
}
/** スタッフだけが知る事を送る AIX（確認の結果・見積・交渉の結果）。物件の種類の時だけ、物件を送る AIX（探した結果）も入れる */
const STAFF_ONLY_AIX = new Set(["property_check_result", "estimate_sheet", "cost_breakdown", "negotiation_result"]);
const PROPERTY_SEND_AIX = new Set(["property_send", "property_recommendation", "property_pickup", "zenryoku_support"]);

/** 1番の事実の違いの根（純関数）。facts の種類×側ごとに1つ。値と本文は返さない */
export function factRootsOf(x: FactRootInput): FactRootItem[] {
  const out: FactRootItem[] = [];
  const cache = new Map<string, Set<string>>();
  const unseen = [...(x.writerMats == null ? ["writer_mats"] : []), ...(x.convAll == null ? ["conv_all"] : []), ...(x.records == null ? ["records"] : [])];
  const staffOnlyMark = !!x.staffOnlyFacts || (x.pressedAix ?? []).some((a) => STAFF_ONLY_AIX.has(a));
  for (const side of FACT_SIDES) {
    for (const k of uniq((x.facts?.[side] ?? []).map(String))) {
      if (!(FACT_KINDS_ALL as readonly string[]).includes(k)) continue;
      const kind = k as FactKind;
      const D = canonSetOf(kind, x.draft), S = canonSetOf(kind, x.staff);
      const dOnly = [...D].filter((c) => !S.has(c)), sOnly = [...S].filter((c) => !D.has(c));
      const dHard = dOnly.filter((c) => !isSoft(c)), sHard = sOnly.filter((c) => !isSoft(c));
      const item = (root: FactRootId, why: string, staffReach: FactReach | null = null, draftSource: FactRootItem["draftSource"] = null): FactRootItem =>
        ({ kind, side, root, layerJa: ROOT_FLAG[root].layerJa, staffReach, draftSource, unseen, why });
      // 読み直しで字が取れない（判定の時の文と手元の文が違う等）
      const need = side === "conflict" ? D.size > 0 && S.size > 0 : side === "draftOnly" ? D.size > 0 : S.size > 0;
      if (!need) { out.push(item("unknown", "tokens_not_found")); continue; }
      // ① 物差しの揺れ: 値の字の差が無い（今日・明日・曜日だけ）／名前と物件の呼び方・略し方
      if (!dHard.length && !sHard.length) { out.push(item("measure", "soft_words_only")); continue; }
      // 呼びかけの名前の片側（どちらかだけが「〇〇さん」で始めた）は判定が外れに数えない書き方の差（line-watch-judge: 名前は fact_diff・fact_one_side に入れない）
      if (kind === "name" && side !== "conflict") { out.push(item("measure", "name_call_one_side")); continue; }
      if (kind === "money" || kind === "datetime") {
        const hard = (s: Set<string>) => [...s].filter((c) => !isSoft(c)).sort().join("|");
        const dl = hard(canonSetLooseOf(kind, x.draft)), sl = hard(canonSetLooseOf(kind, x.staff));
        if (dl && dl === sl) { out.push(item("measure", "joined_by_space")); continue; }
      }
      if ((kind === "name" || kind === "property") && side === "conflict" && sameByContain(dHard, [...S]) && sameByContain(sHard, [...D])) { out.push(item("measure", "contained_name")); continue; }
      const sW = sHard.map((c) => whereOf(kind, c, x, cache));
      const dW = dHard.map((c) => whereOf(kind, c, x, cache));
      const staffReach = sHard.length ? reachOf(sW) : null;
      const draftSource: FactRootItem["draftSource"] = dHard.length ? (dW.every((w) => w.mats || w.window || w.before || w.records) ? "found" : "nowhere") : null;
      // 下書きだけが値を言った（食い違いでスタッフ側の値の差が無い時も同じ）
      if (!sHard.length) {
        out.push(draftSource === "nowhere" ? item("fabricated", "draft_value_nowhere", null, draftSource) : item("over_state", "draft_value_found", null, draftSource));
        continue;
      }
      // ② スタッフだけが知る: 正しい値がどこにも無く、スタッフだけが知る事の印がある／その番にスタッフが送った記録にだけある（探した結果）
      const thisTurn = sHard.every((c, i) => !(sW[i].mats || sW[i].window || sW[i].before) && inRecords(kind, c, x.recordsThisTurn?.[kind]));
      if (thisTurn) { out.push(item("staff_only", "sent_this_turn", staffReach, draftSource)); continue; }
      const propSend = kind === "property" && (x.pressedAix ?? []).some((a) => PROPERTY_SEND_AIX.has(a));
      if (staffReach === "nowhere" && (staffOnlyMark || propSend)) { out.push(item("staff_only", propSend && !staffOnlyMark ? "property_aix_pressed" : "staff_fact_or_aix", staffReach, draftSource)); continue; }
      // ③ 土台が無い: 正しい値が会話にも記録にも無い
      if (staffReach === "nowhere") { out.push(item("no_foundation", draftSource === "nowhere" ? "nowhere_and_draft_made" : "nowhere", staffReach, draftSource)); continue; }
      // ④ 取り切れていない: 窓より前の会話にだけある／⑤ 材料に載らない: DB の記録にだけある
      if (staffReach === "before_window") { out.push(item("not_captured", "before_window", staffReach, draftSource)); continue; }
      if (staffReach === "records") { out.push(item("not_loaded", "records_only", staffReach, draftSource)); continue; }
      // ここからは正しい値が届いていた（書き手の材料か窓の会話）
      const reached = staffReach === "writer_mats" ? "in_writer_mats" : x.writerMats == null ? "in_window_mats_unseen" : "in_window_not_mats";
      if (!dHard.length) { out.push(item("omitted", reached, staffReach, draftSource)); continue; }
      if (draftSource === "nowhere") { out.push(item("fabricated", reached, staffReach, draftSource)); continue; }
      const fromBrain = !!x.brainDir && dHard.some((c) => inText(kind, c, x.brainDir));
      out.push(item("misread", `${reached}${fromBrain ? ":brain_dir" : ""}`, staffReach, draftSource));
    }
  }
  return out;
}

/** 読み違いの値がブレインの方向にあった（書き手でなくブレインの層） */
export const isBrainMisread = (it: Pick<FactRootItem, "root" | "why">): boolean => it.root === "misread" && it.why.endsWith(":brain_dir");
/** 根の層（読み違いでブレインの方向に違う値があればブレイン） */
export function factRootLayerJaOf(it: Pick<FactRootItem, "root" | "why">): FactRootLayer {
  return isBrainMisread(it) ? "ブレイン" : ROOT_FLAG[it.root].layerJa;
}
/** #2217 の外れの層の印（sub＝fact:<根>:<種類>:<側>） */
export function factRootFlagOf(it: FactRootItem): LayerFlag {
  const f = ROOT_FLAG[it.root];
  const brain = isBrainMisread(it);
  return { layer: brain ? "thinking" : f.layer, sub: `fact:${it.root}:${it.kind}:${it.side}`, part: brain ? "判断" : f.part, stage: f.stage };
}
/** 土台の穴の型の鍵（台帳の行に結ぶ鍵・app/lib/foundation-gap.ts が読む）。土台の穴でない根は null */
export function factFoundationKeyOf(it: Pick<FactRootItem, "root" | "kind">): string | null {
  return FACT_FOUNDATION_ROOTS.has(it.root) ? `fact_root/${it.root}/${it.kind}` : null;
}

// ── 数える ──
export type FactRootTally = {
  turns: number; items: number; covered: number; coverage: number | null;
  byRoot: Record<FactRootId, number>;
  byLayer: Partial<Record<FactRootLayer, number>>;
  /** 根×種類×側（多い順） */
  cells: Array<{ root: FactRootId; kind: FactKind; side: FactSide; n: number }>;
  /** 見ていない所（項目の数） */
  unseen: Record<string, number>;
  top: { root: FactRootId; n: number } | null;
  /**
   * 言い足し（下書きだけが値を足した・スタッフの側に値の差が無い）の独立の札（統括役 01/01 問1＝ア: 根は書き手のまま・朝の表で分けて見せる）。
   *   conflict＝判定は食い違い（スタッフの値は下書きの値に含まれる）・oneSide＝下書きだけが事実を言った／Found＝足した値が会話か記録にある（言い足し）・Nowhere＝どこにも無い（作った値）
   */
  addOn: { conflictFound: number; conflictNowhere: number; oneSideFound: number; oneSideNowhere: number };
};
const pct1 = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);
export function factRootTally(turns: ReadonlyArray<readonly FactRootItem[]>): FactRootTally {
  const byRoot = Object.fromEntries(FACT_ROOT_ORDER.map((r) => [r, 0])) as Record<FactRootId, number>;
  const byLayer: Partial<Record<FactRootLayer, number>> = {};
  const cells = new Map<string, { root: FactRootId; kind: FactKind; side: FactSide; n: number }>();
  const unseen: Record<string, number> = {};
  const addOn = { conflictFound: 0, conflictNowhere: 0, oneSideFound: 0, oneSideNowhere: 0 };
  let items = 0;
  for (const t of turns) for (const it of t) {
    items++;
    if (it.why === "draft_value_found" || it.why === "draft_value_nowhere") {
      const found = it.why === "draft_value_found";
      if (it.side === "conflict") addOn[found ? "conflictFound" : "conflictNowhere"]++; else addOn[found ? "oneSideFound" : "oneSideNowhere"]++;
    }
    byRoot[it.root]++;
    const lj = factRootLayerJaOf(it);
    byLayer[lj] = (byLayer[lj] ?? 0) + 1;
    const key = `${it.root}|${it.kind}|${it.side}`;
    const c = cells.get(key) ?? { root: it.root, kind: it.kind, side: it.side, n: 0 };
    c.n++; cells.set(key, c);
    for (const u of it.unseen) unseen[u] = (unseen[u] ?? 0) + 1;
  }
  const covered = items - byRoot.unknown;
  // 一番多い根（物差しの揺れと分からないは直す所でないので外す）
  const top = FACT_ROOT_ORDER.filter((r) => r !== "measure" && r !== "unknown" && byRoot[r] > 0).sort((a, b) => byRoot[b] - byRoot[a] || FACT_ROOT_ORDER.indexOf(a) - FACT_ROOT_ORDER.indexOf(b))[0];
  return {
    turns: turns.filter((t) => t.length > 0).length, items, covered, coverage: pct1(covered, items), byRoot, byLayer,
    cells: [...cells.values()].sort((a, b) => b.n - a.n || FACT_ROOT_ORDER.indexOf(a.root) - FACT_ROOT_ORDER.indexOf(b.root) || a.kind.localeCompare(b.kind) || a.side.localeCompare(b.side)),
    unseen, top: top ? { root: top, n: byRoot[top] } : null, addOn,
  };
}

const shortJa = (r: FactRootId) => FACT_ROOT_JA[r].replace(/（.*$/, "");
/** 朝の1枚の行（値なし） */
export function factRootLinesOf(t: FactRootTally, o: { label: string }): string[] {
  const lines = [`- ${o.label}: 事実の違い ${t.items}（${t.turns}番）のうち根が付いた ${t.covered}（${t.coverage == null ? "—" : `${t.coverage}%`}・${FACT_ROOT_JA.unknown} ${t.byRoot.unknown}）`];
  const roots = FACT_ROOT_ORDER.filter((r) => t.byRoot[r] > 0).map((r) => `${shortJa(r)} ${t.byRoot[r]}`);
  if (roots.length) lines.push(`    根: ${roots.join("・")}`);
  const layers = Object.entries(t.byLayer).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).map(([l, n]) => `${l} ${n}`);
  if (layers.length) lines.push(`    層: ${layers.join("・")}`);
  if (t.cells.length) lines.push(`    根×種類×側: ${t.cells.slice(0, 10).map((c) => `${shortJa(c.root)}×${FACT_KIND_JA[c.kind]}×${FACT_SIDE_JA[c.side]} ${c.n}`).join("／")}`);
  const ad = t.addOn;
  if (ad.conflictFound + ad.conflictNowhere + ad.oneSideFound + ad.oneSideNowhere > 0) {
    lines.push(`    言い足し（下書きだけが値を足した）: 食い違いの形 ${ad.conflictFound + ad.conflictNowhere}（足した値が会話・記録にある ${ad.conflictFound}／どこにも無い ${ad.conflictNowhere}）・下書きだけ ${ad.oneSideFound + ad.oneSideNowhere}（ある ${ad.oneSideFound}／無い ${ad.oneSideNowhere}）`);
  }
  const un = Object.entries(t.unseen);
  if (un.length) lines.push(`    見ていない所: ${un.map(([k, n]) => `${k} ${n}`).join("・")}`);
  if (t.top) lines.push(`    一番多い根: ${FACT_ROOT_JA[t.top.root]}（${t.top.n}）`);
  return lines;
}

// ── 一番多い根の台帳の行（【線】fact_root:top_owned_days ≧ 7）──
/** 事実の根の台帳の行の題の頭（work-items.ts --add で足す行はこの頭で始める）・forecast_leaf の鍵は fact_root/<根>[/<種類>] */
export const FACT_ROOT_TITLE_HEAD = "事実の根:";
/**
 * 一番多い根に台帳の行と持ち主があるか（純関数・miss-layer.missLayerOwnedBy と同じ形）: 閉じていない行で、forecast_leaf が fact_root/<根>（種類付きも可）、
 *   または題が「事実の根:」で始まり根の名前（括弧の前）を含む行。持ち主の無い行は数えない
 */
export function factRootOwnedBy(top: { root: FactRootId } | null, items: readonly LedgerItem[]): LedgerItem | null {
  if (!top) return null;
  const key = `fact_root/${top.root}`;
  const live = items.filter((it) => it.stage !== "done" && it.stage !== "dropped" && !!String(it.owner ?? "").trim());
  return live.find((it) => it.forecast_leaf === key || String(it.forecast_leaf ?? "").startsWith(`${key}/`))
    ?? live.find((it) => String(it.title ?? "").startsWith(FACT_ROOT_TITLE_HEAD) && String(it.title ?? "").includes(shortJa(top.root)))
    ?? null;
}

/** quality_daily の行（値と本文は入れない・数と鍵だけ） */
export type FactRootQdRow = { day: string; metric: string; scope: string; value: number | null; n: number; source: string; detail: Record<string, unknown> };
/** 一番多い根に台帳の行があったか（1/0）と続いた朝の数（miss-layer.ownedDaysOf で数える） */
export function factRootOwnedQdRows(o: { day: string; scope: string; owned: boolean; days: number; source: string; detail?: Record<string, unknown> }): FactRootQdRow[] {
  return [
    { day: o.day, metric: "fact_root:top_owned", scope: o.scope, value: o.owned ? 1 : 0, n: 1, source: o.source, detail: o.detail ?? {} },
    { day: o.day, metric: "fact_root:top_owned_days", scope: o.scope, value: o.days, n: 1, source: o.source, detail: {} },
  ];
}
export function factRootQdRows(t: FactRootTally, o: { day: string; scope: string; source: string; owned?: { id: number; owner: string | null } | null; extra?: Record<string, unknown> }): FactRootQdRow[] {
  const base = { day: o.day, scope: o.scope, source: o.source };
  return [
    { ...base, metric: "fact_root:coverage", value: t.coverage, n: t.items, detail: { turns: t.turns, covered: t.covered, byRoot: t.byRoot, byLayer: t.byLayer, unseen: t.unseen, addOn: t.addOn, ...(o.extra ?? {}) } },
    { ...base, metric: "fact_root:top", value: t.top?.n ?? 0, n: t.items, detail: t.top ? { root: t.top.root, ja: FACT_ROOT_JA[t.top.root], item: o.owned ?? null } : { root: null } },
    ...FACT_ROOT_ORDER.map((r): FactRootQdRow => ({ ...base, metric: `fact_root:${r}`, value: t.byRoot[r], n: t.items, detail: { ja: FACT_ROOT_JA[r], cells: t.cells.filter((c) => c.root === r).map((c) => ({ kind: c.kind, side: c.side, n: c.n })) } })),
  ];
}
