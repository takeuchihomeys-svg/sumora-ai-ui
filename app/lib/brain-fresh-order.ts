// app/lib/brain-fresh-order.ts — 今回の発言の層（brain_fresh）の user の並びを「変わりにくい物を前に」（作業員L・2026-12-01・純関数・既定 off）
//   統括役の頼み（12/01 11:07・竹内さん「作業ちゃんとおこなう」）: 試験と本番の費用の一番大きい所＝brain_fresh のキャッシュが外れる元。
//   今の並び（BRAIN_CACHE_ORDER の後）: system 2つ → 場面の一覧＋アクション別ルール → A（顧客プロファイル＋要約） → B（前回の全体分析 JSON＋セーブデータ＋出力の指定）→ 材料＋会話履歴。
//   B（戦略の層の答え）は同じ会話でも戦略を作り直すたび・試験では同じ問題の回ごとに揺れる（設計知見 b15c7e76: 試験の読めない入力は値段の重みで 68%）。
//   B が材料と会話履歴より前にあるので、B が変わると後ろの材料・会話履歴（試験では同じ問題なら1字も同じ）まで全部読み直しになる。
//   → on の時だけ B を最後へ（A → 材料＋会話履歴 → B）。中身は1字も変えない（並びだけ）。B の区切り（cache_control）は外す＝Claude で書きの値段を増やさない。
//   前例: 並べ替えだけで答えが動く（5380b7a6・q113 の判定が 2/3→0/3）＝既定 off・効く問題と守りの問題で前後を比べてから。off の時は今と1字も同じ。
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const brainFreshStableOrderOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => stagedOn("BRAIN_FRESH_STABLE_ORDER", env, STAGE_OFF);

export type Block = { type: "text"; text: string; cache_control?: { type: "ephemeral"; ttl?: "1h" } };
/**
 * conv: buildConvBlocks の答え（今回の層は [A, B] か [B]・A が空の時）。rest: その後ろに続く材料と会話履歴のブロック。
 *   on かつ B がある時だけ [A?, ...rest, B（区切りなし）]。それ以外は今と同じ [...conv, ...rest]。
 */
export function freshStableOrder(conv: ReadonlyArray<Block>, rest: ReadonlyArray<Block>, o: { on: boolean; isFreshLayer: boolean; hasA: boolean }): { blocks: Block[]; moved: boolean } {
  const same = { blocks: [...conv, ...rest], moved: false };
  if (!o.on || !o.isFreshLayer || !rest.length) return same;
  const bIdx = o.hasA ? 1 : 0;
  const b = conv[bIdx];
  if (!b || conv.length !== bIdx + 1) return same; // 形が違う時（A だけ・3つ以上）は動かさない
  const { cache_control: _cc, ...bNoMark } = b; void _cc;
  return { blocks: [...conv.slice(0, bIdx), ...rest, bNoMark], moved: true };
}
