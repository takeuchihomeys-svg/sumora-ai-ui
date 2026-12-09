// app/lib/ack-head-addon-ask.ts（純関数＋スイッチ・DB/ネット/LLM に触れない）
// 2026-12-09 作業員F（統括役の頼み・q567・物件検索とブレインのつなぎ）
//
// ■ 何が起きていたか（q567・YUMA の会話）
//   こちら「粉浜駅周辺全域から…お部屋探させていただきます😊！！」（探す約束）→ お客様「お願いします🙇‍♀️\n子供が3人いるので少し広めがいいです！」。
//   スタッフの実送信は「かしこまりました！！\nご入居人数はお子様含め何名様でしょうか！！」（言い足しを受けて人数を聞く返信）。
//   ブレインの turn_contract.asks は1つだけで、その quote は前の番の「粉浜駅付近とかはないですか!?」（route promise・property_send）。
//   今の番の言い足し（広め）は asks に無く、依頼の台帳（ask_ledger）にも載らなかった（試験 c-cond-kinds-more-1209d の q567）。
//
// ■ コードで見た「落ちる訳」
//   ① 依頼の台帳（ask-ledger.ts の askLedgerFromMeta → buildAskLedger）は、ブレインの turn_contract.asks を写すだけ。
//      今の番の文を自分で読む口は無い（決まった形で拾う所が無い）。
//   ② 台帳の確かめ（checkAskLedger）の「取りこぼし dropped」は、asks のうち組み立て（通の割り振り）に載らなかった物だけを数える。
//      今の番の行が asks に1つも無い事は数えない＝ブレインが落とすと、どこも気づかない。
//   ③ 了承の頭（「お願いします🙇‍♀️」）の後に条件の言い足しが続く番は、ブレインが言い足しを「開いている探す約束の中身」に畳み、
//      前の番の問いの quote で1つの ask にしがち（今の番の言葉が quote に残らない）。
//      isAckOnlyTurn（ack-topic-scope.ts）は文全体で見るので、この番は了承だけと読まない＝了承の頭の後ろを別に見る所も無い。
//
// ■ 直し（ACK_HEAD_ADDON_ASK・段階で読む・既定 off）
//   今の番が「了承だけの行（頭）」＋「条件の言い足しの行」で、言い足しの行の言葉が asks のどの quote にも無い時だけ、
//   その行を ask（kind request・route reply・about search_condition）として turn_contract.asks に足す。
//   道（返信か AIX か約束か）と組み立ては変えない＝台帳とその後の要件の照らしに今の番の言い足しが載るだけ。
//   足した番は印 ack_head_addon_ask（行の数）。off の時は何もしない（ログも出さない）。
import { isAckOnlyTurn } from "./ack-topic-scope";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const ackHeadAddOnAskOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("ACK_HEAD_ADDON_ASK", env, STAGE_OFF);

/** 条件の言葉（数の無い言い方も入れる＝広め・築浅・駅近 等） */
const COND_WORD_RE = /広め|広い|広く|狭く|築浅|新し(?:め|い|く)|駅近|駅(?:から|に)近|近め|近い|安め|安い|安く|日当たり|静か|[0-9０-９一二三]階以上|オートロック|バス・?トイレ別|独立洗面|ペット|駐車場|駐輪場|収納|間取り|部屋数|[0-9０-９]\s*(?:LDK|DK|K)|子供|子ども|お子|人(?:で|暮らし)|家族/;
/** 希望の言い方（「〜がいい」「〜希望」「〜欲しい」） */
const WISH_END_RE = /(?:が|の方が|だと)(?:いい|良い|嬉しい|うれしい|助かり)|希望|欲しい|ほしい|(?:で|を)お願い|探して/;

export type AckHeadAddOn = { head: string[]; addOn: string[] };

/** 今の番を行（改行・。！!）で分ける（空を除く） */
function segmentsOf(text: string): string[] {
  return text.split(/\n|(?<=[。！!])/).map((s) => s.trim()).filter(Boolean);
}

