// app/lib/two-stage-keep-brain-aix.ts — 2段の約束（B21 resolveTwoStageOrDirect）が、ブレインが同じ出力で選んだ AIX を返信（約束）に書き換える番を、
//   ブレインの AIX のままにして、2段の判断は材料（demoted_overrides・ログ）に下げる（純関数・DB/LLM なし）
//
// 2026-12-11 作業員F（統括役 01:11・竹内さん「ブレイン基準で連携して判断していくように」・KB【決定】昔の取り決めを見つけて外す）:
//   30日の当て（scripts/audit-two-stage-brain-aix.ts・ブレインの判断 1384・対象 253番）:
//     直る（スタッフがブレインと同じ AIX）67・悪くなる（スタッフは約束の返信）51・手打ちの中身 26・別の AIX 8・一手なし 101。
//     read-to-use ⑥ の「43番中外れ39」は手打ちの返信を数えに入れていなかった（actual_at は AIX を押した時だけ）＝全部の下げは誤りが多い。
//   2段の種類ごと: pickup_unless_ack 直る34・悪くなる34／brought_both 25・16／brought_estimate 5・1／check_question 2・0／pickup 1・0／check 0・0。
//   → 全部は下げない。下げてよい種類を名簿（TWO_STAGE_KEEP_BRAIN_AIX_KINDS・既定は悪くなるが0の check_question・pickup）で絞る。試験で広げる。
//   守り: 初回の挨拶の番（guard:first_contact・B22）・申込の後は下げない。ブレイン自身の AIX（llmOwnAix）と最終の AIX が同じ時だけ。
//   スイッチ TWO_STAGE_KEEP_BRAIN_AIX（段階で読む・既定 off）
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { addDemoted, type DemotedOverride } from "./override-demote";

type Env = Record<string, string | undefined>;
export const twoStageKeepBrainAixOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("TWO_STAGE_KEEP_BRAIN_AIX", env, STAGE_OFF);
/** 下げてよい2段の種類（30日で悪くなる番が0の種類）。env TWO_STAGE_KEEP_BRAIN_AIX_KINDS=a,b で上書き（試験で広げる） */
export const KEEP_BRAIN_AIX_KINDS_DEFAULT: readonly string[] = ["check_question", "pickup"];
export function keepBrainAixKinds(env: Env = typeof process !== "undefined" ? process.env : {}): string[] {
  const raw = (env.TWO_STAGE_KEEP_BRAIN_AIX_KINDS ?? "").trim();
  return raw ? raw.split(",").map((x) => x.trim()).filter(Boolean) : [...KEEP_BRAIN_AIX_KINDS_DEFAULT];
}
// 2026-12-11 作業員F（統括役 04:20・B21 の「直る34番」の目読み）: 「直る」の数え直し（scripts/audit-two-stage-brain-aix.ts の「線」）。
//   pickup_unless_ack の「直る」34番のうち14番は、スタッフが先に約束の文を打ってから AIX（今の決まりどおり・約束→AIX）。すぐ AIX は20番。
//   線＝番の直前のこちらの文がピックアップの約束（6時間以内）で、その後にお客様の発言が無い（会話の最後がこちらの約束）:
//     約束が最後: すぐ AIX 11・約束 0・約束→AIX 0・一手なし 36（＝悪くなる0）
//     約束の後にお客様が条件を足した・変えた: すぐ AIX 3・約束 12・約束→AIX 2（→約束が先＝今の決まり・KB cf241dbd・No.42(c)）
//     約束なし: すぐ AIX 6・約束 22・約束→AIX 12（→約束が先）
//   → 「約束が最後」の番だけ、ブレインの物件の AIX を約束に書き換えない（約束はもう送ってある・次は物件を送る番）。スイッチ TWO_STAGE_KEEP_AIX_AFTER_PROMISE（既定 off）
export const twoStageKeepAixAfterPromiseOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("TWO_STAGE_KEEP_AIX_AFTER_PROMISE", env, STAGE_OFF);
/** 「約束が最後」で下げてよい種類（30日で約束が最後の番に悪くなるが0）。brought_both は約束が最後の番が0件のため入れない */
export const KEEP_AIX_AFTER_PROMISE_KINDS: readonly string[] = ["pickup_unless_ack"];
export const PICKUP_PROMISE_RE = /ピックアップ(?:して|させて)|お送りさせて頂きます|確認(?:させて頂きます|出来次第|でき次第|しご連絡)|出次第|お調べ/;
type Msg = { sender: string; text: string | null; created_at: string; is_aix_generated?: boolean | null };
/** 会話の最後（画像・空を除く）がこちらの手打ちのピックアップの約束で、その後にお客様の発言が無く、6時間以内か（messages は新しい順） */
export function promiseIsLast(messagesNewestFirst: readonly Msg[] | null | undefined, nowMs: number = Date.now()): boolean {
  for (const m of messagesNewestFirst ?? []) {
    const tx = String(m.text ?? "").trim();
    if (m.sender === "customer") return false;
    if (!tx || /^\[(?:画像|動画|スタンプ|ファイル)\]/.test(tx)) continue;
    if (m.is_aix_generated) return false;
    return PICKUP_PROMISE_RE.test(tx) && nowMs - Date.parse(m.created_at) < 6 * 3600_000;
  }
  return false;
}

