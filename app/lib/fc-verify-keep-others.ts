// app/lib/fc-verify-keep-others.ts — 最終チェックの照合（FABRICATED_* の根拠の確かめ）の後に、照合の対象でない指摘を残す（純関数・DB/LLM なし）
//
// 2026-12-24 W1（統括役の頼み・本物の外れ q800 #23218・根本③「古い点検がブレインの判断を止めない」・KB 246945a7）
//   final-check.ts の runFinalCheckWithRevisionCore は、照合 verifyFabricatedIssues に FABRICATED_* の指摘だけ（fabricatedIssues）を渡し、
//   戻りの confirmed で check1.issues を丸ごと置き換えていた（2026-08-18 から）。confirmed は渡した FABRICATED_* の部分しか持たないので、
//   同じ回の RULE_VIOLATION・MISSED_QUESTION・AIX_BOUNDARY_* 等が照合のたびに消える。FABRICATED_* が全部「根拠あり」なら指摘0で返り、書き直しも無く ok。
//   verifyFabricatedIssues の作り（中で FABRICATED_* を選び直し・対象が無ければ受けた指摘をそのまま返す）は全部の指摘を受ける形。
//   ただし上の注「issuesを『確認済みハルシネーション』のみに絞り込む」が、わざと絞った恐れもある（統括役 12/24）＝既定 off で作って測る。
//   q800（#23218 3bc32fb5 12/12）: 修正前 RULE_VIOLATION（1ヶ月後に申込み可能と確定的に案内）＋FABRICATED_POLICY → 照合（llm_usage_logs の final_check_verify）の後に指摘0・書き直しなし。
//   30日の見張りの番: 照合のある番で他の指摘が書き直しなしで消えた 40（全部 30・一部 10）。照合の無い番では他の指摘が残る方が多い（103/156・照合ありは 3/43）。
//   block が消えた 5番（NG_PROPERTY_MENTION・AIX_BOUNDARY_MOVEIN・AIX_BOUNDARY_MEETING・TIME_INVALID）のうち 4番は見張りでスタッフと一致
//   ＝残すと止める・作り直しに入り、悪くなる恐れがある（測ってから段を上げる）。
// 直し: on の時だけ、照合の対象（FABRICATED_* の targets）を確認済みの物（confirmed）に入れ替え、対象でない指摘は元の順のまま残す。
//   残った指摘は照合の無い番と同じ道（書き直しに渡す選び・ブレインとぶつかる warning は画面から外す・block は止める）を通る。
// スイッチ FC_VERIFY_KEEP_OTHERS（段で読む・既定 off）。off は確認済みの物だけ＝今と1字も変わらない。
// 印: 書き手 writer mark fc_verify_keep_others（残した指摘の数・on で今と答えが変わった番だけ）・ログ [fc-verify-keep-others]
// テスト: npx tsx app/lib/__tests__/fc-verify-keep-others.test.ts
import { stagedOnGlobal } from "./staged-global";
import { noteWriterMark } from "./writer-mark";

type Env = Record<string, string | undefined>;

export const fcVerifyKeepOthersOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("FC_VERIFY_KEEP_OTHERS", env);

/**
 * 照合の後の指摘。all＝照合の前の指摘・targets＝照合に渡した指摘（FABRICATED_*）・confirmed＝照合が根拠なしと見た指摘（targets の部分）。
 *   off: confirmed だけ（今と同じ）。on: all から、targets のうち confirmed に無い物（根拠ありで外れた物）だけを除く。
 */
export function issuesAfterVerify<T>(all: ReadonlyArray<T>, targets: ReadonlyArray<T>, confirmed: ReadonlyArray<T>, on: boolean = fcVerifyKeepOthersOn()): T[] {
  if (!on) return [...confirmed];
  const target = new Set(targets), kept = new Set(confirmed);
  const out = all.filter((i) => !target.has(i) || kept.has(i));
  const others = out.filter((i) => !target.has(i)).length;
  if (others > 0) {
    noteWriterMark("fc_verify_keep_others", others);
    console.info("[fc-verify-keep-others]", JSON.stringify({ kept: others, targets: targets.length, confirmed: confirmed.length }));
  }
  return out;
}
