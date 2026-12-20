// app/lib/move-in-material-fresh.ts — 手続きの質問（入居はいつから）で、資料の入居時期を「今も分かっている」と扱ってよい新しさか（純関数）
//
// 2026-12-10 作業員C（竹内さん 12/10・ギガ 54f412ce）: 12/9 の「こちら 最短の入居はいつが可能でしょうか？」（引用＝11/15 に強く勧めた大阪EAST 902）に、
//   11/15 の資料（現況: 空室｜入居可能日: 即入）を「入居時期が分かっている」として rule:procedure_question_reply で返信に倒した。
//   間に内覧が流れ・同じ建物の別の号室を送っていて、24日前の「即入」は今の事実ではない（#876: 特定の物件は確かめる）。
//   実送信（180日・特定の物件の入居の問いで、資料の読み取りが前にある番・人の最初の文）:
//     資料が3日未満 23番＝資料のまま答えた 11・確認の約束 3／3〜7日 2番＝答えた 2（うち 4日の fb8ab8d5 は「確認しましたところ…最短で9月下旬」＝確かめてから答えた）／
//     7〜14日 6番＝確認の約束 4・答えた 1（84b560f4 9日「管理会社に確認させていただきましたが…確認が取れておりません」）
//   線: 資料の読み取りから 7日を過ぎたら「資料で分からない」とみなす（＝返信か AIX【確認した→入居可能日】の2択＝two_choice）。
//   既定 off: PROCEDURE_MATERIAL_FRESH=on（段は switch-stage）。日数は PROCEDURE_MATERIAL_FRESH_DAYS（既定 7）
import { stagedOn, STAGE_OFF } from "./switch-stage";

export const procedureMaterialFreshOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) =>
  stagedOn("PROCEDURE_MATERIAL_FRESH", env, STAGE_OFF);

export function procedureMaterialFreshDays(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): number {
  const n = Number(env.PROCEDURE_MATERIAL_FRESH_DAYS ?? "");
  return Number.isFinite(n) && n > 0 ? n : 7;
}

/** 資料の読み取りの時刻が古すぎるか（時刻が無い・読めない時は false＝今まで通り） */
export function moveInMaterialStale(readAtIso: string | null | undefined, nowMs: number, days: number): boolean {
  const t = Date.parse(String(readAtIso ?? ""));
  if (!Number.isFinite(t)) return false;
  return nowMs - t > days * 86_400_000;
}
