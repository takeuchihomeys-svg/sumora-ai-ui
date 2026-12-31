// app/lib/brain-decision-ledger.ts — ブレインの判断の行（brain_decision_logs）に「結果の台帳」と結ぶための項目を足す（純関数・LLM なし）。
//   計画 memory/plan_outcome_ledger.md 段2（2026-10-08）: 今ある出力を残すだけ。判断の中身・文面は変えない。
//   列: building_key・room_no（判断した物件＝current_property を建物の鍵と号室に）・scene_key（ブレインの材料を絞る場面＝reply-scene）・brain_version（デプロイのコミット）
//   digest: tc（2択の表示）・pp（ピックアップの約束が残っている）・cp（会話の実態の段階）・cs（締めの戦略の頭 60字）
//   ※ scene_key は brain-scene の場面（reply-scene の ack/question/conditions…）。見張り（line_watch_turns.scene_key）の「AIX:〇〇／返信:〇〇」とは別の分け方
import { overduePromisesDigest, overduePromisesDigestOn, overdueNowDigest } from "./conductor-overdue-promises";
import { splitPropertyName } from "./customer-state";
import { resolveReplyScene } from "./reply-scene";
import { switchFingerprint, digestVerOn } from "./switch-fingerprint";
import { stagedOn, STAGE_ALL } from "./switch-stage"; // 2026-11-27 作業員A: 段階で読む（竹内さんの決め 11/27）
import { materialMissingKey, MATERIAL_KEY_SIDE } from "./material-missing-key";
import { turnReadDigestExtra } from "./turn-read";
import { judgeBasisRecDigest, type JudgeBasis } from "./brain-judge-basis";
import { materialClashDigest } from "./material-clash";
import { situationNowDigest } from "./situation-now";
import { routeDigestOn, routeDigestOf } from "./apply-route-next";
import { parseActionLedgerDigest } from "./action-ledger-digest";
import { conductorDecisionDigest } from "./conductor-decision"; // 2026-12-25 作業員W2（統括の判断書 v1 の短い形 cdv）
import { checkTagDigestStr } from "./check-tag";
import { ds0FromMarks } from "./first-contact-ds0"; // 2026-12-24 作業員W2（統括役・#1496）: 初回の守りが上書きする前の出所

/** 2026-11-11 作業員1（A1 ③）: 自己申告の鍵の印を digest に残すか（記録だけ・既定 off） */
export function materialSideShadowOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.BRAIN_MATERIAL_SIDE_SHADOW ?? "").trim().toLowerCase() !== "off"; // 2026-11-11 既定 on（記録だけ・判断は変えない・統括役の OK・止める =off）
}

/**
 * 2026-12-28 作業員W2（台帳 #2025 ③・統括役 12/28 16時台「send_combo も同じ型なら、同じ1行に入れて束ねてください（1つの鍵で済まない時は、次の手に分けてください）」）:
 *   組の表の選び（meta.send_combo・app/lib/send-combo-table.sendComboRecord）を digest の1語に。「組|型の頭|手がかりの字#行」（例 rq|T11|fh#0・24字まで・本文ではない）。
 *   組と型の頭は send_combo.digest（sendComboDigest の形）のまま。手がかりは true の物だけ1字ずつ（並びはこの表の順・無ければ -）。行は表 SEND_COMBO_ROWS の並びの番号。
 *   順の文・間・なぜは行から引ける（同じ表）・aixKind は判断の AIX の種類から読める＝写さない。形が違えば null（落とさない・書かない）
 */
export const SEND_COMBO_CUE_LETTERS: ReadonlyArray<readonly [string, string]> = [
  ["firstContact", "f"], ["hearing", "h"], ["resultReady", "r"], ["badNews", "b"], ["openPromise", "o"], ["twoOpenPromises", "w"], ["multiTopics", "m"], ["broughtUnchecked", "u"],
];
export function sendComboDigestWordOf(v: unknown): string | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const d = typeof o.digest === "string" ? o.digest.trim() : "";
  if (!/^[a-z0-9]{1,3}\|[A-Za-z0-9*-]{1,8}$/.test(d)) return null;
  const cues = o.cues && typeof o.cues === "object" && !Array.isArray(o.cues) ? (o.cues as Record<string, unknown>) : {};
  const letters = SEND_COMBO_CUE_LETTERS.filter(([k]) => cues[k] === true).map(([, c]) => c).join("");
  const row = typeof o.row === "number" && Number.isInteger(o.row) && o.row >= 0 && o.row < 100 ? `#${o.row}` : "";
  return `${d}|${letters || "-"}${row}`.slice(0, 24);
}

