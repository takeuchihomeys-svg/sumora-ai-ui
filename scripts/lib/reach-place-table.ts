// scripts/lib/reach-place-table.ts — 「AIX の書き手・出口への届き」の土台: 直しごとに本番で印が残る場所の表（2026-12-07 作業員D・統括役の頼み・コードを読んで作った・DB/LLM なし）
//
// 対象: MARK_EXEMPT のうち理由が「AIX」「出口（」で始まる直し（ブレインの届きの分母から外したが、本番の質に効く物）＋出口の守り SHARED_REF_GUARD_1121（理由が「返信の文の置き換え」・書き手の後の出口）
// 列: スイッチ・効く所（aix_writer＝AIX の書き手の材料と文／final_check／auto_gate＝自動送信の関所／reply_exit＝返信の書き手の後の出口／
//     brain_route＝ブレインの道の出口＝決めの後で返信か AIX か・AIX の細目を変える所（2026-12-25 W1 で足した・前の4つでは表せなかった））・
//     本番で印が残る場所（db＝DB の欄に残る／log＝Vercel のログの印だけ＝残る日数が短く数えるには取り込みが要る／none＝無し）・その中身・無い時に足す場所の案
// 読み方（2026-12-07 時点・main 222cf0594 の写し）: スイッチを読む関数から呼び出し元までたどり、console.log の tag・conditions_snapshot の欄・insert の欄を見た。
//   log の印は今は DB に残らない＝同じ3段（持つ・使う・反映）で毎朝数えるには、ログの印を DB（例: aix_usage_logs の meta か送った記録の conditions_snapshot）へ写す所が要る（それが次の一手）
export type ReachPlaceKind = "db" | "log" | "none";
export type ReachWhere = "aix_writer" | "final_check" | "auto_gate" | "reply_exit" | "brain_route";
export type ReachPlace = { sw: string; where: ReachWhere; kind: ReachPlaceKind; place: string; addAt: string | null; owner: string };

