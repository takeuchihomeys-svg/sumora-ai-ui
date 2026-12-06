// app/lib/reply-direction-keep.ts — 返信の番のブレインの方向の文に、竹内さんの形の継続の約束を1文足す（純関数）
//
// 2026-11-06 作業員9（弱い所 322・統括役の決め）: KB「書き手は下に足した注記より、ブレインの方向の文そのものに従う」の型。
//   2段:pickup の方向の文（two-stage PICKUP_DIRECTION_KEEP）はブレインが「返信」を選ぶ番（試験 q008 の 3/4）に届かない＝返信の番の reply_direction にも同じ1文を足す。
//   線（竹内さんの送信 1,211通・takeuchi_compose_examples）: 条件の番（AIX の後でない）で継続の約束を入れたのは 106/180＝59%（過半数）。
//   了承・検討の番（9〜12%）・物件への感想の番（q174）には入れない。同じ日にこちらがもう言っていれば入れない（KB 1d07b3df）。
// 切替: REPLY_DIRECTION_KEEP（11/06 既定 on・=off で止める）。テスト: app/lib/__tests__/reply-direction-keep.test.ts
import { hasKeepPromise } from "./reply-compose-conductor";
import { noViewingNoteAllowed } from "./look-hesitation";
import { noViewingByDecision, type AppealDecision } from "./tsunagi-one-place";

type Env = Record<string, string | undefined>;
export function replyDirectionKeepOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.REPLY_DIRECTION_KEEP ?? "").trim().toLowerCase() !== "off"; // 2026-11-06 既定 on（keep-line-on: 初回 q019 3/4→4/4・2回目以降は足さない・悪化0・統括役の決め）
}
const LOOK_RE = /一旦見て|見てみたい|見てみます|気になります|気になってます|良さそう|いいですね|綺麗ですね/;
export const KEEP_LINE = "〇〇さんにご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます！！";
// 2026-11-06 線（竹内さんの条件の番 180通・読むだけ）: 初回（はじめまして）は 86通中 80% で添える・2回目以降の言い直しは 94通中 39%（少数＝決まりで足すと誤る）。
//   2回目以降は近い竹内さんの番の過半数（anatomy.keep・nearKeepShare>0.5）の時だけ。「ピックアップ出来次第お送り」で締めた20通は 0%（締めの言い方の別の形）
export function replyDirectionWithKeep(o: { direction: string | null; scene: string | null; customerText: string; staffToday: ReadonlyArray<string>; firstContact?: boolean; nearKeepShare?: number | null }, env?: Env): string | null {
  if (!o.direction || !replyDirectionKeepOn(env)) return o.direction;
  if (o.scene !== "conditions") return o.direction;
  if (LOOK_RE.test(o.customerText)) return o.direction;
  if (o.staffToday.some((t) => hasKeepPromise(t))) return o.direction;
  if (hasKeepPromise(o.direction)) return o.direction;
  if (!o.firstContact && !((o.nearKeepShare ?? 0) > 0.5)) return o.direction;
  return `${o.direction}（約束の後・締めの前に、竹内さんの実送信の形の継続の約束を1文だけ入れる「${KEEP_LINE}」・約束の中身は省かない）`;
}

/**
 * 2026-11-06 作業員9（弱い所 61・統括役の決め 案2）: 返信の番のブレインの方向の文にも「『一旦見てみたい』は内覧の依頼ではない」を足す。
 *   2段の方向の文の線（two-stage PICKUP_DIRECTION_NO_VIEWING）は、ブレインが「返信」を選んだ番（試験 q174-ab #2）に届かない＝返信の方向にも同じ1文。
 *   お客様の発言が物件への感想（一旦見てみたい・良さそう・綺麗ですね）で、内覧・見学をはっきり頼んでいない番だけ。
 * 切替: REPLY_DIRECTION_NO_VIEWING=on の時だけ（既定 off）。
 */
export function replyDirectionNoViewingOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.REPLY_DIRECTION_NO_VIEWING ?? "").trim().toLowerCase() !== "off"; // 2026-11-06 既定 on（q174-guard: q087・q129 確かな悪化0・統括役の決め）
}
const EXPLICIT_VIEWING_RE = /内覧|内見|見学/;
export function replyDirectionWithNoViewing(o: { direction: string | null; customerText: string; appeal?: AppealDecision }, env?: Env): string | null {
  if (!o.direction || !replyDirectionNoViewingOn(env)) return o.direction;
  if (!LOOK_RE.test(o.customerText) || EXPLICIT_VIEWING_RE.test(o.customerText)) return o.direction;
  if (!noViewingNoteAllowed(o.customerText, env)) return o.direction; // 11/15 作業員H: NO_VIEWING_HESITATION_ONLY=on の時は迷いの語がある番だけ（q428）
  if (!noViewingByDecision(true, o.appeal, env)) return withViewingInviteFact(o.direction, o.appeal, env); // 11/15 作業員H: TSUNAGI_ONE_PLACE=on の時は appeal-timing の判定を読む（誘う判定なら足さない）／12/05 作業員C: TSUNAGI_VIEWING_LINE=on なら誘いの事実の1行
  return `${o.direction}（お客様の「一旦見てみたい」「良さそう」等は物件への感想で内覧の依頼ではない＝内覧・内覧の可否の確認・申込・お部屋を押さえる一文を足さない。竹内さんは新たにピックアップしてお送りする約束だけ）`;
}

/**
 * 2026-12-05 作業員C（統括役の頼み・TSUNAGI_ONE_PLACE の効く問題 q555〜q557 が on でも外れた理由＝止めの一文を外すだけで、誘いの一文を書かせる側が無い）:
 *   物件への感想（一旦見てみたい・気になります・綺麗ですね）の番で、appeal-timing の判定が「内覧を誘う（viewing・must/suggest）」の時は、
 *   方向の文に「この番は内覧の案内を一言添える場面」という事実の1行だけを足す（言い回しは書かない＝言い回しの手本は提案タブの決まり）。
 *   見張りの実物: 「ゆっくり見てみます」「お部屋の感じがよくて気になります」「綺麗ですね！ここ！」にスタッフは内覧の案内を返信に添えた（acts_extra）。
 *   切替: TSUNAGI_VIEWING_LINE=on（既定 off・TSUNAGI_ONE_PLACE=on の時だけ働く）。テスト: app/lib/__tests__/tsunagi-one-place.test.ts
 */
export const TSUNAGI_VIEWING_FACT = "（事実: この番は物件への感想に、内覧にご案内できる事を一言添える場面）";
export function tsunagiViewingLineOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Env, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("TSUNAGI_VIEWING_LINE", env, { kind: "off" }) : (env.TSUNAGI_VIEWING_LINE ?? "").trim().toLowerCase() === "on";
}
export function withViewingInviteFact(direction: string, appeal: AppealDecision, env?: Env): string {
  if (!tsunagiViewingLineOn(env)) return direction;
  if (!appeal || appeal.kind !== "viewing" || appeal.level === "avoid") return direction; // 内覧を誘う判定の時だけ（申込を誘う判定は足さない）
  if (direction.includes(TSUNAGI_VIEWING_FACT)) return direction;
  return `${direction}${TSUNAGI_VIEWING_FACT}`;
}
