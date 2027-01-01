// scripts/lib/map-tree-both-hit.ts — 地図の木の返信＋AIX の枝（4段目 both:<種類>）の組み合わせの当たり（台帳 #2025・純関数・LLM 0・DB 0・本文は持たない＝札と数だけ）
//
// 2026-12-28 作業員W2（台帳 #2025・柱4 の子・統括役 12/28 15時台「返信＋AIX の枝（竹内さんの一手 156番・当たり 48.1%・木の一番弱い枝・W1 #2012 の数え）の測りの土台」
//   「③ 純関数＋試験で「返信＋AIX」の当たり（AIX の種類が合う＋返信の一言の役目が合う）を数える形 ④ W1 の map-tree-hit（d40c59d1a）の both:<種類> と同じ鍵にそろえる」。
//   竹内さんの問い（12/28 13時台・KB 7425f2fc）「AIXと返信組み合わせる場面とか　ちゃんとそれぞれ把握できるようになってるんかな」・
//   竹内さん 11/05「AIX と返信の組み合わせ方もちゃんと理解する」（KB 3701b532 の決め: 何通に分けるか・どの順番か・各通が何を答えるか）:
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 繰り返し（竹内さん本人の返信＋AIX の番ごと）と分かれ道（数えない理由がある／数える）。数える番の中は順に行う手が4つ
//      判断（W1 の classifyTurn と同じ）→ この番に AIX を置いたか（W1 が2段の約束の決まり two_stage_fulfilled で合いにした番は、ブレインは返信だけ＝two_stage）
//      → 種類（同じ AIX か）→ 役目（返信の一言を AIX のどこに置いたか）。前の手で外れた番は後の手を数えない＝外れの段は1つ。
//   ② 前提: 入口は W1 の map-tree-hit と同じ（mapTreeHitTurnsOf を1番ずつ呼ぶ＝結び・木の外・数えない理由・判断・種類は1字も変えずにそのまま使う）。
//      竹内さんの組み合わせ＝表 conductor_turn_vectors の actual.shape（作業員7 two-message-plan.shapeOfSends・付き物は外す・木と同じ行＝W1 の結びの一番近い行）。
//      ブレインの組み合わせ＝見張りの行の decision_id → brain_decision_logs.digest.tm（two_message_plan_digest・「three:R>A>T」の形・CONDUCTOR_COMBINE）。
//      12/28 昼に DB で確かめた: tm は 11/18 から全部の判断にある（11/17 までは 0）＝ブレインには「返信＋AIX」を1つの組で出す記録が既にある
//      （見張りの brain_reply_mode は auto_reply か aix の2つだけだが、組は digest に残っている）。14日の aix の判断 207 のうち AIX だけ（single:A・aix_first:A>A）110・返信かテンプレと組む 97。
//      例外（数えない理由・番ごとに1つ）: no_decision＝見張りの行に判断の id が無い／no_plan＝判断の記録（brain_decision_logs.digest）に返信と AIX の組（tm）が無い・11/17 まで（古い判断・「地図の木の計画」ではない）／
//      plan_route_mismatch＝ブレインの道（AIX か返信か）と組の字が合わない（組に A があるのに道が返信 等）／no_shape＝表の行に竹内さんの型が無い／
//      shape_no_aix＝竹内さんの型に A が無い（返信＋AIX の札なのに型が R だけ）。W1 が数えない番（結べない・木の外・試し）はここでも数えない。
//   ③ 入れ物: 4段目の札 both:<種類>（W1 の木の keys[3] の最後の段・map-tree-key.MAP_TREE_BOTH）ごとと、4段目の節の鍵（keys[3]）ごとに数える＝W1 の節の鍵と同じ字で横に並べられる。
//      返信の一言の役目は AIX との位置の3つ（pre＝AIX の前の返信・受け止めと約束／tpl＝AIX の後のテンプレの通・訴求と中身／post＝AIX の後の返信・補いと答え）の組の鍵で表す
//      （竹内さんの型 RAT＝pre+tpl・AT＝tpl・AR＝post・RA＝pre・RAR＝pre+post・ATR＝tpl+post・A＝none）。ブレインの tm も同じ字（R・A・T）なので同じ関数で鍵にする。
//      テンプレの名前（brain-core の after_aix_template）は今は見張りの行にも digest にも残っていない＝どのテンプレかの当たり（段2）はまだ数えられない。
//      残す所の案は digest.aat（台帳 #2025 の報告）。入ったら plans の aat で「ブレインの tpl の席に名前があった数」だけ今から数えておく（今は 0 のはず）。
//      2026-12-28 作業員W2（#2025 ③）: 組の表の選び（send-combo-table・既定 shadow＝記録だけ）の短い字 digest.cmb も読む。組の字（rq＝RA・ar＝AR・a＝A・aa＝AA）を
//      同じ関数で役目の鍵にし、役目を数えた番（判断・AIX・種類が通った番）だけ竹内さんの役目と比べる＝ブレインの tm と組の表のどちらが竹内さんに近いかを同じ番で並べる。
//      約束→後で AIX（p2）・返信だけ（r・rr）の字はこの番の役目を持たない＝比べない。表は tpl（テンプレ）を持たない（竹内さんの AT・RAT は表では当たらない＝表の弱い所として出る）。
//   ④ 竹内さんの言葉の言い直し: 竹内さんが返信と AIX を組んだ番で、ブレインが同じ AIX を選び、返信の一言を竹内さんと同じ所（AIX の前・AIX の後のテンプレ・AIX の後の返信）に
//      置けているかを枝ごとの数にし、外れの多い札（どの AIX と組んだか）から直す。
//   当たりの線は W1 と同じ: AIX の種類が分からない番（aix_verdict が same でも other でもない）は種類の外れにしない（W1 の hit＝judge && kind !== false と同じ）。
//
// 2026-12-29 作業員W2（台帳 #2030・柱4 の子・統括役の順 #2055 → #2025/#2030・竹内さん 12/29 12時台「返信やAIXの組み合わせの判断の部分の組み込み等も強化細かくしていくように」KB d99c5a31）:
//   同じ番で、ブレインの組（digest.tm）と組の表の組（digest.cmb）を竹内さんの役目と並べ、4つ（両方合う／ブレインだけ外れ／表だけ外れ／両方外れ）に分ける。
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 分かれ道（役目を数えた番ごとに、4つのどれか1つか、比べない理由の1つ）。順に行う手ではない＝4つは重ならず、足すと比べた番になる。
//   ② 前提: 入口は役目を数えた番（判断・この番に AIX・種類が通った番＝role が null でない番）だけ。ブレインの側は今の role（br と tk）をそのまま使う。
//      表の側は digest.cmb の頭の役目を竹内さんの役目（tk）と比べる（ブレインの役目とではない）。例外（比べない・番ごとに1つ）:
//      none＝表の字が無い（記録の無い日・古い判断）／route＝頭が AIX の道の行に無い字（p2・r・rr）＝表を引いた時の道（brain-core が send_combo を作る所は
//      最後の道を決める所より前）が最後の道（AIX）と違う＝表の行の選びの外れではない（直す先は配線）／bad＝字が読めない（書く所の形が変わった）。
//      表の AIX の道の行（SEND_COMBO_ROWS の route: "aix"）が持つ頭は rq・aa・ar・a だけ（試験が表の行から確かめる）。
//   ③ 入れ物: 番に tbl（same／diff／none／route／bad）・vs（4つ）・tblRow（表の行の番号「#k」）を足し、札・節ごとの数に vs・vsSkip・tblRows を足す。
//      今までの数（cmb・role ほか）は1つも変えない（cmb は tbl の same／diff から読む＝同じ値・試験が全部の番で突き合わせる）。朝の行は1行足す（x%（n）・字は出さない）。
//      直す先: ブレインだけ外れ＝ブレインの組の判断（#189 の次の手）／表だけ外れ＝組の表の行（行の番号ごとの外れ）／両方外れ＝材料か場面の読み（外れの3つ）。
//   ④ 言い直し: 竹内さんが返信と AIX を組んだ番で、ブレインと組の表のどちらが竹内さんと違う所に返信の一言を置いたかを同じ番で数え、違った側の正本を直す。
//   同じ日 14時台 統括役「報告では、どの行が外れの元かと一緒に、その外れが ⓪（近い番の竹内さんの一手）で拾えそうかも1行あると助かります」
//   （入口の手の配列 ENTRY_ORDER・竹内さんの決め 804474b2「⓪AIX-META の RAG → ①状況 → ②地図 → ③木 → ④その先 → ⑤確かめの順 → 一手 → ⑥書き戻し」）:
//   ① 形: 分かれ道（役目を数えた番ごとに 拾えそう／多いが割合が届かない／違う役目が多い／近い番が少ない の1つ）。
//   ② 前提: ⓪ の近い番は conductor_turn_vectors の竹内さんの番（今の番より前・同じ会話を外す・conductor-near-opinion-server）で、意見の線は5件・割合 0.8
//      （conductor-near-opinion の NEAR_OPINION_MIN_N・NEAR_OPINION_MIN_SHARE を読む＝写さない）。ただし ⓪ の近い番の行（NearTurnRow）は道・AIX の種類・
//      ピッカー・返信の重点だけで組の型（actual.shape）を持たない＝今の本番では ⓪ から組は届かない。ここで数えるのは見込み:
//      埋め込みの近さの代わりに、同じ3段目の節（駅・場面・お客様の型＝W1 の keys[2]）で同じ AIX を送った竹内さんの行（一手が本人＝4段目の鍵がある・型に A がある・試しの会話を除く）。
//   ③ 入れ物: 番に near（役目を数えた番だけ）、数に nearBrain・nearTable（当たり／外れごと）と表の行ごとの「外れで拾えそう」の数。朝の行に1行（数だけ）。
//   ④ 言い直し: 表の行やブレインが外した番で、竹内さんの前の同じ場面の番を並べると竹内さんの役目が多数になるか（＝⓪ が組の型を読めば拾えるか）を数で言う。
import { MAP_TREE_HIT_LINK_MS, MAP_TREE_HIT_MIN_N, MAP_TREE_HIT_ORDER_MAX, mapTreeHitTurnsOf } from "./map-tree-hit";
import { mapTreeApplicable, mapTreeRowKeysOf, type MapTreeRow } from "./map-tree";
import { NEAR_OPINION_MIN_N, NEAR_OPINION_MIN_SHARE } from "../../app/lib/conductor-near-opinion";
import type { WatchTurn } from "./reply-match-daily";
import { MAP_TREE_BOTH, MAP_TREE_JOIN, MAP_TREE_V } from "../../app/lib/map-tree-key";

