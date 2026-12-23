// app/lib/hold-brain-move-first.ts — 検討中の往復の型が、ブレインの方向にある約束の一手（見積・新着）を上書きする番だけ、ブレインの方向を主にする（純関数・DB/LLM なし）
//
// 2026-12-23 W2（統括役の頼み・外れの型G「言うべき一手が抜ける」13番・KB 246945a7・台帳 #1460）
//   本番 DB で13番を id ごとに読んだ（下書きの時の場面の記録＝ai_reply_examples.reply_context_snapshot の effectiveReplyDirection・turnPair）:
//     根本③（古い決まり・型がブレインの判断を上書き）: 検討中の型（after_wait）は generate-reply の effectiveReplyDirection で型の方向が先に返り、
//       ブレインの方向は buildPairDirection の末尾「brain方向性（参考）」に付くだけ＝書き手は型の字数・禁止に沿って一手を落とす。
//       20732（12/07・PS_THINKING）: ブレイン「絞った2件の最大限割引した初期費用の御見積書をお送りし、お気に召されたお部屋をご内覧にご案内する」
//         → 下書きは内覧の扉の1文だけ（スタッフは2件の見積の約束）。
//       25700（12/19・APPLY_THINKING）: ブレイン「お礼を1行で受け止め、新着ピックアップ継続の姿勢と引き続きのサポートで穏やかに締める」
//         → 下書き「かしこまりました！！ こちらこそよろしくお願い致します😌！！」（竹内さんの実送信は「全力でサポート…物件新しく出次第お送り」＝ブレインと同じ）。
//     PAIR_BRAIN_FIRST（CR_ANY）と PAIR_BRAIN_FIRST_WIDE（override_wait の6型）は、検討中の4型を入れていない。
//     同じ根の 25133・25635（保留の番の新着の一言）は W1 の HOLD_NEW_ARRIVAL_PIERCE（hold-new-arrival.ts）が持つ。
//       その2番はブレインの方向に一手が無い（25635「気になる点が出たらいつでも連絡頂ける姿勢で締める」）＝ここでは変わらない。
//   直し（入口だけ）: 検討中の4型で、書き手に渡すブレインの方向（generate-reply の brainDirForGen の後）に、打ち消しの無い約束の一手
//     （ピックアップ・新着／見積・no-unasked-promise の約束の種類と同じ）がある番だけ、PAIR_BRAIN_FIRST と同じ「ブレインの方向が主・型は参考」にする
//     （buildPairDirection・buildTurnPairNote の brainFirst）。一手が無い・古い判断・方向が無い番は今まで通り。
//   竹内さんの決め 470df100（12/23・保留の番の新着の一言は送った部屋が刺さっていない時だけ）: W1 の読み（readHoldPierce）が「刺さっている」の番で、
//     一手が新着・ピックアップだけなら入れない（型の方が決めに沿う・W1 の注記「書かない」と食い違う指示を出さない）。
//   出口は直さない（本文を書き換えない）。最終の点検の書き直しで一手が消える所は FC_REVISION_KEEP_BRAIN_KEY（別のスイッチ）が持つ。
// スイッチ HOLD_BRAIN_MOVE_FIRST（段で読む・既定 off）。off は applies=false＝今と1文字も変わらない。
// 印: 書き手 writer mark hold_brain_move_first（型の方向が実際に使われた番だけ）・ログ [hold-brain-move-first]
// テスト: npx tsx app/lib/__tests__/hold-brain-move-first.test.ts
import { stagedOnGlobal } from "./staged-global";
import { promiseKindsOfTopic, type PromiseKind } from "./no-unasked-promise";
import { readHoldPierce } from "./hold-new-arrival";

type Env = Record<string, string | undefined>;
const N = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");

export const holdBrainMoveFirstOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("HOLD_BRAIN_MOVE_FIRST", env);

/** 検討中の往復の型（reply-context の PAIR_MATRIX・customer=thinking・after_wait） */
export const HOLD_BRAIN_MOVE_FIRST_CELLS: ReadonlyArray<string> = ["PS_THINKING", "APPLY_THINKING", "VI_THINKING", "ES_THINKING"];

/** 句に分ける（区切りの字は前の句に付けたまま） */
const clausesOf = (t: string): string[] => t.split(/(?<=[、。，,；;\n])/).map((x) => x.trim()).filter(Boolean);

