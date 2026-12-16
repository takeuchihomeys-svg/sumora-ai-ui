// scripts/lib/exam-switch-reach.ts — 試験の組で、on にしたスイッチの材料が1問でも立ったかを出す（純関数・LLM なし・DB なし）
//
// 2026-11-23 作業員A（台帳 #648・統括役の決め）: 昨夜の ess-1122r-pickupwhy-p1/p2（PICKUP_WHY_TO_BRAIN・SIP_JUDGE）は9問とも
//   写しに送った資料の読み（sent_image_properties）が0行で、SIP_JUDGE は1度も効いていなかったのに「試験で確かめた」事になっていた。
//   結果に材料の印が無い・材料0の問題しか無い組を、試験の結果ごとに出す。
// 対応表 SWITCH_REACH: スイッチ → 効いた印（brain.material_marks の欄）・要る材料（試験の写しで入れた台帳の表＝ledger.inserted）。
//   印がまだ無いスイッチ・指示文が全問に入るスイッチは「確かめられない」と出す（答えの比べでしか見られない）。
export type SwitchReachDef = {
  /** brain.material_marks の欄（1問でも >0 なら効いた） */
  mark?: string;
  /** その印が入ったコミット（試験の HEAD がこれを含まない時は「印が入る前の版」） */
  markSince?: string;
  /** 要る材料（試験の写しで入れた表・ledger.inserted の欄）。どの問題も0行なら「材料0＝効いていない」 */
  needs?: string[];
  /** 指示文の差し替えなど全問に入る（印では見られない） */
  promptAll?: boolean;
  /** 2026-11-23: 結果の brain（meta）にこの欄があれば効いた（material_marks に印が無い部品・TURN_READ の turn_read・LATENT_FIVE の latent_five） */
  metaKey?: string;
  /** 印は同じ材料の1行の有無まで（細かい行の有無は見えない） */
  partial?: string;
  /**
   * 2026-11-25 作業員L（台帳 #684・統括役の決め「表は1本に」）: そのスイッチが直す番（本番の照らしの余地を数える所）。コードの条件で決まる物だけ・推して埋めない。
   *   turn＝お客様の番の文で決まる（下の TURN_TESTS の名前・app/lib の同じ関数で判定）／scene＝照らしの場面（line_watch_turns.scene_key）のどれか
   */
  fixes?: { turn?: TurnTestId; scene?: readonly string[] };
  /** 2026-11-27 作業員L（作業員A の頼み）: 手で選んだ効く問題（辞書の写しや前の on の回に無い時の、昼の届きの確かめの当て先・選び方はコメントに書く） */
  eff?: readonly string[];
  /** 2026-11-27: ブレインの試験で測れないスイッチの理由（cron の物など）。昼の届きの確かめから外す */
  notExam?: string;
  /** 2026-12-01 作業員C: eff の問題の置き場。無し＝ブレインの試験（brain-exam・draft の段も同じ問題）／"aix"＝scripts/exam-aix-text.ts の問題（aix-text-exam/questions.json の id） */
  effPath?: "aix";
};
/** 番の文の判定の名前（scripts/lib/exam-room.ts が app/lib/decisions-1103 の関数で判定する） */
export type TurnTestId = "closed_thanks" | "layout_ask" | "far_other" | "equip_wish";
export const SWITCH_REACH: Record<string, SwitchReachDef> = {
  // 2026-11-25 作業員A（#688）: AIX ごとの状態の札をブレインの材料に入れた番（AIX_STATE_CARD=on）＝material_marks.aix_state_card（字数）
  AIX_STATE_CARD: { mark: "aix_state_card" },
  // 2026-11-27 作業員L（作業員A の頼み）: 連鎖の見立て（CHAIN_INSIGHT_LINE）の効く問題。A の scripts/audit-chain-candidates.ts で、試験の問題を照らしの json と
  //   会話・時刻（2時間の内）で突き合わせ、chain-patterns の型に当てはまって見立ての1行が出る問題だけ（343問中 照らしと合った 107・型に当てはまる 18）
  // 2026-11-27 作業員L（作業員A の頼み）: やることリストに切れを足すのは夜の cron（link-brain-watch）＝ブレインの試験では届きも効きも測れない
  LINK_BRAIN_TODO: { notExam: "cron の物（link-brain-watch がやることリストに切れを足す）・ブレインの試験で測らない" },
  // 2026-11-30 作業員L（統括役の頼み・A が notExam にした6件）: 試験の代わりの確かめ方を理由に書く
  BRAIN_INPUT_KEY_STRICT: { notExam: "#115 入力の鍵の厳しさ＝答えでなくキャッシュの当たりが変わる・確かめはキャッシュの当たり（llm_usage_logs の cache_read）を on の前後で比べる" },
  VIEWING_SAME_DAY_ADD_ON: { notExam: "#224 同じ日の内覧の足し＝書く道（viewings）・確かめは YUMA の会話で1回＋shadow の数" },
  PROMISE_RESTATE_MARK: { notExam: "#442 書き手の出口の印・確かめは書き手の出口の全件監査（過去の実送信・下書きに当てて前後を目で読む）" },
  CUSTOMER_IMAGE_DEEP_READ: { notExam: "#461 お客様の画像の深い読み（Vision）＝写しに画像が無い・確かめは本番の shadow の記録" },
  CHECK_NAME_FILL: { notExam: "#471 確認の物件名の埋め・確かめは過去の24件に当て直す（決定論の前後比べ）" },
  PROMISE_READ_UNIFIED: { mark: "promise_read_unified" }, // #152 約束の読みを1つに・A の書き手の印（brain-exam の答案 row.writerMarks.promise_read_unified・辞書は rowMarksOf で読む）
  CHAIN_INSIGHT_LINE: { mark: "chain_insight", eff: ["q062", "q089", "q108", "q199", "q215", "q337", "q357", "q358", "q360", "q361", "q391", "q406", "q414", "q419", "q448", "q462", "q463", "q464"] },
  // 2026-11-24 作業員L（統括役の頼み・7晩でよく出たスイッチ）: 文書の要点（brain-core の focusDocDigestOn の段）は、主のお部屋の資料（property_pickups.image_lines）と
  //   こちらが送った資料の画像の読み取り（sent_image_properties・FOCUS_DOC_SENT_IMAGE）が材料。どちらも0行の番は「focus-doc-digest-empty」で何も足さない
  BRAIN_FOCUS_DOC_DIGEST: { needs: ["property_pickups", "sent_image_properties"] },
  // 2026-11-24 作業員L（統括役の頼み・よく出るのに表に無い5つ）: コードで材料が決まるのは PROPERTY_THREAD_PHOTO_SENT だけ。
  //   property-thread.ts の photo_sent は AIX の記録（brain-core が aix_usage_logs から引く aixLogs）の property_check_result・interior_photo の行からだけ作る＝aix_usage_logs が0行なら効かない。
  //   入れない4つ（推して埋めない）: QUOTED_IMAGE_PROPERTY_READ＝その番のお客様がこちらの画像を引用した時（messages の引用・台帳の表でない）／
  //   EQUIPMENT_WISH_LOOKUP＝お客様の文の言い方（detectEquipmentQuestion の wish）・対象はお客様の画像（messages）からも／SITUATION_TIMELINE_WIDE＝お客様の発言40通（毎番ある）／
  //   INFO_FILL_MAP＝地図の駅の埋まり（毎番プロンプトに足す）
  PROPERTY_THREAD_PHOTO_SENT: { needs: ["aix_usage_logs"] },
  // 2026-11-25 作業員L（#684・統括役の頼み）: brain-core は estimate_records（この会話の行）を読んで estimateRecordsBlock に渡す・物件名と時刻のある行が0なら何も足さない
  BRAIN_ESTIMATE_RECORDS: { needs: ["estimate_records"] },
  PICKUP_WHY_TO_BRAIN: { mark: "pickup_why", markSince: "4b86a9d72", needs: ["property_pickups"] },
  SIP_JUDGE: { mark: "pickup_why_sip", markSince: "4b86a9d72", needs: ["sent_image_properties"] },
  EXAM_LEDGER_SIP: { needs: ["sent_image_properties"] },
  EXAM_LEDGER_CHECK_TASKS: { needs: ["line_tasks"] },
  CHECK_RESULT_STATE: { needs: ["line_tasks"], mark: "check_result_state" }, // 2026-11-30 作業員L（統括役の頼み）: A の印 check_result_state（brain-core・確認の結果の状態の行を足した番）
  SITUATION_NOW_FULFILLABLE: { mark: "now_fulfillable" },
  CONDUCTOR_TOPIC_STATE: { mark: "topic_state" },
  ACK_FORM_BRAIN: { mark: "ack_confirm" },
  ACK_CONFIRM_AIX_PATH: { mark: "ack_confirm", partial: "了承の材料の行が出た番まで（道の1行の有無は見えない）" },
  ACK_PICKUP_AIX_PATH: { mark: "ack_confirm", partial: "了承の材料の行が出た番まで（ピックアップの道の1行の有無は見えない）" },
  ACK_FORM_COUNT_WITH_AIX: { mark: "ack_form_count_aix" }, // 2026-11-30 作業員L（統括役の頼み）: A の印 ack_form_count_aix（了承の番の数の1行が材料に入った番）に替える（前は ack_confirm の部分）
  // 2026-11-23 作業員A（統括役の頼み・N2 の数え: 昨夜 $3.82 のうち $3.42 が「効いたか分からない」回）: 今夜流すスイッチに記録だけの印（off では付かない・on でも動きは変えない）
  BRAIN_RULE6_OPEN_PROMISE: { mark: "rule6_open", markSince: "5351dc589", partial: "差し替えた⑥が指示文に入ったか（全問に同じ文＝効き目は答えの比べ）" },
  // fixes（2026-11-25 作業員L・#684）: decisions-1103 の closedThanksLine・layoutAskLine・farOtherFirstLine が1行を出す番だけ＝その番の文で決まる
  BRAIN_CLOSED_THANKS_NO_REPLY: { mark: "d1103_n15", markSince: "5351dc589", fixes: { turn: "closed_thanks" }, eff: ["q051", "q108", "q125", "q390", "q408", "q445", "q446", "q452", "q454", "q465"] }, // 2026-12-01 作業員C: eff は decisions-1103 の同じ関数を写しに当てた（scripts/audit-builtoff-eff.ts）
  BRAIN_LAYOUT_ASK_TEMPORARY: { mark: "d1103_n17", markSince: "5351dc589", fixes: { turn: "layout_ask" }, eff: ["q077"] }, // 2026-12-01 作業員C: 写しで当たるのは1問だけ
  BRAIN_FAR_OTHER_FIRST: { mark: "d1103_n19", markSince: "5351dc589", fixes: { turn: "far_other" }, eff: ["q045", "q174", "q418"] }, // 2026-12-01 作業員C
  BRAIN_FULFIL_TURN: { mark: "fulfil_turn", markSince: "5351dc589" },
  // 2026-12-01 作業員C: 1通の計画は指示文の欄（on なら全問に出る）。部品が2つ以上の番＝今の番のお客様の問いが2つ以上の問題を効く問題に（scripts/audit-builtoff-eff.ts）
  BRAIN_MESSAGE_PLAN: { metaKey: "message_plan", eff: ["q034", "q043", "q061", "q064", "q074", "q076", "q077", "q078", "q079", "q092", "q118", "q119", "q134", "q136", "q155", "q157", "q160", "q184", "q186", "q199", "q321", "q322", "q334", "q336", "q301", "q304", "q339", "q352", "q394", "q415", "q423", "q418", "q424", "q429", "q405", "q442", "q444", "q499"] },
  OUR_PARTS_PROMISE_WIDE: { mark: "our_parts_wide", markSince: "5351dc589", partial: "交渉する・電話する の項目が状況の our_items に入った番まで" },
  INFO_FILL_MAP: { mark: "info_fill", markSince: "5351dc589" },
  // 2026-11-24 作業員A（統括役の決め・地図を統括と連携）: 記録だけの印（off では付かない）
  ROUTE_TO_BRIEF: { mark: "route_brief", markSince: "9ca8564e7", partial: "指示書に地図の欄が入った番まで（書き手に届いたかは下書きの段で見る）" },
  APPLY_ROUTE_PATH_LINE: { mark: "route_path_line", markSince: "9ca8564e7" },
  APPLY_ROUTE_SUBSTATE: { mark: "route_substate", markSince: "9ca8564e7" },
  // fixes（2026-11-25 作業員L・#684）: スイッチが変えるのは detectEquipmentQuestion の読み（希望の言い方・カウンターキッチン）だけ。呼ぶ所（brain-core・generate-reply・深い確かめ）はどれもその番のお客様の文を渡す
  //   ＝その番の文で on と off の読みが違う番だけ効く（equip-wish-pickup はスイッチに関係なく on で読む）
  EQUIPMENT_WISH_LOOKUP: { mark: "equip_wish", markSince: "5351dc589", fixes: { turn: "equip_wish" } },
  // 2026-11-30 作業員L（#684・統括役の決め）: 余地の関所で「表に無い」の上位3つ。場面は試験の結果の印から（on の回で印が出た問題の場面・resolveReplyScene＝照らしの scene_key と同じ計算）
  //   APPLY_ROUTE_ACK_SETUP_NOT_TODAY・APPLY_ROUTE_GREETING_SENT_SKIP: 印 route_next_by_turn が出た q108・q461・q462・q463 は4問とも ack（内覧の段取りの後のお礼・当日の問い）
  APPLY_ROUTE_ACK_SETUP_NOT_TODAY: { mark: "route_next_by_turn", partial: "APPLY_ROUTE_NEXT_BY_TURN と同じ印（このスイッチだけの印は無い）", fixes: { scene: ["ack"] } },
  APPLY_ROUTE_GREETING_SENT_SKIP: { mark: "route_next_by_turn", partial: "APPLY_ROUTE_NEXT_BY_TURN と同じ印（このスイッチだけの印は無い）", fixes: { scene: ["ack"] } },
  //   BRAIN_DEMOTE_ANSWERABLE_DIRECT: 印 answerable_direct_fired が出た q127（question）・q123・q209（cost）・q205（property_share）
  BRAIN_DEMOTE_ANSWERABLE_DIRECT: { mark: "answerable_direct_fired", fixes: { scene: ["question", "cost", "property_share"] } },
  // 2026-11-30 作業員L（#684・統括役の決め・次の4つ）: 同じく on の回で印が出た問題の場面から（手元の結果の写し・全作業ツリー）
  //   CHECK_ORDER_GUIDE: 印 check_order_guide 11問＝property_share 4・viewing 3・conditions 2・ack 2
  CHECK_ORDER_GUIDE: { mark: "check_order_guide", fixes: { scene: ["property_share", "viewing", "conditions", "ack"] } },
  //   BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3: 印 date_wish_s3_fired 1問＝viewing（内覧の日の希望の信号＝場面は viewing だけ）
  BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3: { mark: "date_wish_s3_fired", fixes: { scene: ["viewing"] } },
  // 2026-12-16 作業員W1: 印は override-demote.markDemotedFamilies（規則が当たった番＝on/off どちらでも）。効く問題は q045（持込の予告＋内覧の依頼）
  BRAIN_DEMOTE_SIGNAL_GUARANTOR: { mark: "guarantor_signal_fired", fixes: { scene: ["question"] } },
  BRAIN_DEMOTE_SIGNAL_ROOM_PHOTO: { mark: "room_photo_signal_fired", fixes: { scene: ["property_share", "question"] }, eff: ["q017"] },
  BRAIN_DEMOTE_CUSTOMER_WILL_SEND_VIEWING: { mark: "cws_viewing_fired", fixes: { scene: ["viewing"] }, eff: ["q045"] },
  //   CHECK_NOW_POSSIBLE_LINE: 印 check_now_possible 7問＝property_share 5・question 1・cost 1
  CHECK_NOW_POSSIBLE_LINE: { mark: "check_now_possible", fixes: { scene: ["property_share", "question", "cost"] } },
  //   ACK_SOFT_NEXT: 印 ack_soft_next 5問＝other 3・considering 1・cost 1
  ACK_SOFT_NEXT: { mark: "ack_soft_next", fixes: { scene: ["other", "considering", "cost"] } },
  // 2026-11-23 作業員A（統括役の頼み・#662 の「持つ」が欠けた土台の部品）
  TURN_READ: { metaKey: "turn_read" },
  LATENT_FIVE: { metaKey: "latent_five" },
  // 2026-12-01 作業員C（統括役の頼み①・A の built_off の分け「①なし・印あり 7」）: 全作業ツリーの答案で印が1度も立っていない（on で流していない）ので、
  //   brain-core が1行を足す条件を試験の写し（problems.json 324問・11/30）に当てて効く問題を選んだ（scripts/audit-builtoff-eff.ts・読むだけ・LLM/DB なし）
  //   照らし合わせの残り: 期日を過ぎた物（こちらの約束・こちらの問い・送った物件の反応）がある問題（UNANSWERED_ASKS_LINE の受け持ち＝お客様の問いは除く）
  CONDUCTOR_EXCHANGE_LEDGER_BRAIN: { mark: "exchange", markSince: "474e7fe63", eff: ["q002", "q003", "q007", "q013", "q014", "q025", "q032", "q083", "q110", "q125", "q126", "q134", "q139", "q140", "q172", "q199", "q209", "q304", "q369", "q373", "q382", "q393", "q402", "q415", "q441", "q442", "q444", "q445", "q447", "q472", "q497"] },
  //   入口の統括に渡す側も同じ1行（入口の統括が動く番だけ＝写しでは見えない）
  CONDUCTOR_EXCHANGE_LEDGER: { mark: "exchange_intake", eff: ["q002", "q003", "q007", "q013", "q014", "q025", "q032", "q083", "q110", "q125", "q126", "q134", "q139", "q140", "q172", "q199", "q209", "q304", "q369", "q373", "q382", "q393", "q402", "q415", "q441", "q442", "q444", "q445", "q447", "q472", "q497"] },
  //   まだ答えていない事: 前の番までのお客様の問いが open で残る問題（約束だけの問題は除く）
  UNANSWERED_ASKS_LINE: { mark: "unanswered", eff: ["q041", "q047", "q059", "q062", "q064", "q065", "q067", "q070", "q076", "q085", "q093", "q095", "q096", "q108", "q135", "q142", "q143", "q165", "q173", "q208", "q212", "q330", "q349", "q359", "q364", "q366", "q375", "q391", "q408", "q424", "q446", "q497"] },
  //   内覧後の駅の状態: 行動台帳の内覧済み（内覧のお礼）がある問題（brain-core は地図の駅 viewed の時だけ＝近い計算）
  VIEWED_STATE_LINE: { mark: "viewed_state", eff: ["q049", "q100", "q129", "q136", "q139", "q176", "q177", "q303", "q399", "q502"] },
  //   物件を指さない入居時期の問い（物件名で指す番は brain-core の customer-state で外れる）。q490 は写しに無かった問題（spec の文「どの物件もそうなんですが」で当たる）
  MOVE_IN_GENERAL_QUESTION_LINE: { mark: "move_in_general", eff: ["q065", "q374", "q375", "q490"] },
  //   退去予定のお部屋の内覧が7日以内: 写しで当たるのは1問だけ（効く問題を本番から足すのが先）
  VACATE_VIEWING_HOLD_FIRST: { mark: "vacate_viewing_hold", eff: ["q143"] },
  // 2026-12-01 作業員C（統括役の頼み②・作業員L の built_off で印はあるのに辞書で1度も立っていない物）: brain-core と同じ純関数を写しに当てた（scripts/audit-builtoff-eff.ts）
  //   送った物件の確認済みの1行は 216問に出る＝今の番が空き・募集を聞く問題だけ
  SENT_CONFIRMED_NOTE: { mark: "sent_confirmed", eff: ["q002", "q045", "q082", "q083", "q085", "q093", "q096", "q099", "q127", "q136", "q155", "q157", "q177", "q181", "q188", "q191", "q211", "q202", "q203", "q205", "q334", "q304", "q399", "q416", "q417", "q423"] },
  //   内覧が決まった後の了承だけの番（isViewingConfirmedAck）
  VIEWING_CONFIRMED_ACK_WAIT: { mark: "viewing_confirmed_ack", eff: ["q051", "q108"] },
  //   竹内さんの決定 No.20 保証会社の言い方（guarantorWordingLine）
  BRAIN_GUARANTOR_WORDING: { mark: "d1103_n20", eff: ["q021", "q035", "q036", "q054", "q099", "q116", "q117", "q122", "q135", "q159", "q186", "q205", "q320", "q385", "q400", "q406", "q410", "q424"] },
  //   窓（20通）の外のお客様の発言に時期・内覧の言葉があり、今の番も時期・内覧を言う問題（写しは30通まで＝試験で増えるのは最大10通）
  SITUATION_TIMELINE_WIDE: { mark: "timeline_wide", eff: ["q015", "q045", "q049", "q072", "q073", "q085", "q116", "q120", "q122", "q136", "q159", "q163", "q181", "q183", "q199", "q210", "q320", "q336", "q375", "q409", "q429", "q430"] },
  // 2026-12-01 作業員C（統括役の頼み・A の d540dfab5 の書き手の印 scripts/lib/writer-marks-table.ts）: 書き手の段（brain-exam --stage=draft・印は row.writerMarks）
  //   下書きを作る問題（正解が 返信／2段 で従業員の番でない 245問）から、条件で決まる物はその条件で選んだ（scripts/audit-builtoff-eff.ts と同じ写し・LLM/DB なし）
  CLOSER_COMMIT_RULE_FIRST_ONLY: { mark: "closer_first_only", eff: ["q009", "q018", "q019", "q032", "q081", "q116", "q117", "q362", "q367", "q398", "q510", "q521"] }, // 場面 conditions・正解 2段:pickup（条件の言い直しの番）
  ASK_PARTS_MIXED_NEEDS_CHECK: { mark: "ask_parts_mixed", eff: ["q034", "q043", "q061", "q064", "q076", "q134", "q155", "q199", "q415", "q505", "q509", "q519"] }, // 今の番の問いが2つ以上（今答える物と確かめる物が混ざりうる・混ざるかはブレインの答え次第）
  BRIEF_CARRY_TO_WRITER: { mark: "brief_carry", eff: ["q041", "q059", "q062", "q064", "q067", "q070", "q095", "q096", "q135", "q173", "q349", "q375", "q446"] }, // 前の番の問いが open で残る（指示書の carry_asks が出る番・入口の統括が動く時だけ）
  SHARED_REF_GUARD_1121: { mark: "shared_ref_guard", eff: ["q076", "q096", "q099", "q119", "q120", "q133", "q137", "q183", "q184", "q199", "q394", "q399"] }, // 今の番にお客様の画像（持ち込みを画像の中身で呼ぶ下書きが出うる・印は下書きの文次第）
  //   下書きを作る全問で通る段（立つかは LLM の出力次第の物もある）＝場面を散らした12問
  COMPOSE_DROP_DUPLICATES: { mark: "compose_drop_dup", eff: ["q003", "q007", "q013", "q023", "q051", "q057", "q108", "q134", "q167", "q362", "q503", "q514"] },
  COMPOSE_CLOSING_TABLE: { mark: "compose_closing", eff: ["q003", "q007", "q013", "q023", "q051", "q057", "q108", "q134", "q167", "q362", "q503", "q514"] },
  COMPOSE_DEST_FROM_BRAIN: { mark: "compose_dest_brain", eff: ["q003", "q007", "q013", "q023", "q051", "q057", "q108", "q134", "q167", "q362", "q503", "q514"] },
  COMPOSE_LEAD_JUDGE_FIRST: { mark: "compose_lead_judge", eff: ["q003", "q007", "q013", "q023", "q051", "q057", "q108", "q134", "q167", "q362", "q503", "q514"], partial: "材料の判定が書き出しの行き先と違った番だけ印（LLM の出力次第）" },
  COMPOSE_REWRITE: { mark: "compose_rewrite", eff: ["q003", "q007", "q013", "q023", "q051", "q057", "q108", "q134", "q167", "q362", "q503", "q514"], partial: "書き直しが起きた番だけ印（下書き次第）" },
  SCENE_SKILLS: { mark: "scene_skills", eff: ["q003", "q007", "q013", "q023", "q051", "q057", "q108", "q134", "q167", "q362", "q503", "q514"], partial: "場面の決まりの本（設計知見の DB）から書き手の決まりが1つ以上出た番" },
  PENDING_CHECK_ANSWERED_GUARD: { mark: "pending_answered_guard", notExam: "#829 確認中のタスク（line_tasks）が要る・試験の写しに line_tasks が0行（EXAM_LEDGER_CHECK_TASKS=on で写してから）" },
  //   AIX の文の段（scripts/exam-aix-text.ts・印は行の writerMarks・問題は aix-text-exam/questions.json の 33問）
  AIX_SECOND_LEAN: { mark: "second_lean", effPath: "aix", eff: ["property_recommendation:second:16234be2", "property_recommendation:second:e30d8453", "property_recommendation:second:f3cc994a", "property_recommendation:second:ffd55543", "property_recommendation:second:f6259165", "property_recommendation:second:df63dc68"] }, // オススメの2通目＝全部
  RECOMMEND_SECOND_WISH_NG: { mark: "second_wish_ng", effPath: "aix", eff: ["property_recommendation:second:f3cc994a", "property_recommendation:second:ffd55543", "property_recommendation:second:df63dc68"] }, // 写しの条件に ng_points がある2通目
  AIX_SECOND_REREAD: { mark: "second_reread", effPath: "aix", eff: ["property_recommendation:second:e30d8453", "property_recommendation:second:f6259165", "property_recommendation:second:df63dc68"], partial: "写しのブレインの判断が押したボタンと違う2通目（読み直しが返った番だけ印・LLM 次第）" },
  TWO_MESSAGE_SEND_TEMPLATE: { mark: "two_msg_tpl", effPath: "aix", eff: ["property_send:aix:64cf7cce", "property_send:aix:98be9bf3", "property_send:aix:6354bef0", "property_send:aix:96b54b79", "property_send:aix:b184732a"] }, // ピックアップの AIX＝全部
  RECOMMEND_APPEAL_POINTS: { mark: "appeal_points", effPath: "aix", eff: ["property_recommendation:tpl:d88bc551", "property_recommendation:tpl:fd241181", "property_recommendation:second:16234be2", "property_recommendation:second:e30d8453", "property_recommendation:second:f3cc994a", "property_recommendation:second:ffd55543", "property_recommendation:second:f6259165", "property_recommendation:second:df63dc68"], partial: "物件の訴求点（DB の資料）が読めた番だけ印" },
  AIX_SECOND_KNOWLEDGE: { mark: "second_knowledge", effPath: "aix", eff: ["estimate_sheet:second:2460d2e4", "estimate_sheet:second:9f17f008", "property_recommendation:second:16234be2", "property_recommendation:second:e30d8453", "property_recommendation:second:f3cc994a", "property_recommendation:second:ffd55543", "property_recommendation:second:f6259165", "property_recommendation:second:df63dc68"], partial: "2通目の全部・知識（DB）の行が1つ以上出た番だけ印" },
  AIX_SECOND_LINK: { mark: "second_link", effPath: "aix", eff: ["estimate_sheet:second:2460d2e4", "estimate_sheet:second:9f17f008", "property_recommendation:second:16234be2", "property_recommendation:second:e30d8453", "property_recommendation:second:f3cc994a", "property_recommendation:second:ffd55543", "property_recommendation:second:f6259165", "property_recommendation:second:df63dc68"], partial: "2通目の全部・1通目との間の行（secondGapLine）が出た番だけ印" },
  AIX_BRAIN_READ_CARD: { mark: "aix_read_card", effPath: "aix", eff: ["estimate_sheet:aix:9f17f008", "estimate_sheet:second:9f17f008", "property_recommendation:tpl:fd241181", "property_recommendation:second:e30d8453", "property_check_result:aix:df46e955", "property_check_result:aix:9cc91a81", "property_send:aix:64cf7cce", "viewing_invite:aix:a495ddc0", "viewing_invite:aix:02c26493", "viewing_invite:aix:e2e5fbba", "meeting_place:aix:6761c1f6", "meeting_place:aix:d9f998d1", "application_push:aix:6af2c400"], partial: "写しにブレインの判断（testBrainMeta.action）がある問題・札が作れた番だけ印" },
  AIX_READ_CARD_FIRST: { mark: "aix_read_card_first", effPath: "aix", eff: ["property_check_result:aix:df46e955", "property_check_result:aix:9cc91a81"], partial: "物件確認した の1通目・写しにブレインの判断があり古くない問題だけ印" }, // 2026-12-15 作業員W1（#827）
  AIX_READ_CARD_FIRST_RESULT_AIMS: { mark: "aix_card_first_result_aims", effPath: "aix", eff: ["property_check_result:aix:df46e955", "property_check_result:aix:9cc91a81"], partial: "物件確認した の1通目・記録に目的・中期が無く、確認の結果のピッカーが表にある番だけ印" }, // 2026-12-15 作業員W1（#827 c の2）
  AIX_CM_UNAVAIL_NAME_FIRST: { mark: "aix_cm_unavail_name_first", effPath: "aix", eff: ["property_check_result:aix:e0ac64a9"], partial: "物件確認した の会話を合わせる道・物件なかった・名前が画面か台帳で決まる番だけ印" }, // 2026-12-16 作業員W1
  ADAPT_NO_PICKUP_PROMISE: { mark: "adapt_no_pickup_promise", effPath: "aix", eff: ["property_check_result:aix:e0ac64a9", "property_check_result:aix:1b08bf79", "property_check_result:aix:872b13c9"], partial: "物件確認した の会話を合わせる言い直し（adapt）を通る番だけ印" }, // 2026-12-16 作業員W1
  AIX_READ_CARD_FIRST_AIMS_LIVE: { mark: "aix_card_first_aims_live", effPath: "aix", eff: ["property_check_result:aix:df46e955", "property_check_result:aix:9cc91a81"], partial: "物件確認した の1通目・記録に目的・中期が無く、最後のお客様の連投が細かい状態の網に当たった番だけ印（確認の約束の段は外す）" }, // 2026-12-15 作業員W1（#827 c）
  DELIVERY_CHECK: { metaKey: "delivery_check" },
};