export const REACH_PLACES: readonly ReachPlace[] = [
  // ─ AIX の書き手（物件ピックアップした・オススメの材料の1行。送った記録 property_pickups.conditions_snapshot に字数が残る）
  { sw: "AIX_PICKUP_COND_WORDS", where: "aix_writer", kind: "db", place: "conditions_snapshot.condition_tiers_reason.words（字数・lib/pickup-tiers-reason.ts）", addAt: null, owner: "作業員A" },
  { sw: "PREF_MAP_AIX_PICKUP", where: "aix_writer", kind: "db", place: "conditions_snapshot.pref_map_pickup（字数・lib/pickup-tiers-reason.ts）", addAt: null, owner: "作業員C" }, // 2026-12-09
  { sw: "AIX_PICKUP_AREA_ANCHOR", where: "aix_writer", kind: "db", place: "conditions_snapshot.condition_tiers_reason.anchor（字数）", addAt: null, owner: "作業員A" },
  { sw: "AIX_PICKUP_AREA_EXTRA_REASON", where: "aix_writer", kind: "db", place: "conditions_snapshot.condition_tiers_reason.extra（字数）", addAt: null, owner: "作業員A" },
  { sw: "AIX_TIER_FIT_LINE", where: "aix_writer", kind: "db", place: "conditions_snapshot.condition_tiers_reason.fit（字数）＋ログ aix:recommend-size-judge の fit", addAt: null, owner: "作業員A" },
  { sw: "AIX_PROPERTY_FACTS_LEDGER", where: "aix_writer", kind: "db", place: "conditions_snapshot.ledger_facts（lib/property-facts-line.ts）", addAt: null, owner: "作業員A" },
  { sw: "AIX_TIERS_INTENDED_LAYOUTS", where: "aix_writer", kind: "db", place: "conditions_snapshot.condition_tiers_layouts_src.intended（出所ごとの数・欄 _extra は両方の合計）", addAt: "2026-12-10 作業員C（#1074）で入れた", owner: "作業員A" },
  { sw: "AIX_TIERS_IMAGE_LAYOUTS", where: "aix_writer", kind: "db", place: "conditions_snapshot.condition_tiers_layouts_src.image（出所ごとの数・欄 _extra は両方の合計）", addAt: "2026-12-10 作業員C（#1074）で入れた", owner: "作業員A" },
  // ─ AIX の書き手（ログの印だけ）
  { sw: "AIX_RECOMMEND_ROOMS_JO", where: "aix_writer", kind: "db", place: "aix_generate_log.conditions_snapshot.writer_marks.size_judge（ログ aix:… も今まで通り）", addAt: "2026-12-10 作業員C（#1074）で入れた", owner: "作業員A" },
  { sw: "AIX_HEARING_KNOWN_TIERS", where: "aix_writer", kind: "db", place: "aix_generate_log.conditions_snapshot.writer_marks.hearing_known_tiers（ログ aix:… も今まで通り）", addAt: "2026-12-10 作業員C（#1074）で入れた", owner: "作業員A" },
  { sw: "AIX_CHECK_TIERS", where: "aix_writer", kind: "db", place: "aix_generate_log.conditions_snapshot.writer_marks.check_tiers（ログ aix:… も今まで通り）", addAt: "2026-12-10 作業員C（#1074）で入れた", owner: "作業員A" },
  { sw: "AIX_REC_TIERS_MULTI", where: "aix_writer", kind: "db", place: "aix_generate_log.conditions_snapshot.writer_marks.rec_tiers_multi（ログ aix:… も今まで通り）", addAt: "2026-12-10 作業員C（#1074）で入れた", owner: "作業員A" },
  { sw: "AIX_REC_TIERS_FROM_LEDGER", where: "aix_writer", kind: "db", place: "aix_generate_log.conditions_snapshot.writer_marks.rec_tiers_ledger（ログ aix:… も今まで通り）", addAt: "2026-12-10 作業員C（#1074）で入れた", owner: "作業員A" },
  { sw: "AIX_REC_JO_FROM_LEDGER_ONLY", where: "aix_writer", kind: "db", place: "aix_generate_log.conditions_snapshot.rec_jo（removed・前からある）＋aix_generate_log.conditions_snapshot.writer_marks.rec_jo_removed", addAt: "2026-12-10 作業員C（#1074）で入れた", owner: "作業員A" },
  { sw: "AIX_SEND_EMPTY_FALLBACK", where: "aix_writer", kind: "db", place: "aix_generate_log.conditions_snapshot.writer_marks.send_empty_fallback（ログ aix:… も今まで通り）", addAt: "2026-12-10 作業員C（#1074）で入れた", owner: "作業員A" },
  { sw: "AIX_ESTIMATE_IMAGE_ROLE", where: "aix_writer", kind: "db", place: "aix_generate_log.conditions_snapshot.writer_marks.estimate_image_role（ログ aix:… も今まで通り）", addAt: "2026-12-10 作業員C（#1074）で入れた", owner: "作業員A" },
  { sw: "LISTING_NAME_STRIP", where: "aix_writer", kind: "db", place: "aix_generate_log.conditions_snapshot.writer_marks.listing_name_stripped（ログ aix:… も今まで通り）", addAt: "2026-12-10 作業員C（#1074）で入れた", owner: "作業員A" },
  // 2026-12-08 作業員L2（束 all3 の比べで main の CHECK_NAME_FILL（MARK_EXEMPT・理由に「AIX」）が表に無く抜けと出た）: 物件確認した の物件名の先入れ
  { sw: "CHECK_NAME_FILL", where: "aix_writer", kind: "db", place: "aix_usage_logs.prefill.check_name_fill（埋めた番だけ・source customer_shared）", addAt: "2026-12-10 作業員C（#1074）で入れた", owner: "作業員C" },
  // ─ AIX の書き手（DB の記録・訴求）
  { sw: "APPEAL_RECORD", where: "aix_writer", kind: "db", place: "aix_generate_log.appeal_record（app/api/aix-template-generate・shadow）", addAt: null, owner: "作業員A" },
  { sw: "APPEAL_PLAN_READ", where: "aix_writer", kind: "db", place: "aix_generate_log の appeal_plan_check・appeal_judge の欄", addAt: null, owner: "作業員A" },
  // ─ AIX の書き手（印が無い）
  { sw: "AIX_PROPERTY_FACTS_LINE", where: "aix_writer", kind: "none", place: "無し（lib/recommend-appeal-points-server.ts で行を足すだけ）", addAt: "送った記録の conditions_snapshot に property_facts_line の字数", owner: "作業員A" },
  { sw: "AIX_PROPERTY_FACTS_IMAGE", where: "aix_writer", kind: "none", place: "無し（lib/property-facts-line.ts で画像の設備を足すだけ）", addAt: "同じ conditions_snapshot に property_facts_image の数", owner: "作業員A" },
  { sw: "AIX_EXAMPLE_NAME_MASK", where: "aix_writer", kind: "none", place: "無し（lib/example-name-mask.ts で伏せるだけ）", addAt: "aix_generate_log に example_masked の数", owner: "作業員A" },
  { sw: "AIX_GREETING_COND_THANKS", where: "aix_writer", kind: "none", place: "無し（lib/daily-greeting.ts の挨拶の決めだけ）", addAt: "aix_usage_logs の meta に greeting_skipped", owner: "作業員D" },
  { sw: "AIX_CHECK_DIRECT_NOW", where: "brain_route", kind: "none", place: "無し（lib/aix-check-direct.ts で aix-reply-set の場面の行の timing を now にするだけ・理由が「場面の行」で始まり前の数え方で漏れた）", addAt: "aix-reply-set の行を使った AIX の記録（aix_usage_logs の meta）に check_direct", owner: "作業員A" },
  { sw: "AIX_EDIT_COUNT_RECOMMENDATION", where: "aix_writer", kind: "none", place: "無し（/api/ai-template-candidates の数えだけ・返り値の中）", addAt: "ai_template_candidates の行に edit_count を残す", owner: "作業員A" },
  // ─ 出口
  { sw: "FC_BLUEPRINT_MARK", where: "final_check", kind: "db", place: "line_watch_turns.materials.reply.blueprint（logWatchMaterial が conversationId をログから拾って書く・前からある）。0件なのは COMPOSE_PLAN_ROWS_V2 が off で rowsV2 が空＝段が走らないため", addAt: "入れ物は前からある（届くのは COMPOSE_PLAN_ROWS_V2 を上げた時）", owner: "統括役" },
  { sw: "MGMT_NIGHT_FC_TOMORROW", where: "final_check", kind: "none", place: "無し（lib/final-check.ts の文の決めだけ）", addAt: "final-check の直しの記録（fixes）に mgmt_night_tomorrow", owner: "作業員L" },
  { sw: "AUTO_GATE_REQUIRE_FC_STATE", where: "auto_gate", kind: "db", place: "line_watch_turns.materials.reply.auto_gate_skip（final_check_unknown で止めた番だけ）。AUTO_GATE_FINAL_CHECK が既定 on の間は状態が必ず入る＝この止めは出ない（予備の守り）", addAt: "2026-12-10 作業員C（#1074）で入れた", owner: "作業員L" },
  { sw: "SHARED_REF_GUARD_1121", where: "reply_exit", kind: "none", place: "無し（lib/shared-property-ref.ts の置き換えの止めだけ）", addAt: "generate-reply の下書きの marks に shared_ref_guard", owner: "作業員D" },
  // 2026-12-25 W1（統括役の頼み・main で落ちていた試験の抜け）: 12/09〜12/24 に MARK_EXEMPT へ入った8本のうち、本番の文か道を変える5本。
  //   残りの3本（条件の書き込みの関所・条件の読み・内覧の台帳）は文も出口も変えないので REACH_PLACE_NOT_TARGET へ。場所はコードを読み、本番の DB に欄があるかを読んで確かめた
  { sw: "REPLY_BREAKS_BY_LENGTH", where: "reply_exit", kind: "db", place: "ai_reply_examples.reply_context_snapshot.postprocess.exitEdits の exit=breaksByLength（送った番だけ・why に変えた所・lib/exit-edits.ts）", addAt: null, owner: "作業員W1" },
  // ─ ブレインの道の出口（決めの後で返信か AIX か・AIX の細目を変える。印は判断の記録 brain_decision_logs に残る物が多い）
  //   AIX_CHECK_DIRECT_NOW（上の行）も同じ所（場面の行の timing を now にする＝道を変える）。12/07 には入れ物が無く AIX の書き手に入れていた
  { sw: "BROUGHT_ESTIMATE_KEEP_PROMISE", where: "brain_route", kind: "db", place: "brain_decision_logs.decision_source の +two_choice_narrow(brought_estimate_promise)（持ち込みの番は rule:two_stage_promise(brought_estimate) が前に並ぶ。ESTIMATE_PROMISE_FIRST の番にも同じ字が付く＝前の字で分ける・lib/two-choice.ts）", addAt: null, owner: "作業員R2" },
  { sw: "DOC_FACT_AIX", where: "brain_route", kind: "db", place: "brain_decision_logs.decision_source の +doc_fact_aix（lib/check-source.ts の DOC_FACT_AIX_MARK）", addAt: null, owner: "W2" },
  { sw: "MGMT_FACT_CHECK_DIRECT", where: "brain_route", kind: "db", place: "brain_decision_logs.digest.mtk の company_fact:mgmt_fact_check_direct（会社の事実が材料に出た番・lib/company-facts.ts）。場面の行を timing now にした印（lib/aix-check-direct.ts の checkDirectRow）は無い", addAt: "aix-reply-set の行を使った AIX の記録（aix_usage_logs の meta）に check_direct（AIX_CHECK_DIRECT_NOW と同じ所）", owner: "作業員R2" },
  { sw: "CHECK_SOURCE_AXIS", where: "brain_route", kind: "log", place: "Vercel のログ brain:check-pattern の source（axis／axis_undecided）だけ（brain_decision_logs.suggested_check_pattern は使った細目だけ＝出所の軸で変えたかは分からない・lib/brain-check-pattern.ts）", addAt: "brain_decision_logs.digest に check_src（axis／axis_undecided）", owner: "W2" },
];

