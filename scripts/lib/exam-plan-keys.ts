// scripts/lib/exam-plan-keys.ts — 試験の答案（scripts/brain-exam/results/<label>.jsonl の brain）に残すブレインの欄の一覧と planOf（純関数・作業員22・2026-11-13 に brain-exam.ts から移した）
//
// 新しいブレインの欄を試験で数える時はここに足す（足さないと答案に残らず、物差しが0件になる）。
// 2026-11-13 作業員22: 統括の記録の5つ（conductor_allocation・check_order・check_order_type・conductor_brief・judge_next）を足した
//   （w22-alloc-shadow8 で CONDUCTOR_ALLOCATION・CHECK_ORDER_TABLE を shadow にしたのに、答案に配分と型が1つも残らなかった）。
// テスト: scripts/test-exam-plan-keys.ts
export const PLAN_KEYS = ["current_property", "reply_mode", "action", "check_pattern", "alt_actions", "two_stage", "first_contact_pickup", "reply_direction", "key_topics", "avoid_topics", "customer_questions", "next_steps", "reply_opener", "far_move_in", "appeal_timing", "hesitancy_pattern", "customer_concern", "turn_contract", "asks", "request_ledger",
  // 2026-10-28 2択（採点の brainPathCode が読む・保存した行から採点し直す時に落ちていた）
  "two_choice_mode", "two_choice_aix", "two_choice_check_pattern", "two_choice_reply_kind", "two_choice_preferred", // 11/12 作業員7: 先の側（EXAM_TWO_CHOICE_PREFERRED の採点）
  // 2026-11-03 統括の土台（作業員2）: 通しの試験 scripts/exam-handoff.ts が読む欄（どれも既定 off の時は無い）
  "need", "plan_ahead", "three_layer", "main_point", "flow_signals", "material_conflicts", "conductor_roles", "recheck_digest", "aix_recheck", "aix_desk", "decisions_1103",
  // 2026-11-10 作業員7: 送る物の並び（TWO_MESSAGE_SEQUENCE）。旧は答案に残しておらず seq-dig の10本で並びを1つも数えられなかった（scripts/lib/send-seq-score.ts が読む）
  "send_sequence", "send_sequence_reply_count",
  // 2026-11-11 作業員14: 一通の読み（TURN_READ=on の turn_read）と気持ち（customer_mindset）。旧は答案に無く、読みが直ったかを試験で数えられなかった
  "turn_read", "customer_mindset", "turn_focus", "turn_topics",
  // 2026-11-12 作業員7: この番の目的・中期の狙い・仕込み・先読みの深さ（BRAIN_TURN_AIMS）
  "turn_aims",
  // 2026-11-12 作業員10（案A・BRAIN_SEVEN_FIELDS）: 竹内さんの7つの欄・潜在の4欄（文の統括の物差し scripts/audit-compose-understanding.ts が答案から読む）
  "seven_read", "latent_read",
  // 2026-11-12 作業員17（BRAIN_JUDGE_BASIS）: 判断の根拠のメモ（scripts/judge-basis-score.ts が読む）。conductor_focus は judge_basis が無い答案でも重点を数える元
  "judge_basis", "conductor_focus",
  // 2026-11-13 作業員22: 統括の記録（配分 CONDUCTOR_ALLOCATION・判断の順番の型 CHECK_ORDER_TABLE・統括の指示書 CONDUCTOR_BRIEF・判断の根拠の次の行き先 BRAIN_JUDGE_BASIS_NEXT）。
  //   scripts/allocation-score.ts・judge-basis-score.ts が答案から読む（どれも既定 off の時は無い＝答案は今と同じ）
  "conductor_allocation", "check_order", "check_order_type", "conductor_brief", "judge_next",
  // 2026-11-12 作業員10: 潜在の外れの束で、答案に送ってきた動機・気持ち・今の番と後の番 等が無く、文の統括への受け渡しを測れなかった（brain-exam.ts から移した時に抜けていた分）
  "latent_intent", "customer_emotion", "now_vs_later", "info_kind", "our_send_uptake",
  // 2026-11-13 作業員22: 決めた事が書き手まで届いたか（DELIVERY_CHECK=shadow）。欄ごと・下の欄ごとの届きを答案に残す
  "delivery_check", "material_on_hand", "material_missing",
  // 2026-11-15 作業員L: 判断の根拠のメモの記録だけの形（BRAIN_JUDGE_BASIS=shadow）・材料どうしの食い違いの見張り（BRAIN_MATERIAL_CLASH=shadow）
  "judge_basis_rec", "material_clash",
  // 2026-11-15 作業員L: 今の状況の記録（BRAIN_SITUATION_TIMELINE）
  "situation_now",
  // 2026-11-21 作業員L: 材料の1行を足した印（material_marks）
  "material_marks",
  // 2026-11-21 作業員L: 入口の統括が読んだ学び（CONDUCTOR_LESSONS）
  "conductor_lessons",
  // 2026-11-15 作業員M: 要件の帳面（ASK_LEDGER=shadow|on・要件の id・何通目・取りこぼし／重ね／取り違え）と返信と AIX の組（SEND_COMBO_TABLE=shadow）。scripts/ask-ledger-score.ts が答案から読む
  "ask_ledger", "send_combo",
  // 2026-11-19 作業員M: 前の番のまだの要件（ASK_PROGRESS_READ）と統括の next_send のつながり（NEXT_SEND_LINK=shadow）
  "ask_carry", "next_send_link",
  // 2026-11-28 作業員A（統括役の頼み・a-demote-ad で「決め打ちとブレインが一致したのか、ブレインが自分で選んだのか」が答案から見分けられなかった）: 決めた出どころ・下げた上書き（記録だけ）
  "decision_source", "demoted_overrides", "aix_read_src",
  // 2026-12-01 作業員A（CONDUCTOR_ACK_KEEP_FOCUS）: 送れる候補があったか（了承×探す約束の番で重点を読み直すかの分かれ目・竹内さんの決め 11/26）
  "pickup_ready",
  // 2026-12-01 作業員A（D の見つけ）: 竹内さんの考え方の本で引いたカードの id（D の決めと試験の照らしが読む）
  "owner_book_cards",
  // 2026-12-25 作業員W2（統括役の決め (a)・統括の判断書 v1・記録だけ）: 番ごとの1枚（候補 2〜4・選んだ手・出所ごとの勧め・手元の材料）。#1721 当てはめの試験が答案から読む
  "conductor_decision",
  // 2026-12-29 作業員W1（#2064・統括役 12/29 17:56「試験の報告で ② の届く・使う・反映が案ごとに出るように」・18時台「案1 で入口の答えを待った秒（中央と95%）と上限の秒で合流した数」）:
  //   流れの印（meta.flow_marks・digest と同じ短い語）。② の3案の rfs（案|印|② の読みの駅|決まりの駅）・rft（② に足した ms）を答案から数える（scripts/audit-read-step.ts）。無い番は欄なし＝答案は今と同じ
  "flow_marks",
  // 2026-12-31 4時台 作業員W1（#2003 L2 の4段目・BRAIN_ROUTE_FIT 既定 off）: 判断する道の答え（meta.route_fit・段を地図の文に残した番だけ）。夜の数え（向かう道と誘導先・実際の次の駅・札の割合）が答案から読む。
  //   形が違う答え（null）は残らない＝頼んだ番は flow_marks.rfc で数える。無い番は欄なし＝答案は今と同じ
  "route_fit"] as const;