/**
 * 2026-11-25 作業員L（統括役の決め・#683 と #684 の表を1本に）: 1つのスイッチの行を引く入口。
 *   needs・mark・metaKey・fixes は上の表（コードで決まる物）。learned は作業員A の「前の on の回から覚えた問題」（exam-learned-reach）で、
 *   置き場（A が決める）から読むまでは空で返す（＝覚えが無い＝絞らない）。
 */
export type ReachRowOf = SwitchReachDef & { sw: string; inTable: boolean; learned: ReadonlyMap<string, "none" | "hit" | "unknown"> };
export function reachRowOf(sw: string, o: { table?: Record<string, SwitchReachDef>; learned?: (sw: string) => ReadonlyMap<string, "none" | "hit" | "unknown"> | null } = {}): ReachRowOf {
  const def = (o.table ?? SWITCH_REACH)[sw];
  return { ...(def ?? {}), sw, inTable: !!def, learned: o.learned?.(sw) ?? new Map() };
}

export type ReachRow = { id: string; marks?: Record<string, number> | null; ledger?: Record<string, number> | null; /** 結果の brain（meta）に値のある欄の名前 */ metaKeys?: readonly string[] | null };
export type ReachStatus = "reached" | "not_reached" | "no_material" | "mark_after_head" | "prompt_all" | "unknown";
export const REACH_JA: Record<ReachStatus, string> = {
  reached: "効いた（印が立った問題あり）",
  not_reached: "効いていない（印の立った問題 0）",
  no_material: "効いていない（要る材料が写しに0行）",
  mark_after_head: "確かめられない（印が入る前の版で回した）",
  prompt_all: "確かめられない（指示文が全問に入る・答えの比べだけ）",
  unknown: "確かめられない（対応表に無い）",
};
export type SwitchReach = { sw: string; status: ReachStatus; problems: number; hit: string[]; withMaterial: string[]; note?: string };