/** この数え方の版（役目の分け方か並べ方を変えたら上げる）。@2（12/29 #2030）＝同じ番でブレインと組の表を並べる4つと ⓪ の見込みを足した（@1 の数は1つも変わらない） */
export const BOTH_HIT_RULE = "both-hit@2";

/** 返信の一言の役目（AIX との位置）。two-message-plan の席（reply・aix_template）と同じ分け */
export type BothRole = "pre" | "tpl" | "post";
export const BOTH_ROLES: readonly BothRole[] = ["pre", "tpl", "post"];
/** 役目の無い組（AIX だけ・AIX と AIX） */
export const BOTH_ROLE_NONE = "none";
export const BOTH_ROLE_JA: Readonly<Record<BothRole | typeof BOTH_ROLE_NONE, string>> = {
  pre: "AIX の前の返信", tpl: "AIX の後のテンプレ", post: "AIX の後の返信", none: "AIX だけ",
};
/** ブレインの tm の頭（two-message-plan の PlanOrder） */
export const BOTH_PLAN_ORDERS: readonly string[] = ["single", "reply_first", "aix_first", "three"];

/**
 * 型の字 → R・A・T の並び（純関数）。竹内さんの型（"RAT"）・ブレインの tm（"three:R>A>T"）の両方を読む。
 * 頭は PlanOrder の4つだけ・字は R/A/T だけ。読めない字・空は null
 */
