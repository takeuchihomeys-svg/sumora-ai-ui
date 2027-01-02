// scripts/lib/writer-marks-table.ts — 書き手・2通目・出口の段のスイッチ → 記録だけの印（writerMarks のキー）と試験の道（作業員A・2026-12-01・統括役の決め）
//   ブレインの段の SWITCH_TARGET_MARK（material_marks）と分けて持つ（読む所が違う: brain-exam の row.writerMarks・exam-aix-text の行の writerMarks）。
//   path: draft＝brain-exam --stage=draft（generate-reply を同じ process で）／aix＝scripts/exam-aix-text.ts（aix/action・aix-template-generate）
export type WriterPath = "draft" | "aix";
export const SWITCH_WRITER_MARK: Readonly<Record<string, { mark: string; path: WriterPath; ledger: number }>> = {
  COMPOSE_DROP_DUPLICATES: { mark: "compose_drop_dup", path: "draft", ledger: 16 },
  COMPOSE_REWRITE: { mark: "compose_rewrite", path: "draft", ledger: 50 },
  SCENE_SKILLS: { mark: "scene_skills", path: "draft", ledger: 117 },
  COMPOSE_LEAD_JUDGE_FIRST: { mark: "compose_lead_judge", path: "draft", ledger: 198 },
  COMPOSE_DEST_FROM_BRAIN: { mark: "compose_dest_brain", path: "draft", ledger: 199 },
  BRAIN_COND_OBJECT_GUARD: { mark: "brain_cond_object_guard", path: "draft", ledger: 0 }, // 2026-12-08 作業員L2（3bc32fb5・ブレインの値だけで条件の変更にしない番）
  CLOSER_COMMIT_RULE_FIRST_ONLY: { mark: "closer_first_only", path: "draft", ledger: 206 },
  ASK_PARTS_MIXED_NEEDS_CHECK: { mark: "ask_parts_mixed", path: "draft", ledger: 270 },
  COMPOSE_CLOSING_TABLE: { mark: "compose_closing", path: "draft", ledger: 347 },
  BRIEF_CARRY_TO_WRITER: { mark: "brief_carry", path: "draft", ledger: 595 },
  PENDING_CHECK_ANSWERED_GUARD: { mark: "pending_answered_guard", path: "draft", ledger: 829 },
  WRITER_PRORATED_RENT: { mark: "writer_prorated_rent", path: "draft", ledger: 882 }, // 2026-12-06 作業員A: 日割の1行が書き手に届いた
  SHARED_REF_GUARD_1121: { mark: "shared_ref_guard", path: "draft", ledger: 454 },
  PROMISE_READ_UNIFIED: { mark: "promise_read_unified", path: "draft", ledger: 152 },
  APPEAL_EFFECT_STUCK_LINE: { mark: "appeal_effect_stuck", path: "draft", ledger: 878 },
  HOLD_BRAIN_MOVE_FIRST: { mark: "hold_brain_move_first", path: "draft", ledger: 1460 }, // 2026-12-23 W2（型G・KB 246945a7）: 検討中の4型でブレインの方向（一手あり）を主にした番だけ
  REPLY_NO_UNASKED_MUST_INCLUDE: { mark: "no_unasked_must_include", path: "draft", ledger: 0 }, // 2026-12-24 W2（型A の入口・1ce03414）: 答えるだけの番で条件の型のセルを答えの形に差し替えた番だけ
  ESTIMATE_REPORT_NOT_PROMISE: { mark: "estimate_report_not_promise", path: "draft", ledger: 1474 }, // 2026-12-23 W2（#744・KB 246945a7）: 送った報告だけの塊で門の入力を直した番だけ
  NANISOTSU_BY_END_ROLE: { mark: "nanisotsu_end_role", path: "draft", ledger: 0 }, // 2026-12-24 作業員W1（8ab7558d）: 出口が最後の1行の何卒を足した・外した番
  NANISOTSU_FIRST_ENTRANCE: { mark: "nanisotsu_first_entrance", path: "draft", ledger: 1833 }, // 2026-12-26 作業員W1（b579ad45）: 初回の締めの決めを付けないから付けるに変えた番
  NANISOTSU_END_ROLE_PS_COND: { mark: "nanisotsu_ps_cond", path: "draft", ledger: 2058 }, // 2026-12-29 作業員W1（8a0894d7）: 2回目以降の PS_CONDITION_CHANGE で出口が最後の行に何卒を足した番（外さない）
  ESTIMATE_NEXT_BY_STAGE: { mark: "estimate_next_by_stage", path: "draft", ledger: 0 }, // 2026-12-24 作業員W1（14b7d9af・337c7690）: 見積の後のお礼・前向きな返事の番で次の一手を段で決めた番
  VIEWING_INVITE_AFTER_RESOLVED: { mark: "resolved_viewing_invite", path: "draft", ledger: 0 }, // 2026-12-24 作業員W1（cf7f0c86）: 物件の送付の後の質問だけの番で、締めの行を「迷いが解けた時だけ内覧へ」の条件つきに差し替えた番
  // 2026-12-12 作業員R1（#884・app/lib/writer-part-marks.ts・記録だけ）: 書き手の側の部品で印の無かった物
  BRAIN_COMPOSE_BLUEPRINT: { mark: "compose_blueprint", path: "draft", ledger: 109 },
  COMPOSE_CHECK_COVERAGE: { mark: "compose_checks", path: "draft", ledger: 109 },
  COMPOSE_CHECK_GROUND: { mark: "compose_checks", path: "draft", ledger: 109 },
  COMPOSE_CHECK_READER: { mark: "compose_checks", path: "draft", ledger: 109 },
  COMPOSE_CONDUCTOR: { mark: "compose_conductor", path: "draft", ledger: 884 },
  COMPOSE_SENTENCE_PLAN: { mark: "compose_sentence_plan", path: "draft", ledger: 884 },
  CONTRACT_TERMS_ANSWER: { mark: "writer_contract_terms", path: "draft", ledger: 882 },
  AIX_SECOND_LEAN: { mark: "second_lean", path: "aix", ledger: 38 },
  AIX_SECOND_KNOWLEDGE: { mark: "second_knowledge", path: "aix", ledger: 51 },
  AIX_SECOND_LINK: { mark: "second_link", path: "aix", ledger: 94 },
  AIX_SECOND_REREAD: { mark: "second_reread", path: "aix", ledger: 438 },
  AIX_BRAIN_READ_CARD: { mark: "aix_read_card", path: "aix", ledger: 827 },
  AIX_READ_CARD_FIRST: { mark: "aix_read_card_first", path: "aix", ledger: 827 },
  AIX_READ_CARD_FIRST_RESULT_AIMS: { mark: "aix_card_first_result_aims", path: "aix", ledger: 827 }, // 2026-12-15 作業員W1（#827 c の2）: 1通目の札に確認の結果の表の目的・中期が載った番
  AIX_CM_UNAVAIL_NAME_FIRST: { mark: "aix_cm_unavail_name_first", path: "aix", ledger: 827 }, // 2026-12-16 作業員W1: 会話を合わせる道の物件なかった の冒頭が名前になった番
  ADAPT_NO_PICKUP_PROMISE: { mark: "adapt_no_pickup_promise", path: "aix", ledger: 827 }, // 2026-12-16 作業員W1: 物件確認した の言い直しの指示から約束の例を外した番
  AIX_READ_CARD_FIRST_AIMS_LIVE: { mark: "aix_card_first_aims_live", path: "aix", ledger: 827 }, // 2026-12-15 作業員W1（#827 c）: 1通目の札にその場で作った目的・中期が載った番 // 2026-12-15 作業員W1: 物件確認した の1通目に札が届いた番
  AIX_READ_CARD_AIMS_LIVE: { mark: "aix_card_aims_live", path: "aix", ledger: 796 }, // 2026-12-06 作業員A（#796 案A）: 記録に無い目的・中期をその場で作って札に載せた
  AIX_READ_CARD_NARROW: { mark: "aix_card_narrow", path: "aix", ledger: 796 }, // 2026-12-06 作業員A（#796 案A）: 札を目的・中期・こちら側だけに絞った
  RECOMMEND_SECOND_WISH_NG: { mark: "second_wish_ng", path: "aix", ledger: 138 },
  TWO_MESSAGE_SEND_TEMPLATE: { mark: "two_msg_tpl", path: "aix", ledger: 421 },
  RECOMMEND_APPEAL_POINTS: { mark: "appeal_points", path: "aix", ledger: 140 },
  ESTIMATE_SIP_APPEAL: { mark: "estimate_sip_appeal", path: "aix", ledger: 417 }, // 2026-12-07 作業員C: 持ち込みの見積で刺さり具合を作れた番（決め KB 2d1826e7・既定 off のまま）
  // 2026-12-10 作業員C（#1074・統括役）: ログだけだった AIX の印。本番は aix/action の送った記録 aix_generate_log.conditions_snapshot.writer_marks にも残る（ensureWriterMarks・snapWithWriterMarks）
  AIX_RECOMMEND_ROOMS_JO: { mark: "size_judge", path: "aix", ledger: 1074 },
  AIX_HEARING_KNOWN_TIERS: { mark: "hearing_known_tiers", path: "aix", ledger: 1074 },
  AIX_CHECK_TIERS: { mark: "check_tiers", path: "aix", ledger: 1074 },
  AIX_REC_TIERS_MULTI: { mark: "rec_tiers_multi", path: "aix", ledger: 1074 },
  AIX_REC_TIERS_FROM_LEDGER: { mark: "rec_tiers_ledger", path: "aix", ledger: 1074 },
  AIX_REC_JO_FROM_LEDGER_ONLY: { mark: "rec_jo_removed", path: "aix", ledger: 1074 },
  AIX_SEND_EMPTY_FALLBACK: { mark: "send_empty_fallback", path: "aix", ledger: 1074 },
  AIX_ESTIMATE_IMAGE_ROLE: { mark: "estimate_image_role", path: "aix", ledger: 1074 },
  LISTING_NAME_STRIP: { mark: "listing_name_stripped", path: "aix", ledger: 1074 },
  FC_VERIFY_KEEP_OTHERS: { mark: "fc_verify_keep_others", path: "draft", ledger: 0 }, // 2026-12-24 W1（q800 #23218・KB 246945a7）: 照合の後に残した指摘の数（最終チェックは書き手の段の中）
  NEAR_OPINION_LINE_TO_COMPOSE: { mark: "near_opinion_line", path: "draft", ledger: 1793 },
  // 2027-01-02 作業員W2（#2253 Q4・統括役の決め: 印なしだけが欠けの部品の印・今夜の形（ア）＝部品の中の口）: on の枝の中でだけ付く（off では付かない）
  PROMPT_TIME_WORDS_LEDGER: { mark: "time_words_ledger", path: "draft", ledger: 1317 },
  PROPERTY_REF_ANCHOR_HINT: { mark: "property_ref_anchor_hint", path: "draft", ledger: 1337 },
  REPLY_CONDITION_TIERS: { mark: "reply_condition_tiers", path: "draft", ledger: 1241 },
  SITUATION_WRITER_TIMELINE_PROMISES: { mark: "situation_writer_timeline_promises", path: "draft", ledger: 855 },
  H4_CELL_STRIP: { mark: "h4_cell_strip", path: "draft", ledger: 1514 },
  BRAIN_DIR_FULL: { mark: "brain_dir_full", path: "draft", ledger: 1352 },
  REPLY_HINT_RESPECT_SAID: { mark: "reply_hint_respect_said", path: "draft", ledger: 1098 },
  CONDITION_SHAPE_KEEP_FIRST_ONLY: { mark: "condition_shape_first_only", path: "draft", ledger: 179 },
  PAIR_BRAIN_FIRST: { mark: "pair_brain_first", path: "draft", ledger: 1348 },
  COMPOSE_PHRASE_CATALOG: { mark: "compose_phrase_catalog", path: "draft", ledger: 195 },
  COMPOSE_PLAN_ROWS_V2: { mark: "compose_plan_rows_v2", path: "draft", ledger: 271 }, // 2026-12-26 W1（#1793）: on で近い番の意見の1行が書き手に渡す設計図の注記に載った番だけ（writer-part-marks・記録だけ）
};

/** 2026-12-01 作業員A（AIX の連携の地図の土台②）: AIX の文の書き手が受け取った物の印（スイッチに付かない・記録だけ・exam-aix-text の行の writerMarks）
 *   aix_text_got_brain＝ブレインの判断の注記（古くない時）／aix_text_got_focus＝統括の重点（AIX_SECOND_FOCUS）／aix_text_got_brief＝統括の指示書の地図の欄（AIX_SECOND_DECIDED） */
export const AIX_TEXT_RECEIPT_MARKS = ["aix_text_got_brain", "aix_text_got_focus", "aix_text_got_brief"] as const;