/**
 * 了承の頭＋条件の言い足しの番か（純関数）。頭は先頭から続く了承だけの行、言い足しは残りの行のうち条件の言葉と希望の言い方の両方がある行。
 * 頭が無い・言い足しが無い・残りに問い（？）がある番は null（問いの番はブレインが ask にしている）
 */
export function ackHeadAddOnOf(text: string | null | undefined): AckHeadAddOn | null {
  // 条件の用紙（①【ご入居の時期】…）は言い足しではない（90日の数えで当たった2番・用紙は条件の読みが別に読む）
  if (/①|【ご入居|お部屋探しご条件/.test(String(text ?? ""))) return null;
  const segs = segmentsOf(String(text ?? ""));
  const head: string[] = [];
  let i = 0;
  while (i < segs.length && isAckOnlyTurn(segs[i])) head.push(segs[i++]);
  if (!head.length || i >= segs.length) return null;
  const rest = segs.slice(i);
  if (rest.some((s) => /[?？]/.test(s))) return null;
  const addOn = rest.filter((s) => COND_WORD_RE.test(s) && WISH_END_RE.test(s));
  return addOn.length ? { head, addOn } : null;
}

const norm = (s: string) => s.normalize("NFKC").replace(/[\s　！!。、,.‍️♀♂\p{Extended_Pictographic}]/gu, "");
/** 言い足しの行が ask の quote に載っているか（どちらかがどちらかを含む・または6字以上の重なり） */
function covered(line: string, quotes: ReadonlyArray<string>): boolean {
  const a = norm(line);
  return quotes.some((q) => {
    const b = norm(q);
    if (!a || !b) return false;
    if (a.includes(b) || b.includes(a)) return true;
    for (let k = 0; k + 6 <= a.length; k++) if (b.includes(a.slice(k, k + 6))) return true;
    return false;
  });
}

/** asks に載っていない言い足しの行（純関数） */
export function missingAddOnLines(text: string | null | undefined, asks: ReadonlyArray<{ quote?: unknown }> | null | undefined): string[] {
  const d = ackHeadAddOnOf(text);
  if (!d) return [];
  const quotes = (asks ?? []).map((a) => (typeof a?.quote === "string" ? a.quote : "")).filter(Boolean);
  return d.addOn.filter((l) => !covered(l, quotes));
}

export const ADDON_ASK_ANSWER = "言い足しのご希望を受ける（数の無い言い方は検索の値に決めつけず、要れば人数・広さの目安を聞く）";

/**
 * brain-core から1行で呼ぶ: on の時、ブレインの turn_contract.asks に載っていない言い足しの行を ask として足す（元の asks は変えない・後ろに足す）。
 * 印 ack_head_addon_ask（足した行の数）。off の時は何もしない。
 */
export function applyAckHeadAddOnAsks(parsed: Record<string, unknown>, turnText: string | null | undefined, marks?: Record<string, number>, conversationId?: string, env?: Env): void {
  if (!ackHeadAddOnAskOn(env)) return;
  const tc = parsed.turn_contract as { asks?: unknown } | null | undefined;
  if (!tc || typeof tc !== "object") return;
  const asks = Array.isArray(tc.asks) ? (tc.asks as Array<Record<string, unknown>>) : [];
  // asks が空の番には足さない: 足した reply の ask だけになると aix-follows-contract の①（依頼が全部 返信→物件の AIX を返信に）が当たり、道が変わる
  if (!asks.length) return;
  const miss = missingAddOnLines(turnText, asks);
  if (!miss.length) return;
  tc.asks = [...asks, ...miss.map((l) => ({
    quote: Array.from(l).slice(0, 40).join(""), kind: "request", route: "reply", answer: ADDON_ASK_ANSWER, basis: "conversation",
    aix: null, about: "search_condition", property: null, when: "now", whose: "customer", polarity: "add", source: "ack_head_addon",
  }))];
  if (marks) marks.ack_head_addon_ask = miss.length;
  console.log(JSON.stringify({ tag: "brain:ack-head-addon-ask", conversationId, added: miss.length }));
}