export function bothShapeOf(s: unknown): string | null {
  if (typeof s !== "string") return null;
  let t = s.trim();
  const i = t.indexOf(":");
  if (i >= 0) {
    if (!BOTH_PLAN_ORDERS.includes(t.slice(0, i))) return null;
    t = t.slice(i + 1);
  }
  t = t.split(">").join("");
  return /^[RAT]+$/.test(t) ? t : null;
}

/** 並び → 返信の一言の役目の組（BOTH_ROLES の順）。A が無い並び・A の前にテンプレがある並び（作られない形）は null */
export function bothRolesOf(shape: string | null | undefined): BothRole[] | null {
  if (!shape) return null;
  const first = shape.indexOf("A");
  if (first < 0) return null;
  const has = new Set<BothRole>();
  for (let k = 0; k < shape.length; k++) {
    const c = shape[k];
    if (c === "T") { if (k < first) return null; has.add("tpl"); }
    else if (c === "R") has.add(k < first ? "pre" : "post");
  }
  return BOTH_ROLES.filter((r) => has.has(r));
}

/** 役目の組の鍵（"pre+tpl"・役目なし＝"none"・決められない＝null） */
export function bothRoleKeyOf(roles: readonly BothRole[] | null | undefined): string | null {
  if (!roles) return null;
  return roles.length ? roles.join("+") : BOTH_ROLE_NONE;
}

/** 鍵を読める名に（"pre+tpl" → "AIX の前の返信＋AIX の後のテンプレ"） */
export function bothRoleKeyJa(key: string | null | undefined): string {
  if (!key) return "—";
  return key.split("+").map((r) => BOTH_ROLE_JA[r as BothRole] ?? r).join("＋");
}

/** 表の行の鍵（会話の頭8字｜turn_at の ms）。竹内さんの型（actual.shape）を木の行に結ぶ */
export function bothRowKeyOf(conv8: string, atMs: number): string {
  return `${conv8}|${atMs}`;
}

/** 見張りの番（W1 の列＋判断の id） */
export type BothWatch = WatchTurn & { decision_id?: string | null };
/** 判断の組（brain_decision_logs.digest.tm・テンプレの名前 digest.aat・組の表の選び digest.cmb は on の日から） */
export type BothPlan = { tm?: string | null; aat?: string | null; cmb?: string | null };

/** 組の表の組の字（digest.cmb の頭・send-combo-table の SHORT）→ 竹内さんの型と同じ並び。この番の役目を持たない字（p2・r・rr）は入れない */
const BOTH_COMBO_SHAPE: Readonly<Record<string, string>> = { rq: "RA", ar: "AR", a: "A", aa: "AA" };
/** 組の表の選び（digest.cmb「組|型の頭|手がかりの字#行」）→ 役目の組の鍵（竹内さんの型と同じ関数）。読めない・役目を持たない字は null */
export function bothComboRoleKeyOf(cmb: unknown): string | null {
  if (typeof cmb !== "string") return null;
  const head = /^([a-z0-9]{1,3})\|/.exec(cmb.trim())?.[1];
  const shape = head ? BOTH_COMBO_SHAPE[head] : undefined;
  return shape ? bothRoleKeyOf(bothRolesOf(shape)) : null;
}
/** 組の表の字の頭（send-combo-table の SHORT）のうち、AIX の道の行（route: "aix"）に無い字（約束→後で AIX・返信だけ・返信2通）。試験が表の行から確かめる */
export const BOTH_COMBO_OFF_ROUTE: readonly string[] = ["p2", "r", "rr"];
/**
 * 組の表の選び（digest.cmb）を読む（台帳 #2030・純関数）: 役目を持つ字は役目の鍵（bothComboRoleKeyOf と同じ）と表の行の番号（字の「#k」・無ければ null）／
 * AIX の道の行に無い字（BOTH_COMBO_OFF_ROUTE）は "route"／読めない字は "bad"／字が無い（null・空）は null
 */