/** 2段の出所（rule:two_stage_promise(<kind>)…）の種類 */
export function twoStageKindOf(source: string | null | undefined): string | null {
  return String(source ?? "").match(/two_stage_promise\(([a-z_]+)\)/)?.[1] ?? null;
}

/**
 * 2段の約束を当てるか（当てる＝verdict をそのまま返す／ブレインの AIX のまま＝null を返し、材料に下げた記録を list に足す）。
 * brain-core の「if (twoStage) { … finalAix = null …」の条件で使う（既存の行の条件だけ・行は足さない）。
 */
export function twoStageUnlessBrainAix<V extends { source: string }>(i: {
  twoStage: V; llmOwnAix: string | null; finalAix: string | null; decisionSource: string | null; firstContact?: boolean; postApply?: boolean;
  demoted: DemotedOverride[]; marks?: Record<string, number>; conversationId?: string | null; env?: Env;
  /** 会話（新しい順）。渡された時だけ「約束が最後」（TWO_STAGE_KEEP_AIX_AFTER_PROMISE）を見る */
  messagesNewestFirst?: readonly Msg[] | null; nowMs?: number;
}): V | null {
  const byKind = twoStageKeepBrainAixOn(i.env), afterPromise = twoStageKeepAixAfterPromiseOn(i.env);
  if ((!byKind && !afterPromise) || !i.llmOwnAix || !i.finalAix || i.llmOwnAix !== i.finalAix) return i.twoStage;
  if (i.firstContact || i.postApply || /first_contact/.test(`${i.decisionSource ?? ""} ${i.twoStage.source}`)) return i.twoStage;
  const kind = twoStageKindOf(i.twoStage.source);
  if (!kind) return i.twoStage;
  const viaKind = byKind && keepBrainAixKinds(i.env).includes(kind);
  const viaPromise = !viaKind && afterPromise && KEEP_AIX_AFTER_PROMISE_KINDS.includes(kind) && promiseIsLast(i.messagesNewestFirst, i.nowMs);
  if (!viaKind && !viaPromise) return i.twoStage;
  addDemoted(i.demoted, { family: "two_stage_promise", src: `${i.twoStage.source}(${viaPromise ? "after_promise" : "brain_aix"})`, would: "promise", brain: i.finalAix });
  if (i.marks) i.marks[viaPromise ? "two_stage_keep_aix_after_promise" : "two_stage_keep_brain_aix"] = 1;
  console.log(JSON.stringify({ tag: "brain:two-stage-keep-brain-aix", conversationId: i.conversationId ?? null, src: i.twoStage.source, aix: i.finalAix, via: viaPromise ? "after_promise" : "kind" }));
  return null;
}
