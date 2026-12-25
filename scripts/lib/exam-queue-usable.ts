// scripts/lib/exam-queue-usable.ts — 試験を「判断に使える形」にする関所と判定の既定（純関数・LLM 0・DB なし・費用0）
//
// 2026-12-24 作業員W2（台帳 #1588・#1606・竹内さん 12/24「試験は質重視でより深く・費用の無駄を削る」KB 0408570b・型「未登録の部品」KB 4d5fc56f・統括役の頼み）:
//   30日の比べの回（brain-exam・exam-queue/results）324本のうち 198本（61%・$42.74）が判断に使えなかった（頭の文で数えた）。
//   作ったまま既定 off の治療を、1本ずつ費用0の空振り（作業員の台本 tmp/w2-1606-dry・その時の口の行に当てる）で確かめ、確かめた物だけ既定を on にする（10/28 の決め）。
//
//   空振りの結果（30日・324本）:
//   ・EXAM_ADD_SKIP_EMPLOYEE（12/09）: 外す 28問×回（27本）が全部「両方なし」＝害0（brain-exam は --include-employee 無しで回さない）。使えない 198→186 ⇒ 既定 on
//   ・EXAM_SPLIT_ZERO_STOP（12/03）: 時間の上限の積み直しの鎖4つ・1問も解けない回が2回続いた所で止めると 7本（a-acksearch-1202-p2 の5・a-estmulti-1202 の2）が要らない。
//       止めた後に進んだ鎖は 0（進んだ鎖 l2-cl-lat5 は止めない）＝害0 ⇒ 既定 on（止めた時は notify.jsonl で依頼者に知らせる）
//   ・EXAM_VERDICT_UNMEASURABLE（新・判定の側・exam-compare-line.unmeasurableRule）: 前も今も網の null の問題は試行の回（deepseek-all）では測れない
//       （審査の事情は DeepSeek に出さない・Claude は試行の歯止めで止まる）＝分母から外す（2割まで）。12/16 以降の比べの回 12本: 使えない 5→1。
//       測れる問題の比べと悪化の数えは今まで通り＝悪化を隠さない。測れない問題は result の unmeasurable に残し、
//       自動の段上げ（night-results.autoOnCandidates）は同じスイッチの Claude の確かめにその問題が入っていなければ上げない ⇒ 既定 on
//   ・EXAM_ADD_SKIP_BRAIN_NULL（12/09）: 当たった 7問×回が全部その回で比べられていた（効き0・害7）＝「網でない null で一度も解けない」は次の回を当てない ⇒ off のまま
//   ・EXAM_GUARD_SKIP_NEVER_PASSED（11/27）: 今の辞書（12/23）の34問のうち q550・q337 は直近14日の口で 3/3 合格（正解が変わった後の観測が辞書に無い）
//       ＝on にすると効く守りを外す ⇒ off のまま（辞書の観測を正解の変わった後に絞るのが先）
//   ・積む前に問題の会話の文で網を当てて外す形（7070faa47 の EXAM_QUEUE_USABLE_NET）: 比べられていた 21問×回を外す（確かな悪化の q003 を含む）・
//       12/16 以降は当たり7問×回のうち4が比べられていた＝外し過ぎる ⇒ 抜いた（判定の側で実際の null を見る方に替えた）
//
// 止め方: 名指しの =off（例 EXAM_SPLIT_ZERO_STOP=off）で1本だけ止める／傘 EXAM_QUEUE_USABLE=off（係の設定 config.json の "queueUsable": "off" でも）で全部止める。
//   名指しの =on は傘が off でも on。持ち主: 試験の係（exam-conductor）・読み手: 結果の verdict と朝の audit-night-results・赤の線: 判断に使えない回の割合（exam-unusable）。

type Env = Record<string, string | undefined>;
const val = (env: Env, k: string) => String(env[k] ?? "").trim().toLowerCase();

/** 傘で全部止めているか（EXAM_QUEUE_USABLE=off） */
export function queueUsableStopped(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return val(env, "EXAM_QUEUE_USABLE") === "off";
}
export type UnderUsable = "EXAM_ADD_SKIP_EMPLOYEE" | "EXAM_SPLIT_ZERO_STOP" | "EXAM_VERDICT_UNMEASURABLE";
/** 確かめて既定 on にした物: 名指しの =on は on・名指しの =off は off・どちらでもなければ傘が off の時だけ off（既定 on） */
export function underUsable(name: UnderUsable, env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const v = val(env, name);
  if (v === "on") return true;
  if (v === "off") return false;
  return !queueUsableStopped(env);
}