export function bothComboTableOf(cmb: unknown): { key: string; row: string | null } | "route" | "bad" | null {
  if (cmb === null || cmb === undefined || (typeof cmb === "string" && !cmb.trim())) return null;
  const s = typeof cmb === "string" ? cmb.trim() : "";
  const key = bothComboRoleKeyOf(cmb);
  if (key) return { key, row: /#(\d{1,2})$/.exec(s)?.[1] ?? null };
  const head = /^([a-z0-9]{1,3})\|/.exec(s)?.[1];
  return head && BOTH_COMBO_OFF_ROUTE.includes(head) ? "route" : "bad";
}
/** 同じ番の表の側（役目を数えた番だけ）: same／diff＝表の役目が竹内さんと同じ／違う・none／route／bad＝比べない（bothComboTableOf の3つ） */
export type BothTable = "same" | "diff" | BothTableSkip;
export type BothTableSkip = "none" | "route" | "bad";
export const BOTH_TABLE_SKIPS: readonly BothTableSkip[] = ["none", "route", "bad"];
export const BOTH_TABLE_SKIP_JA: Readonly<Record<BothTableSkip, string>> = { none: "表の字なし", route: "道が違う", bad: "読めない" };
/** 同じ番の4つ（台帳 #2030 ②・表の側が same／diff の番だけ） */
export type BothVs = "both_hit" | "brain_miss" | "table_miss" | "both_miss";
export const BOTH_VS: readonly BothVs[] = ["both_hit", "brain_miss", "table_miss", "both_miss"];
export const BOTH_VS_JA: Readonly<Record<BothVs, string>> = { both_hit: "両方合う", brain_miss: "ブレインだけ外れ", table_miss: "表だけ外れ", both_miss: "両方外れ" };
/** 直す先（台帳 #2030 ③・両方合うは無し） */
export const BOTH_VS_FIX: Readonly<Partial<Record<BothVs, string>>> = { brain_miss: "ブレインの組の判断", table_miss: "組の表の行", both_miss: "材料か場面の読み" };
/** 4つに分ける（純関数）: ブレインの役目が竹内さんと同じか × 表の役目が竹内さんと同じか */
export function bothVsOf(brainHit: boolean, tableHit: boolean): BothVs {
  return brainHit ? (tableHit ? "both_hit" : "table_miss") : (tableHit ? "brain_miss" : "both_miss");
}
/** ⓪ の見込み（#2030）: 拾えそう＝近い番の多い役目が竹内さんと同じで割合が ⓪ の線以上／lean＝多いのは同じ（並びを含む）が割合が届かない（⓪ は黙る）／
 *  wrong＝ほかの役目が多い／few＝近い番が ⓪ の線（件数）より少ない */
export type BothNear = "pick" | "lean" | "wrong" | "few";
export const BOTH_NEARS: readonly BothNear[] = ["pick", "lean", "wrong", "few"];
export const BOTH_NEAR_JA: Readonly<Record<BothNear, string>> = { pick: "拾えそう", lean: "多いが割合が届かない", wrong: "違う役目が多い", few: "近い番が少ない" };
/** ⓪ の見込みの元の1行（会話の頭8字・時刻・竹内さんの役目の鍵）。数えた番の外には出さない */
export type BothNearRow = { conv: string; atMs: number; role: string };
/**
 * ⓪ の見込み（純関数）: 今の番（at）より前・ほかの会話の行の役目を数え、⓪ の意見の線（minN 件・割合 minShare・割合は ⓪ と同じく小数2桁に丸める）で
 * 竹内さんの役目（tk）と比べる
 */
export function bothNearOf(pool: readonly BothNearRow[], at: { conv: string; atMs: number }, tk: string, o: { minN?: number; minShare?: number } = {}): BothNear {
  const minN = o.minN ?? NEAR_OPINION_MIN_N, minShare = o.minShare ?? NEAR_OPINION_MIN_SHARE;
  const c = new Map<string, number>();
  let n = 0;
  for (const p of pool) if (p.atMs < at.atMs && p.conv !== at.conv) { c.set(p.role, (c.get(p.role) ?? 0) + 1); n++; }
  if (n < minN) return "few";
  const mine = c.get(tk) ?? 0;
  if (mine < Math.max(...c.values())) return "wrong";
  return Math.round((mine / n) * 100) / 100 >= minShare ? "pick" : "lean";
}
/** ⓪ の見込みの元の鍵（3段目の節×AIX の種類） */
const nearPoolKey = (k3: string, aix: string): string => `${k3}\u0000${aix}`;
export type BothSkip = "no_decision" | "no_plan" | "plan_route_mismatch" | "no_shape" | "shape_no_aix";
// 2027-01-01 作業員W1（台帳 #2248・KB 76e13454）: 01/01 22時台に朝の行の「no_plan 170」を、コードを読まずに「地図の木の計画が無い」と報告した
//   （plan＝two_message_plan_digest の tm・返信と AIX の組）。札の字だけを出すと読み違える＝朝の行に定義を並べ、言葉の正本引き（scripts/term.ts）もこの表を引く。
/** 数えない理由の定義（正本・朝の行と scripts/term.ts が読む） */
// no_decision の別の意味: 組の当たりで数えない理由（見張りの行の decision_id が空）。外れの層の no_decision（app/lib/miss-layer.ts の判断が届かない）ではない・2027-01-02 #2252
export const BOTH_SKIP_JA: Readonly<Record<BothSkip, string>> = {
  no_decision: "見張りの行に判断の id が無い",
  no_plan: "判断の記録（brain_decision_logs.digest）に返信と AIX の組（tm）が無い・11/17 まで（古い判断）",
  plan_route_mismatch: "ブレインの道（AIX か返信か）と組（tm）の字が合わない（組に A があるのに道が返信 等）",
  no_shape: "表（conductor_turn_vectors）の行に竹内さんの型（actual.shape）が無い",
  shape_no_aix: "竹内さんの型に A が無い（返信＋AIX の札なのに型が R だけ）",
};
/** 外れの段（順に行う手の順: 判断 → この番に AIX を置いたか → 種類 → 役目） */
export type BothStage = "judge" | "two_stage" | "kind" | "role";
export const BOTH_STAGES: readonly BothStage[] = ["judge", "two_stage", "kind", "role"];
export const BOTH_STAGE_JA: Readonly<Record<BothStage, string>> = { judge: "判断", two_stage: "AIX は後（2段）", kind: "種類", role: "役目" };

/** 数えた返信＋AIX の1番（札と数だけ・会話 id も本文も持たない） */
export type BothHitTurn = {
  /** 4段目の札（both:<種類>・W1 の木の keys[3] の最後の段）。4段目の鍵が無い番は null */
  act: string | null;
  /** 4段目の節の鍵（W1 の keys[3]） */
  key4: string | null;
  /** 判断（W1 の judge＝classifyTurn の judgeMatch）・種類（W1 の kind） */
  judge: boolean; kind: boolean | null;
  /** 竹内さんの役目の組・ブレインの役目の組（ブレインが返信を選んだ番は null） */
  tk: string; br: string | null;
  /** 役目（判断が合い・この番に AIX を置き・種類が外れていない番だけ・ほかは null） */
  role: boolean | null;
  /** 当たり＝判断・種類・役目が全部合う */
  hit: boolean;
  /** 外れの段（当たりは null）。two_stage＝W1 の判断は合う（2段の約束の決まり two_stage_fulfilled）が、ブレインはこの番に AIX を置かず返信だけ */
  stage: BothStage | null;
  /** ブレインの組に tpl の席があり、テンプレの名前（digest.aat）があった */
  aat: boolean | null;
  /** 組の表の役目（digest.cmb）が竹内さんの役目と同じ（役目を数えた番で、表の字が役目を持つ番だけ・ほかは null） */
  cmb: boolean | null;
  recent: boolean;
  /** 同じ番の表の側（台帳 #2030・役目を数えた番だけ・ほかは null）。cmb は tbl が same／diff の番だけ（same＝true）＝cmb と同じ線 */
  tbl: BothTable | null;
  /** 同じ番の4つ（tbl が same／diff の番だけ・ほかは null） */
  vs: BothVs | null;
  /** 表の行の番号（digest.cmb の「#k」＝SEND_COMBO_ROWS の並び・tbl が same／diff で番号がある番だけ） */
  tblRow: string | null;
  /** ⓪ の見込み（役目を数えた番だけ・ほかは null） */
  near: BothNear | null;
};
export type BothHitLink = {
  /** W1 が数えた番（結べた・木の内・判定がある） */
  counted: number;
  /** そのうち竹内さんの一手が返信＋AIX の番 */
  both: number;
  skipped: Partial<Record<BothSkip, number>>;
  /** 数えた返信＋AIX の番 */
  measured: number;
};

const T8 = (cid: string) => cid.slice(0, 8);

/** W1 の結び（map-tree-hit.mapTreeHitTurnsOf と同じ: 同じ会話の行のうち、時刻の差が一番小さい最初の行・±linkMs）。結べない時は null */
export function bothNearestRowOf(convRows: readonly MapTreeRow[], turnAtMs: number, linkMs = MAP_TREE_HIT_LINK_MS): MapTreeRow | null {
  let best: MapTreeRow | null = null, bd = Infinity;
  for (const r of convRows) { const d = Math.abs(r.atMs - turnAtMs); if (d < bd) { bd = d; best = r; } }
  return best && bd <= linkMs ? best : null;
}

/**
 * 返信＋AIX の番を数える形にする（純関数）。rows＝木と同じ行（mapTreeRowsOf の出力）・shapes＝bothRowKeyOf → 竹内さんの型（表の actual.shape）・
 * watch＝見張りの竹内さんの番（W1 の列＋decision_id）・plans＝判断の id → digest の tm（と aat）。入力は書き換えない
 */
export function bothHitTurnsOf(
  rows: readonly MapTreeRow[], shapes: ReadonlyMap<string, string | null | undefined>, watch: readonly BothWatch[], plans: ReadonlyMap<string, BothPlan>,
  o: { nowMs: number; isTest?: (cid: string) => boolean; nodes?: Readonly<Record<string, unknown>>; linkMs?: number },
): { turns: BothHitTurn[]; link: BothHitLink } {
  // W1 の byConv と同じ並び（時刻の読めない行は外す・元の順のまま）
  const byConv = new Map<string, MapTreeRow[]>();
  for (const r of rows) {
    if (!Number.isFinite(r.atMs)) continue;
    const xs = byConv.get(r.conv);
    if (xs) xs.push(r); else byConv.set(r.conv, [r]);
  }
  const link: BothHitLink = { counted: 0, both: 0, skipped: {}, measured: 0 };
  const skip = (k: BothSkip) => { link.skipped[k] = (link.skipped[k] ?? 0) + 1; };
  const turns: BothHitTurn[] = [];
  // 2026-12-29 作業員W2（#2030）: ⓪ の見込みの元＝同じ3段目の節で同じ AIX を送った竹内さんの行（一手が本人・型に A・試しの会話を除く）。
  //   試しの会話は見張りの id で決める（行は頭8字だけ）。結び・数えた番には使わない（W1 と同じ答えのまま）
  const isTest = o.isTest ?? (() => false);
  const testHeads = new Set(watch.map((w) => String(w.conversation_id ?? "")).filter((c) => c && isTest(c)).map(T8));
  const nearPool = new Map<string, BothNearRow[]>();
  for (const r of rows) {
    if (!Number.isFinite(r.atMs) || !r.aixType || testHeads.has(r.conv) || isTest(r.conv)) continue;
    const keys = mapTreeApplicable(r) && r.station ? mapTreeRowKeysOf(r, o.nodes) : null;
    if (!keys || !keys[3]) continue;
    const role = bothRoleKeyOf(bothRolesOf(bothShapeOf(shapes.get(bothRowKeyOf(r.conv, r.atMs)))));
    if (!role) continue;
    const k = nearPoolKey(keys[2], r.aixType);
    const xs = nearPool.get(k);
    if (xs) xs.push({ conv: r.conv, atMs: r.atMs, role }); else nearPool.set(k, [{ conv: r.conv, atMs: r.atMs, role }]);
  }
  for (const w of watch) {
    const convRows = byConv.get(T8(String(w.conversation_id ?? ""))) ?? [];
    // W1 の数え方をそのまま1番ずつ（結び・木の外・数えない理由・判断・種類は W1 と同じ答え）
    const x = mapTreeHitTurnsOf(convRows, [w], o);
    if (x.link.counted !== 1 || !x.turns[0]) continue;
    link.counted++;
    const t = x.turns[0];
    if (t.move !== "both") continue;
    link.both++;
    const did = String(w.decision_id ?? "").trim();
    if (!did) { skip("no_decision"); continue; }
    const plan = plans.get(did);
    const brShape = bothShapeOf(plan?.tm);
    if (!brShape) { skip("no_plan"); continue; }
    if ((t.brain === "aix") !== brShape.includes("A")) { skip("plan_route_mismatch"); continue; }
    const best = bothNearestRowOf(convRows, Date.parse(String(w.customer_turn_at ?? "")), o.linkMs ?? MAP_TREE_HIT_LINK_MS);
    const tkShape = best ? bothShapeOf(shapes.get(bothRowKeyOf(best.conv, best.atMs))) : null;
    if (!tkShape) { skip("no_shape"); continue; }
    const tk = bothRoleKeyOf(bothRolesOf(tkShape));
    if (!tk) { skip("shape_no_aix"); continue; }
    const br = t.brain === "aix" ? bothRoleKeyOf(bothRolesOf(brShape)) : null;
    const judge = t.judge;
    const aixNow = t.brain === "aix";
    const kindOk = t.kind !== false;
    const role = judge && aixNow && kindOk ? br === tk : null;
    const stage: BothStage | null = !judge ? "judge" : !aixNow ? "two_stage" : !kindOk ? "kind" : role === false ? "role" : null;
    const key4 = t.keys[3] ?? null;
    const last = key4 ? key4.split(MAP_TREE_JOIN).pop() ?? null : null;
    const hasTpl = t.brain === "aix" && brShape.includes("T");
    // 2026-12-29 作業員W2（#2030）: 表の側は役目を数えた番だけ読み、竹内さんの役目（tk）と比べる。cmb（#2025 ③）は tbl の same／diff から読む（今までと同じ値）
    const tread = role !== null ? bothComboTableOf(plan?.cmb) : undefined;
    const tbl: BothTable | null = tread === undefined ? null : tread === null ? "none" : typeof tread === "string" ? tread : tread.key === tk ? "same" : "diff";
    const compared = role !== null && (tbl === "same" || tbl === "diff");
    turns.push({
      act: last && last.startsWith(MAP_TREE_BOTH) ? last : null, key4,
      judge, kind: t.kind, tk, br, role, hit: stage === null, stage,
      aat: hasTpl ? !!String(plan?.aat ?? "").trim() : null, cmb: tbl === "same" ? true : tbl === "diff" ? false : null, recent: t.recent,
      tbl, vs: compared ? bothVsOf(role === true, tbl === "same") : null, tblRow: compared && tread && typeof tread === "object" ? tread.row : null,
      near: role !== null && best ? bothNearOf(best.aixType ? nearPool.get(nearPoolKey(t.keys[2], best.aixType)) ?? [] : [], best, tk) : null,
    });
    link.measured++;
  }
  return { turns, link };
}

/** 札・節ごとの数（n＝数えた番・hit＝当たり・judge＝判断が合った・kind＝[種類の分かる番, 同じ]・role＝[役目を数えた番, 同じ]・stage＝外れの段・
 *  tk＝竹内さんの役目の組 → [番, 当たり]・pairs＝役目の外れの組（竹内さん→ブレイン）→ 番・aat＝[tpl の席, 名前あり]・
 *  cmb＝[役目を数えた番で組の表の字があった番, 表の役目が竹内さんと同じ]・recent＝28日の窓 [番, 当たり]・
 *  #2030: vs＝同じ番の4つの番の数（足すと cmb の番）・vsSkip＝役目を数えた番で表と比べない番（表の字なし・道が違う・読めない）・
 *  tblRows＝表の行の番号 → [比べた番, 表の役目が竹内さんと同じ, 表の外れで ⓪ が拾えそう]（番号の無い字は "?"）・
 *  nearBrain＝役目を数えた番のブレインの当たり／外れごとの ⓪ の見込み・nearTable＝表と比べた番の表の当たり／外れごとの ⓪ の見込み） */
export type BothHitCell = {
  n: number; hit: number; judge: number; kind: [number, number]; role: [number, number];
  stage: Record<BothStage, number>;
  tk: Record<string, [number, number]>; pairs: Record<string, number>; aat: [number, number]; cmb: [number, number]; recent: [number, number];
  vs: Record<BothVs, number>; vsSkip: Record<BothTableSkip, number>; tblRows: Record<string, [number, number, number]>;
  nearBrain: Record<"hit" | "miss", Record<BothNear, number>>; nearTable: Record<"hit" | "miss", Record<BothNear, number>>;
};
const newNear = (): Record<BothNear, number> => ({ pick: 0, lean: 0, wrong: 0, few: 0 });
const newCell = (): BothHitCell => ({
  n: 0, hit: 0, judge: 0, kind: [0, 0], role: [0, 0], stage: { judge: 0, two_stage: 0, kind: 0, role: 0 }, tk: {}, pairs: {}, aat: [0, 0], cmb: [0, 0], recent: [0, 0],
  vs: { both_hit: 0, brain_miss: 0, table_miss: 0, both_miss: 0 }, vsSkip: { none: 0, route: 0, bad: 0 }, tblRows: {},
  nearBrain: { hit: newNear(), miss: newNear() }, nearTable: { hit: newNear(), miss: newNear() },
});
/** 表の行が無い字の置き場（#2030） */
export const BOTH_TABLE_NO_ROW = "?";

/** 役目の外れの組の札（竹内さん → ブレイン・読める名） */
export function bothPairOf(t: Pick<BothHitTurn, "tk" | "br">): string {
  return `竹内さん ${bothRoleKeyJa(t.tk)}→ブレイン ${bothRoleKeyJa(t.br)}`;
}

function add(c: BothHitCell, t: BothHitTurn): void {
  c.n++;
  if (t.hit) c.hit++;
  if (t.judge) c.judge++;
  if (t.kind !== null) { c.kind[0]++; if (t.kind) c.kind[1]++; }
  if (t.role !== null) { c.role[0]++; if (t.role) c.role[1]++; }
  if (t.stage) c.stage[t.stage]++;
  const m = c.tk[t.tk] ?? (c.tk[t.tk] = [0, 0]); m[0]++; if (t.hit) m[1]++;
  if (t.stage === "role") { const k = bothPairOf(t); c.pairs[k] = (c.pairs[k] ?? 0) + 1; }
  if (t.aat !== null) { c.aat[0]++; if (t.aat) c.aat[1]++; }
  if (t.cmb !== null) { c.cmb[0]++; if (t.cmb) c.cmb[1]++; }
  if (t.recent) { c.recent[0]++; if (t.hit) c.recent[1]++; }
  if (t.vs) c.vs[t.vs]++;
  if (t.tbl === "none" || t.tbl === "route" || t.tbl === "bad") c.vsSkip[t.tbl]++;
  if (t.vs) {
    const k = t.tblRow ?? BOTH_TABLE_NO_ROW;
    const r = c.tblRows[k] ?? (c.tblRows[k] = [0, 0, 0]);
    r[0]++;
    if (t.tbl === "same") r[1]++; else if (t.near === "pick") r[2]++;
  }
  if (t.near && t.role !== null) c.nearBrain[t.role ? "hit" : "miss"][t.near]++;
  if (t.near && t.vs) c.nearTable[t.tbl === "same" ? "hit" : "miss"][t.near]++;
}

/** 4段目の鍵が無い番の札の置き場（W1 の木で一手が本人と確かめられない番） */
export const BOTH_NO_ACT = "（4段目なし）";
export type BothHitOrderRow = { act: string; n: number; hit: number; miss: number; pct: number | null; stage: BothHitCell["stage"]; top: Array<[string, number]> };
export type BothHit = {
  v: string; rule: string; minN: number; link: BothHitLink; all: BothHitCell;
  /** 札（both:<種類>）ごと */
  byAct: Record<string, BothHitCell>;
  /** 4段目の節の鍵（W1 の keys[3]）ごと */
  byKey: Record<string, BothHitCell>;
  /** 直す順（札ごと・数えた番が minN 以上・外れの多い順） */
  order: BothHitOrderRow[];
};
const pct = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const topOf = (m: Record<string, number>, k = 3): Array<[string, number]> => Object.entries(m).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0])).slice(0, k);