export type BrainDecisionLedgerCols = { building_key: string | null; room_no: string | null; scene_key: string | null; brain_version: string | null };

/** デプロイの版（Vercel のコミットの頭7字・無ければ local） */
export function brainVersionOf(env: Record<string, string | undefined>): string {
  const sha = (env.VERCEL_GIT_COMMIT_SHA ?? "").trim();
  return sha ? sha.slice(0, 7) : "local";
}

export function brainDecisionLedgerCols(meta: Record<string, unknown>, turnText: string | null | undefined, env: Record<string, string | undefined>): BrainDecisionLedgerCols {
  const prop = typeof meta.current_property === "string" ? meta.current_property : null;
  const ref = prop ? splitPropertyName(prop) : null;
  const text = String(turnText ?? "");
  return {
    building_key: ref?.buildingKey ?? null,
    room_no: ref?.room ?? null,
    scene_key: text.trim() ? resolveReplyScene({ customerText: text }).scene : null,
    brain_version: brainVersionOf(env),
  };
}

/** digest に足す短い項目（無い物は入れない） */
export function brainDecisionDigestExtra(meta: Record<string, unknown>, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): { tc?: boolean; pp?: boolean; cp?: string; cs?: string; st?: string; dc?: Record<string, unknown>; fs?: Record<string, unknown>; pr?: Record<string, unknown>; mm?: string[]; mx?: string[] } {
  const out: { tc?: boolean; pp?: boolean; cp?: string; cs?: string; st?: string; dc?: Record<string, unknown>; fs?: Record<string, unknown>; pr?: Record<string, unknown>; mm?: string[]; mx?: string[] } = {};
  // 2026-11-03 前回の提案の振り返り（rv）と今の段階（sg・次の番が「進んだか」を見る）
  if (meta.last_turn_review && typeof meta.last_turn_review === "object") (out as Record<string, unknown>).rv = meta.last_turn_review;
  if (typeof meta.customer_stage_now === "string" && meta.customer_stage_now) (out as Record<string, unknown>).sg = meta.customer_stage_now;
  if (Array.isArray(meta.material_read_misses) && meta.material_read_misses.length) out.mx = (meta.material_read_misses as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 10);
  // 2026-10-29 材料の自己申告（判断に要ったのに無かった物・記録だけ）。[] も「足りていた」として残す（申告の割合を数える）
  if (Array.isArray(meta.material_missing)) out.mm = (meta.material_missing as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 5);
  // 2026-11-11 作業員1（A1 ③・統括役の OK「記録だけの shadow から」）: 自己申告を決まった鍵に直した印（mk＝鍵の一覧・mks＝staff の鍵がある＝AIX／約束の番の候補）。
  //   判断・統括には渡さない（記録だけ）。28日の実測では印の番の AIX か約束 73% ＝印なし 68%・他の申告 75% と差が小さい＝重みに使う前に、正しい鍵で取り直して当たりを数える。
  //   既定 on（2026-11-11・記録だけ・止める BRAIN_MATERIAL_SIDE_SHADOW=off）
  if (out.mm && out.mm.length && materialSideShadowOn(env)) {
    const keys = [...new Set(out.mm.map((l) => materialMissingKey(l)))];
    (out as Record<string, unknown>).mk = keys; // 2026-11-11 作業員14 の指摘: ms は気持ち（brain-layers.toFreshDigest）の欄＝上書きして消していた → mk に分けた
    if (keys.some((k) => MATERIAL_KEY_SIDE[k] === "staff")) (out as Record<string, unknown>).mks = true;
  }
  // 2026-10-23 優先順位の段（BRAIN_PRIORITY_STEP=on の番だけ・項目の数・依頼の抜けを足した数・AIX とのそろえ・取り寄せた材料の id）
  if (meta.priority_step && typeof meta.priority_step === "object") out.pr = meta.priority_step as Record<string, unknown>;
  // 2026-10-29 AIX の統括（AIX_DESK_COMMAND が off でない番だけ）: 候補・選んだ鍵・別の要件・差し戻し・ブレインと違ったか＝毎晩2つの統括の食い違いを数える
  if (meta.aix_desk && typeof meta.aix_desk === "object") (out as Record<string, unknown>).ad = meta.aix_desk as Record<string, unknown>;
  // 2026-12-09 作業員D（AIX_MISSING_BRAIN）: 返信を選んだ番でブレインが言った「合う AIX が無い」（want・why・topic）。毎晩 find-aix-gaps が数える（記録だけ）
  if (meta.aix_missing && typeof meta.aix_missing === "object") (out as Record<string, unknown>).am = meta.aix_missing as Record<string, unknown>;
  // 2026-11-03 逆向きの相談（相談した数・AIX と決めた割合・スタッフと合ったかを毎晩数える）
  if (meta.aix_consult && typeof meta.aix_consult === "object") (out as Record<string, unknown>).ac = meta.aix_consult as Record<string, unknown>;
  // 読み直しの口に渡した物の短い形（"aix:鍵" / "promise" / "not_aix" / "reread" / "keep"）
  { const rc = meta.aix_recheck as { kind?: string; key?: string | null } | null | undefined; const ans = (meta.aix_consult as { answer?: string } | undefined)?.answer; const v = rc && rc.kind ? (rc.kind === "aix" ? `aix:${rc.key ?? ""}` : rc.kind) : ans === "keep" ? "keep" : null; if (v) (out as Record<string, unknown>).rc = v; }
  // 2026-10-15 追加の調査（brain-deep-check）をかけた番だけ（2回目の呼び出しの割合・変わった率を数える）
  if (meta.deep_check && typeof meta.deep_check === "object") out.dc = meta.deep_check as Record<string, unknown>;
  // 2026-10-22 慣れた事は速く・難しい事はじっくり（BRAIN_FAST_SLOW=on の番だけ・難しさ・戻り道・2回目の割れを数える）
  if (meta.fast_slow && typeof meta.fast_slow === "object") out.fs = meta.fast_slow as Record<string, unknown>;
  // 2026-11-03 版の記録: この判断が出た時のスイッチの組の指紋（中身は brain_switch_versions・BRAIN_DIGEST_VER=off で止める）
  if (digestVerOn(env)) { const fp = switchFingerprint(env); if (fp.n) (out as Record<string, unknown>).ver = { sw: fp.h }; } // 作業員2の設計 §4: ver.sw（他の版 rules・skill・model・ex は作る人が足す） // スイッチが1つも無い環境（テスト）は入れない
  // 2026-11-06 作業員4（弱い所 306）: 2択の印は tw（旧は tc=true で、turn_contract の道の数え digest.tc「n:rXpYaZnW」を上書きしていた）。読む側は tw か旧の tc===true
  // 2026-11-11 作業員4（CONDUCTOR_NEAR_OPINION 既定 on の1週間の見張り）: 入口の意見の1語（"返信/promise_make:30:0.93" / "-"・束の数）。毎朝、意見が出た番の割合とスタッフの一手との当たりを数える
  if (typeof meta.near_opinion === "string" && meta.near_opinion) (out as Record<string, unknown>).nop = meta.near_opinion.slice(0, 60);
  // 2026-12-26 作業員W1（#1789・記録だけ）: nop が "timeout" の番の先に終えた側（noe＝clock 時計／cut・sit・emb・rpc・err 読みが空で返した理由／unk）。nop は変えない＝今の時間切れの数は同じ
  if (typeof meta.near_opinion_end === "string" && meta.near_opinion_end) (out as Record<string, unknown>).noe = meta.near_opinion_end.slice(0, 8);
  if (meta.two_choice_mode === true) (out as Record<string, unknown>).tw = true;
  if (meta.pending_pickup === true) out.pp = true;
  // 2026-12-25 作業員W2（統括役の決め (a)・統括の判断書 v1）: 判断書の短い形（選んだ手・順位・候補・地図／AIX の統括と合うか・駅・場面・開いている約束・本文なし）。毎朝の1行（conductor-decision-load）が読む・記録だけ
  { const cdv = conductorDecisionDigest(meta.conductor_decision); if (cdv) (out as Record<string, unknown>).cdv = cdv; }
  // 2026-12-24 作業員W2（統括役・#1496 の件数の直し）: 初回の守り（guard:first_contact）が ds を上書きする前の出所（印 ds0:<出所> から・記録だけ・ds の形は変えない）。
  //   ds だけで決め打ちを数えると初回の番が隠れた（90日 2番）。数え方は scripts/audit-guard-hidden-source.ts（sourceBeforeGuard）
  { const d0 = ds0FromMarks(meta.material_marks); if (d0) (out as Record<string, unknown>).ds0 = d0; }
  if (typeof meta.checkpoint_stage === "string" && meta.checkpoint_stage.trim()) out.cp = meta.checkpoint_stage.trim().slice(0, 20);
  if (typeof meta.closing_strategy === "string" && meta.closing_strategy.trim()) out.cs = meta.closing_strategy.trim().slice(0, 60);
  // 2026-12-28 作業員W2（台帳 #2025 ②・統括役 12/28 16時台「② の案（digest.aat）: 作ってください」）: AIX を送った直後に続けて送るテンプレの名前（meta.after_aix_template・
  //   40字まで・本文ではない）を aat に。返信＋AIX の当たりの数え（scripts/map-tree-both-hit.ts）が digest->>aat で読む。記録だけ・off は digest が1字も変わらない
  // 2026-12-29 作業員W2（#2025 の済みの線「既定 on」）: 既定 all（名簿と同じ値・本番は表で 12/28 19時台から all）。止める: =off／_STAGE=off／表の off。
  //   名前が入るのは、ほぼ物件を送る AIX の番だけ（試験の録音 12/09〜12/29: OpenAI は property_send 16/18・ほかの AIX の種類 1/52（条件ヒアリング 1）＝null が多いのは正しい形）
  if (typeof meta.after_aix_template === "string" && meta.after_aix_template.trim() && stagedOn("BRAIN_DIGEST_AFTER_AIX_TEMPLATE", env, STAGE_ALL)) (out as Record<string, unknown>).aat = meta.after_aix_template.trim().slice(0, 40);
  // 2026-12-28 作業員W2（台帳 #2025 ③）: 組の表の選び（meta.send_combo・SEND_COMBO_TABLE 既定 shadow）も meta にしか無く次の番で消える＝aat と同じ型。aat の鍵には入らないので
  //   次の手の鍵 cmb（sendComboDigestWordOf・24字まで）に分け、スイッチは aat と同じ（束ねる）。返信＋AIX の当たりの数えが digest->>cmb で読む。記録だけ・off は digest が1字も変わらない（既定 all は aat と同じ 12/29）
  if (meta.send_combo && stagedOn("BRAIN_DIGEST_AFTER_AIX_TEMPLATE", env, STAGE_ALL)) { const cmb = sendComboDigestWordOf(meta.send_combo); if (cmb) (out as Record<string, unknown>).cmb = cmb; }
  // 2026-10-28 作業員5: ブレインの今の状況（turn_contract.situation）は記録に残っていなかった＝AIX の文の試験（exam-aix-text --snap）で
  //   その番の状況を写せず、AIX_CONTRACT_SITUATION を測れなかった。80字だけ残す（記録だけ・判断は変えない）。入れる BRAIN_DIGEST_SITUATION=on（既定 off）
  if (brainDigestSituationOn(env)) {
    const sit = (meta.turn_contract as { situation?: unknown } | null | undefined)?.situation;
    if (typeof sit === "string" && sit.trim()) out.st = Array.from(sit.trim()).slice(0, 80).join("");
  }
  // 2026-11-11 作業員14（KB 5cb0dd4c）: 番ごとの「何の事か」の読み（turn_contract の about・property → ta／latent_intent → li／turn_read → tr）を残す。
  //   今は digest.tc が道の数だけ・cs が締めの方針で、竹内さんの番と対象・意図の当たりを測れなかった。記録だけ（判断は変えない）。TURN_READ=log|on（既定 off）
  Object.assign(out as Record<string, unknown>, turnReadDigestExtra(meta, env));
  // 2026-11-15 作業員L（統括の土台①）: 判断の根拠のメモ（shadow の judge_basis_rec か on の judge_basis）の短い形 jbr。本番で外れの段（読み・選び・深さ・目的・優先・重点・順番）を数える元（scripts/judge-basis-score.ts --prod）
  { const jb = (meta.judge_basis_rec ?? meta.judge_basis) as JudgeBasis | undefined; const d = jb && typeof jb === "object" ? judgeBasisRecDigest(jb) : null; if (d) (out as Record<string, unknown>).jbr = d; }
  // 2026-11-15 作業員L（統括の土台②）: 材料どうしの食い違いの見張り（BRAIN_MATERIAL_CLASH=shadow の番だけ meta.material_clash）の短い形 mcl
  { const mc = materialClashDigest(meta.material_clash); if (mc) (out as Record<string, unknown>).mcl = mc; }
  // 2026-11-18 作業員L: 広げたキャンセルの網だけに当たった番（COMPANY_FACT_CANCEL_WIDE=shadow）
  if (meta.cancel_wide_shadow === true) (out as Record<string, unknown>).cxw = 1;
  // 2026-11-15 作業員L: 今の状況の記録の数（BRAIN_SITUATION_NOW=on の番だけ）
  { const sn = situationNowDigest(meta.situation_now); if (sn) (out as Record<string, unknown>).sn = sn; }
  // 2026-11-21 作業員L: 読んだ学びの id（ls）と同じ型の外れの印（lsm）（CONDUCTOR_LESSONS）
  { const cl = meta.conductor_lessons as { ids?: string[]; mark?: string[] } | undefined; if (cl?.ids?.length) (out as Record<string, unknown>).ls = cl.ids.join(","); if (cl?.mark?.length) (out as Record<string, unknown>).lsm = cl.mark.join(","); }
  // 2026-11-23 作業員R（#608）: 番ごとの申込までの地図の駅（ar＝"node|branch|substate|網の版"・既定 on・ROUTE_DIGEST=off で止める・記録だけ）。次の番のブレインは名前の決まった欄しか読まない＝材料に戻らない
  if (routeDigestOn(env)) { const ar = routeDigestOf(meta, env); if (ar) (out as Record<string, unknown>).ar = ar; }
  // 2026-11-23 作業員N2（台帳 #566・連携の地図 next.ledger の分母）: 行動台帳の行の数（meta.action_ledger_counts＝action-ledger-digest の1語）を ld に。記録だけ・形の違う物は入れない
  if (parseActionLedgerDigest(meta.action_ledger_counts)) (out as Record<string, unknown>).ld = String(meta.action_ledger_counts).trim();
  // 2026-11-23 作業員L（台帳 #659）: 統括の材料に渡した期日超えの約束の数・種類・その番の一手が果たす一手か（op・記録だけ・止める OVERDUE_PROMISES_DIGEST=off）
  // 2026-11-25 作業員L（#664 の④・統括に渡ったかの印）: 鍵を op → odp に。op は返信の書き出し（brain-layers.toFreshDigest の reply_opener）と同じ鍵で、
  //   期日超えの約束のある番は書き出しの記録を上書きしていた（7日で 1番）。記録だけ・判断は変えない。読む側（parseOverduePromisesDigest）は odp と前の op の形の両方を読む
  if (overduePromisesDigestOn(env)) { const odp = overduePromisesDigest(meta.overdue_promises); if (odp) (out as Record<string, unknown>).odp = odp; }
  // 2026-11-25 作業員L（#664 ④・OVERDUE_NOW_CLOCK=shadow）: 渡した数と本当の今の数（odn＝"渡した|今|差の時間"・記録だけ）
  { const odn = overdueNowDigest(meta.overdue_now); if (odn) (out as Record<string, unknown>).odn = odn; }
  // 2026-12-10 作業員F（竹内さん「それでおねがい」）: 確認の札（ck＝"状態|要件|約束からの時間|閉じた証拠"・記録だけ・check-tag.ts）
  { const ck = checkTagDigestStr(meta.check_tag); if (ck) (out as Record<string, unknown>).ck = ck; }
  return out;
}

/** digest にブレインの今の状況（turn_contract.situation・80字）を残すか（既定 off・BRAIN_DIGEST_SITUATION=on） */
export function brainDigestSituationOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-11-27 作業員A（竹内さんの決め 11/27・段階で読む形へ移す2本目）: 今の読み（!== "off"＝既定 on）と同じ答えを段階で読む
  return stagedOn("BRAIN_DIGEST_SITUATION", env, STAGE_ALL);
}