/** その句の一手はしない（打ち消し・避ける・触れない）。「受け止め」の「止め」は打ち消しに数えない（字を入れていない） */
const NEGATE_RE = /せず|しない|しません|不要|要らない|いらない|避け|控え|触れ(?:ず|ない)|書か(?:ず|ない)|送ら(?:ず|ない)|促さ(?:ず|ない)|ではなく|じゃなく|禁止|NG/;
/** 返信で言う一手ではない（約束の履行＝スタッフが進める物・25133 10:28「約束した見積書とピックアップの履行を進める」） */
const NON_REPLY_RE = /履行/;
/** お客様が選んだら・望んだらの扉（一手の約束ではない・型の扉の1文が持つ）。
 *  試験の問題 q109（PS_THINKING）「気になるお部屋があれば空室確認・割引見積を作成する姿勢で待つ」＝実送信は内覧の扉だけ。
 *  「出次第」（新着が出たら・お客様の選びに依らない）は扉に数えない＝25700「新着が出次第お送りする姿勢」は一手のまま */
const CUSTOMER_DOOR_RE = /(?:気にな|気に入|お気に召|ご希望|ご要望|ご必要|必要|ご興味)[^、。\n]{0,12}(?:あれば|有れば|ございましたら|ありましたら|出てきましたら|出ましたら|でしたら|なら|たら|れば)|もし[^、。\n]{0,12}(?:あれば|たら|なら|れば)/;
/** ピックアップ・新着の句が約束の形か（「新着の物件ピックアップ、申込誘導」のような話題の並びは数えない） */
const PICKUP_COMMIT_RE = /お送り|送る|送らせ|お届け|ご紹介|紹介する|ピックアップ(?:し|する|させ|して)|継続|続け|引き続き|出次第|でき次第|出来次第|約束|宣言|姿勢|探(?:す|し|させ)/;

export type BrainMoves = { moves: PromiseKind[]; clauses: string[] };
/** ブレインの方向の文にある、打ち消しの無い約束の一手（ピックアップ・新着／見積）と、その句 */
export function brainMovesOf(direction: string | null | undefined): BrainMoves {
  const t = N(direction);
  if (!t.trim()) return { moves: [], clauses: [] };
  const moves = new Set<PromiseKind>();
  const clauses: string[] = [];
  for (const c of clausesOf(t)) {
    if (NEGATE_RE.test(c) || NON_REPLY_RE.test(c) || CUSTOMER_DOOR_RE.test(c)) continue;
    const k = promiseKindsOfTopic(c);
    let hit = false;
    if (k.has("estimate")) { moves.add("estimate"); hit = true; }
    if (k.has("pickup") && PICKUP_COMMIT_RE.test(c)) { moves.add("pickup"); hit = true; }
    if (hit) clauses.push(c);
  }
  return { moves: [...moves], clauses };
}

/** ブレインの避ける話題（avoid_topics）がその一手を避けている（同じ判断の中の食い違い＝避ける方を採る・final-check の UNPROMPTED_PROPOSAL の avoidSaid と同じ向き） */
const AVOID_MOVE_RE: Record<PromiseKind, RegExp> = {
  pickup: /ピックアップ|新着|物件提案|別物件|新規.{0,4}物件|物件追加/,
  estimate: /見積|初期費用/,
};
export const brainAvoidsMove = (kind: PromiseKind, avoid: ReadonlyArray<string> | null | undefined): boolean =>
  (avoid ?? []).some((t) => AVOID_MOVE_RE[kind].test(N(t)));

export type HoldMoveFirstReason = "off" | "not_hold_cell" | "stale" | "no_direction" | "no_move" | "brain_avoids_move" | "pierced_pickup_only" | "applies";
export type HoldMoveFirst = { applies: boolean; reason: HoldMoveFirstReason; moves: PromiseKind[]; clauses: string[] };

type Lazy<T> = T | (() => T);
const val = <T>(x: Lazy<T>): T => (typeof x === "function" ? (x as () => T)() : x);