/** on にしたスイッチごとの届き（rows は問題ごとに1行に寄せた物でよい・同じ id の回は OR で寄せる） */
export function switchReachOf(onSwitches: readonly string[], rows: readonly ReachRow[], headHas: (commit: string) => boolean = () => true, table: Record<string, SwitchReachDef> = SWITCH_REACH): SwitchReach[] {
  const byId = new Map<string, { marks: Record<string, number>; ledger: Record<string, number>; metaKeys: Set<string> }>();
  for (const r of rows) {
    const cur = byId.get(r.id) ?? { marks: {}, ledger: {}, metaKeys: new Set<string>() };
    for (const k of r.metaKeys ?? []) cur.metaKeys.add(k);
    for (const [k, v] of Object.entries(r.marks ?? {})) cur.marks[k] = Math.max(cur.marks[k] ?? 0, Number(v) || 0);
    for (const [k, v] of Object.entries(r.ledger ?? {})) cur.ledger[k] = Math.max(cur.ledger[k] ?? 0, Number(v) || 0);
    byId.set(r.id, cur);
  }
  const ids = [...byId.keys()];
  return onSwitches.map((sw): SwitchReach => {
    const d = table[sw];
    const base = { sw, problems: ids.length, hit: [] as string[], withMaterial: [] as string[] };
    if (!d) return { ...base, status: "unknown" };
    const withMaterial = d.needs?.length ? ids.filter((id) => d.needs!.some((t) => (byId.get(id)!.ledger[t] ?? 0) > 0)) : ids;
    if (d.needs?.length && withMaterial.length === 0) return { ...base, status: "no_material", withMaterial, note: `要る材料: ${d.needs.join("・")}` };
    if (d.promptAll) return { ...base, status: "prompt_all", withMaterial };
    if (d.metaKey && !d.mark) { const hit = ids.filter((id) => byId.get(id)!.metaKeys.has(d.metaKey!)); return { ...base, status: hit.length ? "reached" : "not_reached", hit, withMaterial, note: `印は結果の ${d.metaKey} の欄` }; }
    if (!d.mark) return { ...base, status: "reached", withMaterial, note: "材料はある（印は無い）" };
    if (d.markSince && !headHas(d.markSince)) return { ...base, status: "mark_after_head", withMaterial, note: `印 ${d.mark} は ${d.markSince} から` };
    const hit = ids.filter((id) => (byId.get(id)!.marks[d.mark!] ?? 0) > 0);
    return { ...base, status: hit.length ? "reached" : "not_reached", hit, withMaterial, note: d.partial };
  });
}

/** 結果のメタ（envFp.pairs）から on にしたスイッチ（値が on の物） */
export function onSwitchesOfMeta(meta: { envFp?: { pairs?: Record<string, string> } } | null | undefined): string[] {
  return Object.entries(meta?.envFp?.pairs ?? {}).filter(([, v]) => String(v).trim().toLowerCase() === "on").map(([k]) => k).sort();
}