/** 札・節ごとに数えて直す順に並べる（純関数） */
export function bothHitOf(x: { turns: readonly BothHitTurn[]; link: BothHitLink }, o: { minN?: number; max?: number } = {}): BothHit {
  const all = newCell();
  const byAct: Record<string, BothHitCell> = {};
  const byKey: Record<string, BothHitCell> = {};
  for (const t of x.turns) {
    add(all, t);
    const a = t.act ?? BOTH_NO_ACT;
    add(byAct[a] ?? (byAct[a] = newCell()), t);
    if (t.key4) add(byKey[t.key4] ?? (byKey[t.key4] = newCell()), t);
  }
  const minN = o.minN ?? MAP_TREE_HIT_MIN_N, max = o.max ?? MAP_TREE_HIT_ORDER_MAX;
  const order = Object.entries(byAct)
    .filter(([, c]) => c.n >= minN && c.hit < c.n)
    .map(([act, c]) => ({ act, n: c.n, hit: c.hit, miss: c.n - c.hit, pct: pct(c.hit, c.n), stage: { ...c.stage }, top: topOf(c.pairs) }))
    .sort((p, q) => q.miss - p.miss || (p.pct ?? 0) - (q.pct ?? 0) || cmp(p.act, q.act))
    .slice(0, max);
  return { v: MAP_TREE_V, rule: BOTH_HIT_RULE, minN, link: x.link, all, byAct, byKey, order };
}