export const WHERE_JA: Record<ReachWhere, string> = { aix_writer: "AIX の書き手", final_check: "final-check", auto_gate: "自動送信の関所", reply_exit: "返信の書き手の後の出口", brain_route: "ブレインの道の出口" };
export const reachPlaceOf = (sw: string): ReachPlace | null => REACH_PLACES.find((r) => r.sw === sw) ?? null;
/** 印が無い（none）物＝台帳の「連携: 印が無い」に足す候補（持ち主ごと） */
export function noPlaceByOwner(rows: readonly ReachPlace[] = REACH_PLACES): Map<string, ReachPlace[]> {
  const m = new Map<string, ReachPlace[]>();
  for (const r of rows) if (r.kind === "none") m.set(r.owner, [...(m.get(r.owner) ?? []), r]);
  return m;
}
/** 理由に AIX・出口・関所・final-check・書き手の字があるが、AIX の書き手・出口ではない直し（理由つき）。新しい直しはこの表か REACH_PLACES のどちらかに必ず入れる */
export const REACH_PLACE_NOT_TARGET: Readonly<Record<string, string>> = {
  CONDITION_TIERS_SITES: "拡張に返す API の出口（物件検索の道具・AIX の文ではない）",
  ASK_PROGRESS: "台帳だけ（送信・AIX の記録の時に頼み事の進みを書く・文は変えない）",
  AIX_ITEM_CLOSE_STRICT: "台帳だけ（AIX の項目を閉じる決まり・文は変えない）",
  WATCH_AIX_RECORD_V2: "見張りの読み（本番の文は変えない）",
  WATCH_WRITER_DEVICE_FIRST: "見張りの読み（本番の文は変えない）",
  AIX_SHOULD_BE_HAND_V2: "見張りの網（本番の文は変えない）",
  // 2026-12-25 W1: 理由に「関所」「AIX」「書き手」の字があるが、AIX の書き手・出口・道ではない3本
  PREF_MAP_ARBITER_PATHS: "条件の書き込みの関所（Webhook がお客様の条件を書く道・AIX の文と出口ではない・確かめは30日の再生 audit-pref-map-a --target=arbiter と見張り watch-pref-map-a）",
  CONDITION_RENT_NO_MAN: "条件の読み（共通の読み・理由の「書き手」は条件の書き込みの事・AIX の文と出口ではない・効きは30日の監査）",
  VIEWING_LAPSE_DONE_CHECK: "台帳だけ（内覧の予定の done／lapsed の決め・文は変えない・AIX は手がかりに読むだけ・効きは viewing_history の done／lapsed の数）",
  // 2027-01-02 W1: 理由に「AIX」の字（「AIX は変えない」）があるが、台帳の柱の列の並べだけの1本（#2242・pillar-rank-run.ts）
  IMPORTANCE_FLOOR: "台帳だけ（柱の列の並べ＝竹内さんが答えた問いが指す行を床の帯へ・ブレインの材料・文・AIX の出口は変えない・効きは3時間ごとの流れの点検 --ledger の並べ）",
};
/** 表の抜け（純関数）: 理由の頭ではなく理由の中の字で拾う（2026-12-07 統括役: 頭だけ見ると「場面の行（…AIX の推し…）」の AIX_CHECK_DIRECT_NOW を見逃した）。
 *  拾った直しが REACH_PLACES にも REACH_PLACE_NOT_TARGET にも無ければ抜け。逆に表の行が MARK_EXEMPT に無い物も抜け（off に戻った等） */
export function reachPlaceGaps(exempt: Readonly<Record<string, string>>, rows: readonly ReachPlace[] = REACH_PLACES, notTarget: Readonly<Record<string, string>> = REACH_PLACE_NOT_TARGET): string[] {
  const inT = new Set(rows.map((r) => r.sw));
  const miss = Object.entries(exempt).filter(([k, v]) => /AIX|出口|関所|final-check|書き手/.test(v) && !inT.has(k) && !notTarget[k]).map(([k]) => k);
  const stale = rows.filter((r) => !exempt[r.sw]).map((r) => `${r.sw}（MARK_EXEMPT に無い）`);
  // 2026-12-25 W1: 外す名簿も同じ形で古くなる（MARK_EXEMPT から消えたのに名簿に残る）・表と名簿の両方に入れた物は、どちらが正しいか決まっていない
  const staleNt = Object.keys(notTarget).filter((k) => !exempt[k]).map((k) => `${k}（REACH_PLACE_NOT_TARGET にあるが MARK_EXEMPT に無い）`);
  const both = Object.keys(notTarget).filter((k) => inT.has(k)).map((k) => `${k}（表と REACH_PLACE_NOT_TARGET の両方にある）`);
  return [...miss, ...stale, ...staleNt, ...both];
}