export function planOf(meta: Record<string, unknown> | null): Record<string, unknown> {
  if (!meta) return {};
  const out: Record<string, unknown> = {};
  for (const k of PLAN_KEYS) { const v = meta[k]; if (v !== undefined && v !== null && !(Array.isArray(v) && !v.length) && v !== "") out[k] = v; }
  const ir = intakeReadOf(meta.conductor_intake); if (ir) out.intake_read = ir;
  return out;
}
/**
 * 2026-12-01 作業員A（統括役の決め・統括→ブレインの受け渡し 案2）: 入口の統括の答え（meta.conductor_intake）は本番の meta には残るが、
 *   答案には欄が無く「統括は AIX と読んだのにブレインが返信」の22番で入口のやる事（todos の aix）を1つも数えられなかった。
 *   答案には短い形だけ残す（やる事の種類・重点・迷い・確かさ・場面・時間・答えが無かったか）。記録だけ＝本番の判断は変えない（スイッチ不要）
 */
export function intakeReadOf(ci: unknown): Record<string, unknown> | null {
  if (!ci || typeof ci !== "object") return null;
  const run = ci as { answer?: { scene?: string; todos?: Array<{ kind?: string }>; roles?: string[]; doubt?: { kind?: string; between?: string[] } | null; confidence?: string; focus_read?: { focus?: string } | null } | null; ms?: number };
  const a = run.answer ?? null;
  if (!a) return { answered: false, ms: typeof run.ms === "number" ? run.ms : null };
  return { answered: true, scene: a.scene ?? null, todos: (a.todos ?? []).map((t) => t?.kind).filter(Boolean), says_aix: (a.todos ?? []).some((t) => t?.kind === "aix") || (a.roles ?? []).includes("aix_desk"), focus: a.focus_read?.focus ?? null, doubt: a.doubt ? `${a.doubt.kind ?? ""}:${(a.doubt.between ?? []).join("|")}` : null, confidence: a.confidence ?? null, ms: typeof run.ms === "number" ? run.ms : null };
}