const cellPct = (c: [number, number] | undefined): string => (c && c[0] ? `${pct(c[1], c[0])}%（${c[0]}）` : "—");
const actJa = (a: string): string => (a.startsWith(MAP_TREE_BOTH) ? `返信＋AIX ${a.slice(MAP_TREE_BOTH.length)}` : a);
/** 表の行の番号の並び（数の順・番号の無い字は最後） */
const rowCmp = (p: string, q: string): number => (p === q ? 0 : p === BOTH_TABLE_NO_ROW ? 1 : q === BOTH_TABLE_NO_ROW ? -1 : Number(p) - Number(q));

/** 同じ番でブレインと組の表を並べた1行（#2030・数だけ・表の字も会話 id も出さない） */
export function bothVsLineOf(a: BothHitCell): string {
  const n = BOTH_VS.reduce((s, k) => s + a.vs[k], 0);
  const p = (x: number) => (n ? `${pct(x, n)}%` : "—");
  const four = BOTH_VS.map((k) => `${BOTH_VS_JA[k]} ${p(a.vs[k])}${BOTH_VS_FIX[k] ? `（直す先＝${BOTH_VS_FIX[k]}）` : ""}`).join("・");
  const skip = BOTH_TABLE_SKIPS.map((k) => `${BOTH_TABLE_SKIP_JA[k]} ${a.vsSkip[k]}`).join("・");
  const rows = Object.entries(a.tblRows).map(([k, v]): [string, number, number, number] => [k, v[0] - v[1], v[0], v[2]]).filter((r) => r[1] > 0)
    .sort((x, y) => y[1] - x[1] || rowCmp(x[0], y[0])).slice(0, 3).map(([k, m, c, pk]) => `#${k} 外れ ${m}/${c}（⓪ で拾えそう ${pk}）`).join("・");
  return `- 同じ番でブレインと組の表（#2030・役目を数えた番で表の字がある番 ${n}）: ${four}・竹内さんと同じ役目 ブレイン ${p(a.vs.both_hit + a.vs.table_miss)}・表 ${p(a.vs.both_hit + a.vs.brain_miss)}・比べない ${skip}・表の外れの多い行 ${rows || "—"}`;
}

