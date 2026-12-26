// app/lib/nanisotsu-first-entrance.ts — 初回の番の何卒を「お願いの入口＝初回は付ける」（KB b579ad45）に合わせる（純関数・DB/LLM なし）
//
// 2026-12-26 作業員W1（台帳 #1833・統括役の頼み 12/26 23時台「b579ad45 の本文『初回は付ける』に合わせ、resolveCloser で初回の番は
//   isFirstContact を先に効かせます。既定 off のスイッチにし、段の表と試験の名簿にも入れてください」）:
//   ① 形: 締めの決め（resolveCloser の「具体宣言を伴う節目」の分かれ道）の中の1つの分かれ: 初回 → 付ける／2回目以降 → 今のまま（セルの指定→既定の式）。
//   ② 前提: 今はセルの nanisotsu の指定（PAIR_MATRIX）が先に効き、条件の言い直しのセル（ANY_CONDITION_CHANGE は nanisotsu: false）では初回でも付けない。
//      KB b579ad45 は「何卒＝お願いの入口（初回・ヒアリング回答・顧客への依頼）」＝初回は付ける。全部の記録（7/10〜12/26）の
//      初回×条件の言い直しの節目 79番で竹内さんが付けた 60（今の決めが合うのは付けない 19）。手で足した 13・下書きの何卒を外した 0/47。
//      変えるのは「on・初回・今の決めが付けない」の番だけ。2回目以降・質問の答えの番・締めを別に指定するセル・直前で何卒済み（mk の抑え）は今のまま。
//   ③ 入れ物: 締めの決めの nanisotsu（真偽）1つ。書き手への🔚の行（何卒の1行）はそこから作られる。出口の何卒（NANISOTSU_BY_END_ROLE）は初回を触らない。
//   ④ 言い直し: 「初回の番は、セルの指定より先に『初回は何卒を付ける』を効かせる。2回目以降は何も変えない」。
// 段の表: app/lib/switch-stage.ts（既定 off）／試験の名簿: scripts/lib/writer-marks-table.ts（印 nanisotsu_first_entrance＝決めを変えた番だけ）
// 数え（LLM 0）: scripts/lib/nanisotsu-compare.ts の fe（同じ関数を控えの決めに当てる）→ quality_daily の phrase_nanisotsu:first_entrance_*
// テスト: app/lib/__tests__/nanisotsu-first-entrance.test.ts
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const NANISOTSU_FIRST_ENTRANCE = "NANISOTSU_FIRST_ENTRANCE";
/** 段で読む（既定 off）。画面からも読める（switch-stage を import しない） */
export function nanisotsuFirstEntranceOn(env?: Env): boolean {
  return stagedOnGlobal(NANISOTSU_FIRST_ENTRANCE, env);
}

/** 初回の入口の何卒: on・初回（真偽の true だけ）・今の決めが付けない（false）の時だけ付けるに変える。それ以外は今の決めのまま */
export function firstEntranceNanisotsu(base: boolean, o: { isFirstContact?: unknown; on: unknown }): { nanisotsu: boolean; changed: boolean } {
  const changed = o.on === true && o.isFirstContact === true && base === false;
  return { nanisotsu: changed ? true : base, changed };
}

/** 締めの決めの理由に足す一言（書き手の🔚の行の括弧にも出る＝スイッチの名前や KB の id は入れない・控えの理由の鍵 milestone_commit は頭の文で決まるので変わらない） */
export const FIRST_ENTRANCE_REASON_TAG = "・初回＝お願いの入口なので何卒を付ける";