/**
 * この番の往復の型を「ブレインの方向が主・型は参考」にするか。
 *   brainDirection: 書き手に渡すブレインの方向（generate-reply の brainDirForGen の後）。関数なら型・鮮度の門を通った時だけ呼ぶ
 *   brainAvoid: ブレインの避ける話題（新しい判断の時だけ渡す）。一手を避けていれば、その一手は数えない
 *   pierced: 送った部屋が刺さっている保留か（W1 の readHoldPierce・null＝読めない／保留の番ではない）。関数なら要る時だけ呼ぶ
 */
export function holdBrainMoveFirst(o: {
  on: boolean; ruleId: string | null | undefined; brainFresh: boolean;
  brainDirection: Lazy<string | null | undefined>; brainAvoid?: ReadonlyArray<string> | null;
  pierced?: Lazy<boolean | null>;
}): HoldMoveFirst {
  const no = (reason: HoldMoveFirstReason, m?: BrainMoves): HoldMoveFirst => ({ applies: false, reason, moves: m?.moves ?? [], clauses: m?.clauses ?? [] });
  if (!o.on) return no("off");
  if (!o.ruleId || !HOLD_BRAIN_MOVE_FIRST_CELLS.includes(o.ruleId)) return no("not_hold_cell");
  if (!o.brainFresh) return no("stale");
  const dir = val(o.brainDirection);
  if (!N(dir).trim()) return no("no_direction");
  const m0 = brainMovesOf(dir);
  if (!m0.moves.length) return no("no_move", m0);
  const moves = m0.moves.filter((k) => !brainAvoidsMove(k, o.brainAvoid));
  const m: BrainMoves = { moves, clauses: m0.clauses };
  if (!moves.length) return no("brain_avoids_move", m0);
  if (moves.every((k) => k === "pickup") && val(o.pierced ?? null) === true) return no("pierced_pickup_only", m);
  return { applies: true, reason: "applies", moves, clauses: m.clauses };
}

/** 一手とぶつかる型の禁止（例 APPLY_THINKING「別物件の提案・物件の比較の説明」の「別物件の提案」）。
 *  「書け」（ブレインの方向）と「書くな」（型の禁止）を別の所から渡さない（設計知見）ため、ぶつかる所だけ外す */
const MUSTNOT_CONFLICT_RE: Record<PromiseKind, RegExp> = {
  pickup: /物件追加|別物件|新規.{0,6}(?:物件|ピックアップ)|再ピックアップ|物件提案|新着/,
  estimate: /初期費用割引の再掲|見積/,
};
/** 型の禁止の並びから、一手とぶつかる所を外す（「・」でつないだ項目は、ぶつかる所だけ外して残りを残す） */
export function mustNotForBrainMoves(mustNot: ReadonlyArray<string>, moves: ReadonlyArray<PromiseKind>): string[] {
  if (!moves.length) return [...mustNot];
  const hit = (s: string) => moves.some((k) => MUSTNOT_CONFLICT_RE[k].test(N(s)));
  const out: string[] = [];
  for (const item of mustNot) {
    if (!hit(item)) { out.push(item); continue; }
    const rest = item.split("・").filter((p) => p.trim() && !hit(p));
    if (rest.length) out.push(rest.join("・"));
  }
  return out;
}

export type RecentMsgLite = { sender: string; text?: string | null; imageUrl?: string | null; createdAt?: string | null };
/**
 * 送った部屋が刺さっている保留か（W1 の HOLD_NEW_ARRIVAL_PIERCE が off で読みが無い時の同じ読み・generate-reply の holdNa と同じ渡し方）。
 *   recent は古い順（generate-reply の recentMessages）。物件を1件も送っていない番・読めない番は null
 */
export function holdPiercedOf(i: { recent: ReadonlyArray<RecentMsgLite>; postApply: boolean; propertiesSentCount?: number | null }): boolean | null {
  if (i.propertiesSentCount === 0) return null;
  try {
    const nf = [...i.recent].reverse();
    let img = false;
    for (const m of nf) { if (m.sender !== "customer") break; if (m.imageUrl || /^\s*\[画像\]/.test(m.text ?? "")) img = true; }
    const r = readHoldPierce({ messages: nf.map((m) => ({ sender: m.sender, text: m.text ?? null, created_at: m.createdAt ?? "" })), hasImage: img, postApply: i.postApply });
    return r.state ? r.state === "pierced" : null;
  } catch {
    return null;
  }
}