/** ⓪ で拾えそうかの1行（#2030・数だけ・見込み＝⓪ の近い番の行は今は組の型を持たない） */
export function bothNearLineOf(a: BothHitCell): string {
  const part = (m: Record<BothNear, number>) => `${BOTH_NEARS.reduce((s, k) => s + m[k], 0)} のうち ${BOTH_NEARS.map((k) => `${BOTH_NEAR_JA[k]} ${m[k]}`).join("・")}`;
  return `- ⓪ で拾えそうか（#2030・見込み: 近い番の代わりに同じ駅・場面・お客様の型で同じ AIX を送った竹内さんの前の番・ほかの会話・⓪ の線 ${NEAR_OPINION_MIN_N}件・割合 ${NEAR_OPINION_MIN_SHARE}）: 表の外れ ${part(a.nearTable.miss)}／ブレインの外れ ${part(a.nearBrain.miss)}／ブレインの当たり ${part(a.nearBrain.hit)}・今の ⓪ の近い番の行は組の型（actual.shape）を持たない＝届く口が無い`;
}

/** 朝の行・報告の行（数だけ・会話 id も本文も出さない） */
export function bothHitLinesOf(h: BothHit): string[] {
  const l = h.link, a = h.all;
  const sk = Object.entries(l.skipped).sort((p, q) => (q[1] ?? 0) - (p[1] ?? 0) || cmp(p[0], q[0])).map(([k, v]) => `${k}＝${BOTH_SKIP_JA[k as BothSkip] ?? "定義なし"} ${v}`).join("・");
  const tks = Object.entries(a.tk).sort((p, q) => q[1][0] - p[1][0] || cmp(p[0], q[0])).slice(0, 6).map(([k, v]) => `${bothRoleKeyJa(k)} ${cellPct([v[0], v[1]])}`).join("・");
  const stg = (s: BothHitCell["stage"]) => BOTH_STAGES.map((k) => `${BOTH_STAGE_JA[k]} ${s[k]}`).join("・");
  const ord = h.order.slice(0, 5).map((x, i) => `${i + 1}. ${actJa(x.act)} 外れ ${x.miss}/${x.n}（当たり ${x.pct}%・外れの段 ${stg(x.stage)}${x.top.length ? `・多い役目の外れ: ${x.top.map(([k, v]) => `${k} ${v}`).join("／")}` : ""}）`).join(" ");
  return [
    `### 返信＋AIX の枝の組み合わせの当たり（#2025・${h.v}・${h.rule}・竹内さん本人の返信＋AIX の番・判断→種類→返信の一言の役目・LLM 0）`,
    `- W1 の数えた番 ${l.counted}・そのうち返信＋AIX ${l.both}・数えない理由 ${Object.values(l.skipped).reduce((s, v) => s + (v ?? 0), 0)}（${sk || "—"}）・数えた番 ${l.measured}`,
    `- 当たり（AIX を選び・同じ AIX で・返信の一言の役目も同じ）${pct(a.hit, a.n) ?? "—"}%（${a.n}）・判断だけ ${pct(a.judge, a.n) ?? "—"}%・AIX の種類 ${cellPct(a.kind)}・役目 ${cellPct(a.role)}・外れの段 ${stg(a.stage)}・28日 ${cellPct(a.recent)}`,
    `- 竹内さんの組ごとの当たり: ${tks || "—"}・ブレインの tpl の席にテンプレの名前（digest.aat）${a.aat[0] ? `${a.aat[1]}/${a.aat[0]}` : "—"}・組の表の役目が竹内さんと同じ（digest.cmb）${cellPct(a.cmb)}`,
    bothVsLineOf(a),
    bothNearLineOf(a),
    `- 直す順（札ごと・数えた番 ${h.minN} 以上・外れの多い順）: ${ord || "—"}`,
  ];
}
