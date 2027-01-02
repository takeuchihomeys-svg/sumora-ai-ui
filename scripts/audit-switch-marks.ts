// scripts/audit-switch-marks.ts — 既定 off のスイッチの「材料の印」の点検と、印を足す順番の一覧（台帳 #803・統括役の決め③）
// 2026-11-27 作業員L: app/lib の既定 off のスイッチのうち、印か要る材料の行（SWITCH_TARGET_MARK・SWITCH_REACH・SNAPSHOT_NEED）が無い物を出す。
//   --write-allowlist で今の物を許しの一覧（scripts/lib/switch-mark-allowlist.json）に書く（初回だけ・以後は足さない＝新しいスイッチはテストで止まる）。
//   --order（.env.local が要る・台帳 work_items を読む軽い読み）で、印の無いスイッチのうち off のまま試験の候補に並ぶ物を、値打ちの高い順（台帳の優先・段・古さ）に並べる。
// 実行: npx tsx scripts/audit-switch-marks.ts [--write-allowlist] ／ npx tsx --env-file=.env.local scripts/audit-switch-marks.ts --order [--top=20]
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { offSwitchesInDir, markCoverage, stagedOffNames, markCheckSwitches, stagedAllowReason } from "./lib/switch-mark-coverage";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { SWITCH_REACH } from "./lib/exam-switch-reach";
import { SNAPSHOT_NEED, SWITCH_TARGET_MARK, writerMarkTable } from "./lib/exam-snapshot-need";
import { switchDutyGate, switchDutyLine, dutyCoverageRateLine, DUTY_BASELINE_FILE } from "./lib/switch-duty-gate";
import { OWN_ROWS } from "../app/lib/conductor-ownership";
import { CONDUCTOR_DUTY } from "./lib/conductor-duty";

export const ALLOWLIST_FILE = join(__dirname, "lib", "switch-mark-allowlist.json");
/** 2026-11-29 作業員A（統括役の頼み）: ブレインの材料に入らない部品（記録だけ・画面・cron）は材料の印の対象外＝理由を書いて covered に数える */
export const MARK_EXEMPT: Readonly<Record<string, string>> = {
  LEDGER_AWAIT_CUSTOMER_PROMISE: "台帳の約束の欄（お客様の材料待ちの確認の約束を confirmation_promised として開くだけ）・ブレインの材料の印ではない（作業員C 0388b1d04・台帳 #976・2026-12-07 統括役の決め b）",
  PORTAL_READ_STORE: "お客様が送ってきた SUUMO の URL のページの値を受け取った時に残すだけ（🌟 の物件検索の順位付けと案 C の材料・LINE のブレインの材料には入らない・2026-12-08 作業員A 案1-b）",
  SWITCH_NO_CTX_TABLE: "段の読み方の土台（入れ物の外でも表の all を効かせる）。それ自体はブレインの材料ではなく、効き始める物は各スイッチの印で見る（作業員C 12/08）",
  SENT_PROPERTY_STATION_READ: "お客様が送ってきた物件の駅の読み（🌟 の物件検索の順位付けの材料・案 C の候補）だけ。LINE のブレインの材料には入らない（2026-12-08 作業員A 案2/案3）",
  SENT_PROPERTY_AREA_CUE: "お客様が送ってきた物件の駅が希望エリアに無い時の候補を記録するだけ（condition:sent-area-cue のログ・ブレインの材料にも登録の条件にも入らない・2026-12-08 作業員A 案 C）",
  MOVE_IN_WANT_KINDS_SCORE: "物件出しの採点の入居時期の札（過ぎた・幅のある・縛り無し・読めない希望・0点）だけ（売上サポの記録の reason_codes に出る・ブレインの材料に入らない・2026-12-08 作業員C）",
  COMMUTE_COLUMN_PLACE: "物件出しの採点の通勤の札（駅で読めない通勤先を COMMUTE_UNKNOWN の要確認に）だけ（reason_codes に出る・ブレインの材料に入らない・2026-12-08 作業員C）",
  MOVE_IN_VIEWING_TIME_GUARD: "LINE の条件の読み取りで内覧の日時を入居時期の欄に書かない入口の守り（条件の欄の書き込み・ブレインの材料に入らない・印はログ move_in_viewing_time_dropped・2026-12-08 作業員C）",
  WORKPLACE_AREA_CUE: "お客様の地域の手がかり（職場・〇〇寄り・〇〇線も視野）から条件の変更の案を記録するだけ（condition:workplace-cue のログ・ブレインの材料にも登録の条件にも入らない・2026-12-08 作業員A 案 B）",
  TSUNAGI_VIEWING_LINE: "返信の方向の文に「内覧の案内を一言添える場面」の事実の1行を足すだけ（ブレインの材料ではない・効きは試験の q555〜q557・2026-12-05 作業員C・束で登録 12/06 作業員L 2代目）",
  AIX_EDIT_COUNT_RECOMMENDATION: "AIX の文の手直しの数を手本の候補に数えるだけ（ai_template_candidates の記録・ブレインの材料に入らない・#839）",
  EQUIP_SCORE_INSTALL_ONLY: "物件出しの点数で設置可だけの書き方を記載なしと同じにする（物件出しの道具の点数・ブレインの材料に入らない・#479・2026-12-01 合わせで足した）。A: 答えの経路の効きは EQUIP_INSTALL_ONLY_SPLIT の印 equip_install_only と同じ番に出る",
  TODO_TWO_LINE: "やることリストの2行目（次にする事）を出すだけ（スタッフの画面・ブレインの材料に入らない）・2026-12-08 作業員C",
  TIME_MAP_RECORD: "時間の地図（#808）の予定の並びを見張りの番 materials.brain.time_map に残すだけ（記録だけ・ブレインの材料に入らない・2026-12-09 作業員C）",
  PREF_MAP_ARBITER_PATHS: "Webhook の条件の書き込み（format・p4・path_c）を関所に通す。ブレインの試験の道に Webhook は無いので印の代わりに、30日の書き込みの再生（scripts/audit-pref-map-a.ts --target=arbiter）と見張り（scripts/watch-pref-map-a.ts）で確かめる（2026-12-09 作業員C）",
  TARGET_SUMOWARI: "注目の一覧にスモ割を名指しした時刻を出すだけ（スタッフの画面・ブレインの材料に入らない）・2026-12-08 作業員C",
  CHECK_NAME_FILL: "物件確認した の物件名を先に入れて記録するだけ（AIX の入力欄の先入れ・ブレインの材料に入らない）・2026-12-08 作業員C",
  PROPERTY_AGE_FROM_YEAR: "お客様が送った物件の資料の築年を年の形からも読むだけ（決定論の読み取り・値が埋まる）・2026-12-08 作業員C",
  CUSTOMER_PART_TYPES: "お客様の一通の部分の型の表（型と語彙だけ・どこからも読まれていない＝ブレインの材料に入る配線が無い。配線する時に印 customer_part を足してここから外す・2026-12-01 作業員A）",
  AIX_CHECK_DIRECT_NOW: "場面の行（aix-reply-set・AIX の推しと返信の向き）の timing を変えるだけ（ブレインの材料の1行ではない・効きは道の AIX で見る・2026-12-02 作業員A）",
  AIX_PICKUP_COND_WORDS: "AIX【物件ピックアップした】の2通目の材料の1行（ブレインの材料ではない・届きは送った記録 conditions_snapshot.condition_tiers_reason.words で見る・2026-12-02 作業員A）",
  AIX_PICKUP_AREA_ANCHOR: "AIX【物件ピックアップした】の2通目の材料の1行（ブレインの材料ではない・届きは conditions_snapshot.condition_tiers_reason.anchor で見る・2026-12-02 作業員A）",
  PREF_MAP_AIX_PICKUP: "AIX【物件ピックアップした】の材料にこだわりの地図の1行（ブレインの材料ではない・印は conditions_snapshot.pref_map_pickup）", // 2026-12-09 作業員C
  AIX_RECOMMEND_ROOMS_JO: "AIX【物件オススメ】の材料の1行（ブレインの材料ではない・届きはログ aix:recommend-size-judge で見る・2026-12-02 作業員A）",
  AIX_PICKUP_AREA_EXTRA_REASON: "AIX【物件ピックアップした】の2通目の材料の1行（ブレインの材料ではない・届きは conditions_snapshot.condition_tiers_reason.extra で見る・2026-12-02 作業員A）",
  AIX_TIER_FIT_LINE: "AIX【物件ピックアップした】【物件オススメ】の材料の1行（ブレインの材料ではない・届きは conditions_snapshot.condition_tiers_reason.fit とログ aix:recommend-size-judge の fit で見る・2026-12-02 作業員A）",
  PICKUP_SPEC_TIERS: "探す命令の1枚（automation_commands.payload.pickup_spec）に条件の段を載せるだけ（ブレインの材料ではない・届きはログ aix-action-items:pickup-spec と1枚の tiers で見る・2026-12-02 作業員A）",
  AIX_PROPERTY_FACTS_LINE: "AIX【物件オススメ】の材料の行（ブレインの材料ではない・効きは C の物差し scripts/audit-aix-pickup-text.ts の appeal で見る・2026-12-02 作業員A）",
  AIX_PROPERTY_FACTS_IMAGE: "AIX【物件オススメ】の材料の行に画像の行の設備を足すだけ（ブレインの材料ではない・効きは scripts/audit-aix-pickup-text.ts の appeal で見る・2026-12-02 作業員A）",
  AIX_EXAMPLE_NAME_MASK: "AIX のプロンプトの手本の名前・連絡先を伏せるだけ（ブレインの材料ではない・個人の情報の守り・2026-12-03 作業員A）",
  AIX_SEND_EMPTY_FALLBACK: "AIX の文が空の時の出口の守り（ブレインの材料ではない・届きはログ aix:send-empty-fallback で見る・2026-12-03 作業員A）",
  AIX_TIERS_INTENDED_LAYOUTS: "AIX【物件ピックアップした】の第二の段の照らしの間取りの出所を足すだけ（ブレインの材料ではない・届きは conditions_snapshot.condition_tiers_layouts_extra・2026-12-03 作業員A）",
  AIX_TIERS_IMAGE_LAYOUTS: "同上（送る画像の読みの間取り・届きは conditions_snapshot.condition_tiers_layouts_extra・2026-12-03 作業員A）",
  AIX_IMAGE_LEDGER_PREFETCH: "画像の読みを前倒しで始めて台帳の表に残すだけ（ブレインの材料ではない・届きはログ image-ledger:prefetch と image-ledger:prefetch-lookup の hit・sincePickSec・2026-12-03 作業員A）",
  AIX_PROPERTY_FACTS_LEDGER: "AIX【物件オススメ】の材料の行（ブレインの材料ではない・効きは C の物差し audit-aix-pickup-text の appeal・2026-12-03 作業員A）",
  BRAIN_AREA_OWN_WORDS: "ブレインの橋・条件ブレインの希望エリアの書き込みを止めるだけ（ブレインの材料ではない・効きはログ condition:area-own-words・2026-12-05 作業員A）",
  P4_AREA_OWN_WORDS: "P4 の希望エリアの書き換えを止めるだけ（ブレインの材料ではない・効きはログ P4:area-own-words と scripts/audit-p4-area-own-words.ts・2026-12-05 作業員A）",
  AIX_HEARING_KNOWN_TIERS: "AIX【条件ヒアリング】の導入文の材料の行（ブレインの材料ではない・効きはログ aix:hearing-known-tiers・2026-12-05 作業員A）",
  AIX_CHECK_TIERS: "AIX【物件確認した】の文の材料の行（ブレインの材料ではない・効きはログ aix:check-tiers・2026-12-05 作業員A）",
  AIX_REC_TIERS_MULTI: "AIX【物件オススメ】の材料の行（ブレインの材料ではない・効きはログ aix:rec-tiers-multi・2026-12-05 作業員A）",
  AIX_REC_TIERS_FROM_LEDGER: "AIX【物件オススメ】の材料の行（ブレインの材料ではない・効きはログ aix:rec-tiers-ledger と C の物差し audit-aix-pickup-text・2026-12-05 作業員A）",
  PICKUP_AUTO_ANALYZE_ALL: "売上サポの行の自動の画像の分析を回す範囲を広げるだけ（ブレインの材料ではない・効きは scripts/audit-pickup-understanding.ts の台所の欄と llm_usage_logs の pickup_image_analysis_auto_wide・2026-12-04 作業員A）",
  COUNTER_KITCHEN_FROM_ANALYSIS: "物件のカウンターキッチンの有無に画像の分析の字を足すだけ（ブレインの材料ではない・効きは scripts/audit-pickup-understanding.ts の counter_kitchen・2026-12-04 作業員A）",
  IMAGE_LEDGER_ROOM_JO: "画像の台帳の書き起こしに間取り図の部屋の帖の1行を足すだけ（ブレインの材料ではない・効きは scripts/measure-ledger-room-jo.ts と audit-rec-jo-ledger の誤削除の候補・2026-12-03 作業員A）",
  AIX_REC_JO_FROM_LEDGER_ONLY: "AIX【物件オススメ】1通目の出口で資料に字の無い帖数を外すだけ（ブレインの材料ではない・効きはログ aix:rec-jo-ledger と scripts/audit-rec-jo-ledger.ts・2026-12-03 作業員A）",
  PICKUP_AREA_UNSPECIFIED: "物件ピックアップの条件が揃ったかの数え方（hearing-form.pickupConditionsReady）を変えるだけ（ブレインの材料の1行ではない・効きは初回の道＝q481 で見る・2026-12-02 作業員A）",
  LIFELINE_RULE_V2: "返信の固定の決まりのブロック（REAL_ESTATE_RULES）の中の文の差し替え（読み込みの時に1回だけ決まる・材料の印の付く番が無い・2026-12-02 作業員A）",
  APPLICATION_IMAGE_CLASSIFY_ONLY: "申込以降のお客様の画像の書き起こしを止める（line-webhook の画像の読み取り・ブレインの材料に足す物ではなく、材料から個人の情報を外す守り・2026-12-02 作業員A）",
  STAFF_TODO_SILENT_FOLLOWUP: "やることリスト（cron）の追いの行だけ（スタッフの画面・ブレインの材料に入らない・#805）",
  CONDITION_TIERS_IMAGE: "条件の段（condition_tiers）にお客様の画像の書き起こしを足すだけ（ブレインの材料には PROPERTY_CONDITION_TIERS の印 condition_tiers で届く・2026-12-02 作業員D）",
  FORM_AREA_RAW_KEEP: "受信の時に埋まったフォームの⑤エリアを元の言葉のまま顧客の列に書くだけ（物件出しの検索の条件・ブレインの材料に入る配線は無い・2026-12-02 作業員D）",
  FORM_AREA_NOTE: "受信の時に埋まったフォームの⑤エリアの言い方を、顧客の列に条件の段の範囲（駅・区）と意味の欄で書くだけ（列の値・ブレインの材料ではない・2026-12-05 作業員L 2代目）",
  AIX_GREETING_COND_THANKS: "AIX の文の書き出しの挨拶を足さないだけ（出口の文字の扱い・ブレインの材料に入らない・2026-12-03 作業員D・名簿は merge-1203c で L2）",
  CONDITION_TIERS_AREA_DOT_TRIM: "エリアの節の頭・尻の「・」の切れ端を落とすだけ（条件の段の読み・ブレインの材料には PROPERTY_CONDITION_TIERS の印 condition_tiers で届く・作業員L2 8eca86665 #1079・2026-12-11 作業員C）",
  AREA_PLAN_MORE_FORMS: "エリアの範囲の読み（area_plan・条件の段）の言い方を足すだけ（ブレインの材料には PROPERTY_CONDITION_TIERS の印 condition_tiers で届く・2026-12-05 作業員D）",
  TIERS_AREA_PLAN: "拡張に返す area_plan（search-params）に条件の段の範囲を入れるだけ（物件検索の道具・ブレインの材料に入る配線は無い・2026-12-05 作業員D）",
  NG_POINTS_GROUNDED: "拡張に返す NG の欄（ng_points）を芯のある節だけに絞るだけ（欄の値・ブレインの材料は変えない・拡張の点と手順の表示が変わる・2026-12-02 夜 作業員D）",
  CONDITION_TIERS_SIZE_PLAN: "条件の段（condition_tiers）の間取りと広さの読みの中だけ（ブレインの材料には PROPERTY_CONDITION_TIERS の印 condition_tiers で届く・2026-12-04 作業員L 2代目）",
  CONDITION_TIERS_AREA_EXAMPLES: "条件の段（condition_tiers）のエリアの読みの中だけ（例の並び・範囲の言い方の強さ・ブレインの材料には PROPERTY_CONDITION_TIERS の印 condition_tiers で届く・2026-12-04 作業員L 2代目）",
  CONDITION_TIERS_BARE_UNITS: "条件の段（condition_tiers）の読みの中だけ（単位の無い数を欄の単位で読む・ブレインの材料には PROPERTY_CONDITION_TIERS の印で届く・2026-12-03 作業員D）",
  CONDITION_TIERS_NEWER_COLUMNS: "条件の段（condition_tiers）の読みの中だけ（フォームより後に変わった項目は列から・退役の理由は parts の why と formRetired に残る）・2026-12-05 作業員D",
  CONDITION_TIERS_SITES: "条件の段（condition_tiers）の API の出口だけ（エリアにサイトごとの駅・区の表記 area.sites を足す・ブレインの材料・今のキーは変えない・2026-12-05 作業員L 2代目）",
  RESOLVE_AREA_KNOWN_FIRST: "resolve-area の駅の読みの順番だけ（名簿に当たる駅は LLM の前に決まった計算で・既定 on の守り・ログ resolve-area:known-first・2026-12-05 作業員D）",
  KEEP_WARM_BUSY: "cron の温め（keep-warm）を込む時間帯だけ開くだけ（ブレインの材料に入らない・ログ keep-warm:busy と keep-warm:done の usd・2026-12-05 作業員D）",
  ACK_OPENER_EITHER: "返信の型の文の開口（「はい😊！！」の決め打ち）を緩めるだけ（下書きの指示の字・ブレインの材料ではない・2026-12-04 作業員D）",
  STALE_DAY_DRAFT_CLEAR: "cron で古い下書きを消すだけ（ブレインの材料に入らない・ログ stale-day-draft cleared）・2026-12-06 作業員D",
  LEDGER_APPLY_FORM_LABEL: "行動台帳の行の名前を変えるだけ（申込のフォーマット送付・台帳の表示）・2026-12-06 作業員D",
  SENT_IMAGE_FACT: "送信の後に行動台帳へ物件の送付を書くだけ（材料は台帳の行で届く・送信の口）・2026-12-06 作業員D",
  UNSEND_LOG: "送信取り消しの控え（message_unsends）を残すだけ（記録だけ）・2026-12-06 作業員D",
  LINE_WEBHOOK_GAPS: "受信の口で捨てていた通を残す・貯めるだけ（ログ line-webhook:other-type-saved）・2026-12-06 作業員D",
  SHARED_REF_GUARD_1121: "返信の文の置き換えを止めるだけ（書き手の後の出口・監査 scripts/audit-shared-property-ref.ts）・2026-12-06 作業員D",
  CUSTOMER_IMAGE_DEEP_READ: "お客様の画像の記録の空の欄を埋めるだけ（customer_image_records・ログ customer-image-deep-read）・2026-12-06 作業員D",
  CONDITION_TIERS_TIMEOUT: "条件の段の DB の読みの時間切れだけ（既定 on の守り・過ぎたらログの印 cond_tiers_timeout・2026-12-05 作業員D）",
  BRAIN_SHADOW_COMPARE: "影の比べの回しの入り切りだけ（本番の答え・材料は変えない・記録は shadow_brain_runs・2026-12-06 作業員A）",
  APPLY_READINESS_LEVEL_MARK: "ブレインの塊の記録 brain:blocks に申込の近さの段（applyLevel）を残し、連携の地図の read.apply_readiness を hot の番だけで割るだけ（記録だけ・本番の答えは変えない・印は無い・2026-12-09 作業員D #678）",
  CONDITION_FLOOR_MIN_STORE: "「〇階以上」の下限を列 floor_min に書くだけ（条件を書いた後の1か所・印は log floor_min_store／floor_min_stale・効きは列の埋まりと文との一致を目で・2026-12-09 作業員D）",
  CONDITION_FLOOR_MIN_READ: "物件出しの点数で、文に階の希望が無い時だけ列 floor_min を階の希望として足す（印は want の text「〇階以上（条件の列）」・効きは floor の希望の付いた候補の数・2026-12-09 作業員D）",
  VIEWING_LAPSE_DONE_CHECK: "日付の過ぎた内覧の予定を、実施の手がかり（その日を言うスタッフのお礼・AIX 内覧後の挨拶）があれば lapsed でなく done にするだけ（毎日の cron・印は無い・効きは log viewing:lapse-done と viewing_history の done/lapsed の数・2026-12-09 作業員D）",
  // 2027-01-02 作業員W2（#2253 Q4 の残り）: CONDITION_TIERS_TURN_AGE_SIZE は印 tiers_turn_age_size（on の時だけ）を持った＝ここから外した（condition_tiers の字数は off でも立つ）
  VIEWING_LAPSED_FROM_HISTORY: "地図の分かれ道「内覧が流れた」に渡す実施は未確認を、viewing_history の一番近い過ぎた内覧の日の行でも確かめる（done の行があれば開かない・印 lapsed_from_history＝値が変わった番・VIEWING_LAPSED_BRANCH が on の時だけ効く・2026-12-09 作業員D #621）",
  EXAM_QUALITY_METRICS: "試験の質の物差しを quality_daily（exam:*）と台帳に書くだけ（試験の係・本番の判断は変えない・印は無い・効きは毎晩の exam-quality.json・2026-12-09 作業員D）",
  CONDITION_KINDS_MORE: "条件の段と共通の条件の読みに 広さ・築年数・階・駅近 を足すだけ（築浅=築10年以内・駅近=徒歩10分以内は竹内さんの決め 12/09・広めは数なし・印は無い・効きは 30日の客の発言の監査・2026-12-09 作業員D）",
  CONDITION_RENT_NO_MAN: "共通の条件の読み（condition-reading）の家賃に万の無い上限を足すだけ（書き手・監査・ブレインの事前入力が同じ読みを使う・印は無い・効きは 30日の監査の2通・2026-12-09 作業員D）",
  BRAIN_SHADOW_MULTI_TARGET: "影の比べで1つの番に回す対象の数だけ（印の出た対象を最大3つ・off は共有・本番の答え・材料は変えない・2026-12-10 作業員D）",
  BRAIN_SHADOW_MULTI_PREFLIGHT: "影の比べの対象の選び方だけ（下見で候補をまとめて on にして印の出た対象を選ぶ・本番の答え・材料は変えない・2026-12-09 作業員D）",
  BRAIN_SHADOW_PROVIDER: "影の比べを DeepSeek で回すかの入り切りだけ（本番の答え・材料は変えない・off と on の両方を影の中で DeepSeek・2026-12-06 作業員A）",
  BRAIN_SHADOW_OPENAI_STAGE_UP: "影の比べの送り先だけ（段上げの候補の1本を本番と同じ OpenAI で off と on・provider=openai の行・本番の答え・材料は変えない・効きは朝の1行の作った／見送りの数・2027-01-01 作業員W1 #2185）",
  NEW_ARRIVAL_SENT_ROOM_ONLY: "売上サポの🆕新着の数え方だけ（スタッフの画面の数・ブレインの材料に入らない・効きは scripts/audit-new-arrival-room-only.ts・2026-12-06 作業員A）",
  ROLLOUT_STALE_OK: "段の表（rollout_overrides）の読み方だけ（前に読めた表を5分まで使う・冷えた起動の待ち・先読み）。部品の中身やブレインの材料は変えない・2026-12-03 作業員D",
  IMPORTANCE_FLOOR: "台帳の柱の列の並べ（竹内さんが答えた問いが指す行を床の帯へ置くか）だけ。ブレインの材料・文・AIX は変えない＝見込みの物差しを付けない（2027-01-01 統括役・台帳 #2242・KB 47a264e1）",
  ROLLOUT_WATCH_APPLY: "夜の見張り rollout-watch の戻しの門（悪化が2晩続いた時に段の表へ1段下を書くか）だけ。部品の中身やブレインの材料は変えない＝見込みの物差しを付けない（2027-01-01 統括役・台帳 #2236・KB ea6e70ef）",
  ROLLOUT_WATCH_SE_LINE: "夜の見張り rollout-watch の下げる線の決め方だけ（max(今の線, 2.5×SE) を2晩続けて・印の番は段の時から積む）。部品の中身やブレインの材料は変えない＝見込みの物差しを付けない（2026-12-24 W1・台帳 #1591）",
  FORECAST_WATCH_TURNS: "見込みの物差しの選び方と、細い見込みを pending から外す事だけ（見張りの番 watch:match_7d で判定・core:conductor_aix は記録だけ）。部品の中身やブレインの材料は変えない＝見込みの物差しを付けない（2026-12-24 W1・台帳 #1591）",
  LINK_WATCH_CHECK_FIRST: "見張り（link-brain-watch の確かめの順）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  LINK_WATCH_SECOND_WIDE: "見張り（link-brain-watch の2つ目の網）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  LINK_WATCH_REACTION_STRICT: "見張り（link-brain-watch の反応の読み）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  LINK_HUB: "見張り（customer-hub・link-brain-watch の束ね）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  PROMISE_DROP_WATCH: "見張り（cron の約束の落ちの見張り・やることリスト）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  STAFF_TODO_OLD_PROMISES: "スタッフの画面（やることリストの古い約束の行）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  UPDATE_KNOWLEDGE_TIME_BUDGET: "cron（update-knowledge の時間の枠）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  AUTO_STAR_BULK_CHUNK: "cron（auto-star-winners の束の大きさ）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  APPEAL_RECORD: "AIX の文の材料（aix-template-generate・訴求の記録）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  APPEAL_PLAN_READ: "AIX の文の材料（aix-template-generate・訴求の読み）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  AIX_ESTIMATE_IMAGE_ROLE: "AIX の動き（aix/action・見積の画像の役）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  LISTING_NAME_STRIP: "AIX・物件出しの物件名の整え（aix/action・property-pickups）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  MGMT_NIGHT_FC_TOMORROW: "出口（final-check の管理会社の時間の言い方）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  FC_BLUEPRINT_MARK: "出口（final-check の設計図の照らしの印）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  AUTO_GATE_REQUIRE_FC_STATE: "出口（自動送信の関所 auto-reply-policy）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  DECISION_SOURCE_UNLABELED: "判断の記録の名札だけ（brain-core の記録・材料ではない）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  ROUTE_DIGEST: "判断の記録（brain-decision-ledger の digest に道を書く）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  REPLY_DIRECTION_RECORD: "記録だけ（返信の向きの控え）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  COUNTER_KITCHEN_IMAGE_READ: "物件出しの道具（property-brain の画像の読み）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  REACH_SIZE: "物件出しの道具（prop-brain-daily）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  REQUIREMENT_SIZE: "物件出しの道具（requirement-strength）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  REQUIREMENT_SIZE_JUDGE: "物件出しの道具（property-brain・requirement-strength）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  ASK_PROGRESS: "台帳だけ（送信・AIX の記録の時に頼み事の進みを書く）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  LEDGER_PROMISE_DUE_TEXT: "台帳だけ（行動台帳の約束の期日の字）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  AIX_ITEM_CLOSE_STRICT: "台帳だけ（AIX の項目を閉じる決まり）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  PROMISE_CALENDAR_CLOSE_WIDE: "台帳だけ（約束の暦を閉じる網）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  EXAM_CLOUD: "試験（exam-cloud）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  EXAM_SEQ_SCORE: "試験（採点の並び・app に読む所なし）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  CUSTOMER_IMAGE_ROUTE_1115: "受信の口（line-webhook の画像の振り分け）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  LINE_WATCH_GEN_NOTE: "見張り（下書きを見張りの materials に控える）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  WATCH_AIX_RECORD_V2: "見張り（AIX の記録の読み・line-watch-eval）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  WATCH_WRITER_DEVICE_FIRST: "見張り（書き手の判定・line-watch-eval）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  WATCH_COMPOSE_PLAN: "見張り（compose-plan-watch）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  AIX_SHOULD_BE_HAND_V2: "見張り（AIX であるべき番の網・aix-should-be）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  PROPERTY_THREAD_PREFIX_NAME: "画面の表示（物件のスレッドの名前）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  DEAL_STAGE_BEFORE_APPLY: "成約の記録の数え方（deal-outcome の段）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  DEEPSEEK_AUTO_USAGE: "費用の記録（llm-usage-recorder）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  ESTIMATE_RECORD_COST_ITEMS: "見積の記録（estimate-profit・費用の項目）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
  // 2026-12-23 統括役（switch-mark-coverage が 12/11 から main で赤のままだった直し）: 材料の行を足さない8本は、何で効きを見るかを書いて外す
  BROUGHT_ESTIMATE_KEEP_PROMISE: "2段の持ち込みの見積（brought_estimate）の2択の絞りの出口（two-choice narrowPromiseOrNow）で約束のままにするだけ・材料の行ではない・効きは道（AIX【見積書送る】／約束の返信）の比べで見る（作業員R2 12/12・#598）",
  CHECK_SOURCE_AXIS: "ブレインの出力の欄の注記（checkSourceSchemaNote・on の回は全部の番に届く）と出口のピッカー選び（brain-check-pattern・aix-taxonomy・判断の手本の言い換え）・材料の行ではない・効きは AIX の check_pattern の比べで見る（W2 12/16）",
  DOC_FACT_AIX: "ブレインの決まった計算の決め（rule:confirm_topic_in_material）の出口を AIX【物件確認した→物件について】に変えるだけ・材料の行ではない・効いた番は判断の記録の decisionSource の +doc_fact_aix で見る（W2 12/16・brain-core）",
  EQUIP_WANT_ALIAS_WIDE: "条件の読み（parseEquipmentWants）の設備の言い換え・物件出し（pickup-equipment・property-brain judge）が主でブレインには条件のまとめを通して入るだけ・効きは物件出しの採点と条件の読みの試験で見る（作業員D 12/11）",
  FLOOR_NG_SECOND_READ: "条件の読み（parseEquipmentWants）の「2階NG」の読み・物件出しが主でブレインには条件のまとめを通して入るだけ・効きは物件出しの採点と条件の読みの試験で見る（作業員D 12/11・KB 938a4611）",
  MGMT_FACT_CHECK_DIRECT: "出口の分かれ（aix-check-direct・昼の会社の事実の問いで約束を挟まず AIX【確認した→管理会社に確認した】）だけ・材料の行ではない・効きは道（AIX／約束の返信）の比べで見る（作業員R2 12/12）",
  VIEWING_ACK_DATE_CLOSE: "下書きの締めの形（本日／明日／M/D は何卒）を変えるだけ・材料の行ではない・効きは下書きの文の締めで見る（W1 12/13・竹内さんの決め b9c483c5）",
  VIEWING_CLOSE_EXPIRE: "内覧の日付の締めの下書きの「いつまで正しいか」と generate-pending-drafts での作り直しだけ（cron）・材料の行ではない・効きは消して作り直した下書きの数で見る（W1 12/15）",
  GREETING_OVERNIGHT_CONTINUATION: "挨拶の行の決め（greeting.resolveGreeting・aixContinuationSkip）と cron の下書きに挨拶を足すだけ・材料の行ではない・効きは下書きの挨拶の有無とログ overnight-greeting-fixup で見る（W1 12/24・竹内さんの決め c6b63c7d）",
  RETURNING_OPENING_WIDE: "久しぶりのお客様の最初の返事の挨拶の行の決めだけ（greeting.resolveGreeting）・材料の行ではない・効きは下書きの書き出しで見る（W1 12/24・竹内さんの決め ed425c2f）",
  REPLY_BREAKS_BY_LENGTH: "返信の出口で空行（空白）だけを整える（reply-breaks・字は消さない）・材料の行ではない・効きは出口の記録 breaksByLength で見る（W1 12/24・竹内さんの決め ad98546a）",
  // 2027-01-02 作業員W2（#2253 の3歩目の続き・統括役の決め 01/02）: app に名が無い試験の道具のスイッチ 10（作ったまま off・本番のブレインの材料ではない＝受け持ち表の外）
  EXAM_GUARD_SKIP_NEVER_PASSED: "試験の道具だけ（scripts/exam-conductor.ts・一度も合格していない守りを外す試験の手前の点検・app に読む所なし）・ブレインの材料に入らない（#1619）",
  EXAM_STAGE_FROM_PROBLEM: "試験の道具だけ（scripts/brain-exam.ts・試験の段を問題の本当の段にする・app に読む所なし）・ブレインの材料に入らない（#1520）",
  EXAM_NIGHT_BASE_FIRST: "試験の道具だけ（scripts/exam-conductor.ts・夜の基準を先に流す・app に読む所なし）・ブレインの材料に入らない（#1621）",
  EXAM_NIGHT_PLAN: "試験の道具だけ（scripts/exam-conductor.ts・晩の積み計画から積む・app に読む所なし）・ブレインの材料に入らない（#1657）",
  EXAM_NIGHT_BASE_FOLLOW: "試験の道具だけ（scripts/exam-conductor.ts・基準の後追い・app に読む所なし）・ブレインの材料に入らない（#1658）",
  CONDUCTOR_LESSONS_FROM_EXAM: "試験の道具だけ（scripts/exam-lessons-shadow.ts・試験から統括の教訓の下書きを作る・app に読む所なし）・ブレインの材料に入らない（#1661）",
  EXAM_ADD_SKIP_BRAIN_NULL: "試験の道具だけ（scripts/exam-conductor.ts・一度も解けない問題を積む前に外す試験の手前の点検・app に読む所なし）・ブレインの材料に入らない（#1618）",
  EXAM_COMPARE_LINE_EFF: "試験の道具だけ（scripts/exam-conductor.ts・比べた問題の線の判定・app に読む所なし）・ブレインの材料に入らない（#1620）",
  EXAM_AUTO_BASELINE: "試験の道具だけ（scripts/build-exam-foundation.ts・試験の基準を自動で積む・app に読む所なし）・ブレインの材料に入らない（#1656）",
  EXAM_PROBLEM_RAG: "試験の道具だけ（scripts/exam-problem-rag.ts・試験の問題を近さで選ぶ記録・app に読む所なし）・ブレインの材料に入らない（#1660）",
  // 2027-01-02 作業員W2（#2253 Q4 の残り・統括役の決め 01/02 10時台「ア＝試験の道具として外す」・#1104）: 網（screening-sensitive）に通す前に取り除く、こちらの決まった文の足し分。
  //   試験（LLM_TEST_MODE=deepseek-all）の中では既定 on で、試験の比べが網で片側だけ壊れるのを防ぐ道具。ブレインの材料・判断は変えない＝off/on の効きを試験の印で分けない。
  //   注: app で読む（app/lib/screening-static-texts-extra.ts）。本番で on にすると網に当たる呼び出しの行き先が変わる＝本番の段上げはこの印の点検の外で別に決める
  SCREENING_STATIC_TEXTS_EXTRA: "試験の道具だけ（app/lib/screening-static-texts-extra.ts・試験の中では既定 on＝網に通す前にこちらの決まった文を取り除く・本番で上げる時は網の行き先の変わりを別に決める）・ブレインの材料に入らない（#1104）",
  BRAIN_HEALTH_LEDGER: "台帳・点検だけ（app に読む所なし）（ブレインの材料に入らない・2026-12-07 作業員D（ブレインへの届きの振り分け・統括役の決め・読む所から））",
};
export function coveredSwitches(): Set<string> {
  const r = SWITCH_REACH as Record<string, { mark?: string; needs?: string[] }>;
  return new Set([...Object.keys(SWITCH_TARGET_MARK), ...Object.keys(SNAPSHOT_NEED), ...Object.entries(r).filter(([, v]) => v.mark || v.needs?.length).map(([k]) => k), ...Object.keys(MARK_EXEMPT), ...Object.keys(writerMarkTable()) /* 2026-12-01 作業員L: 書き手・AIX の文の段の印（A の SWITCH_WRITER_MARK）も印のある物に数える */]);
}
export function loadAllowlist(file = ALLOWLIST_FILE): Set<string> {
  try { return new Set((JSON.parse(readFileSync(file, "utf8")) as { switches?: string[] }).switches ?? []); } catch { return new Set(); }
}
/** 2027-01-02 作業員W2（#2253 の4歩目・問1＝ア）: 2枚目の許しの一覧＝今ある段で読む既定 off の印なし（名→理由・警告だけ・ここに足さない＝新しいスイッチは印を付ける） */
export const STAGED_ALLOWLIST_FILE = join(__dirname, "lib", "switch-mark-allowlist-staged.json");
export type StagedAllowFile = { note: string; at: string; n: number; switches: Record<string, string> };
export function loadStagedAllowlist(file = STAGED_ALLOWLIST_FILE): Map<string, string> {
  try { return new Map(Object.entries((JSON.parse(readFileSync(file, "utf8")) as StagedAllowFile).switches ?? {})); } catch { return new Map(); }
}
/** 印の点検の許し（1枚目 ∪ 2枚目） */
export function loadAllAllowlists(): Set<string> { return new Set([...loadAllowlist(), ...loadStagedAllowlist().keys()]); }
/** 印の点検に入れる既定 off の全部（app/lib の env で読む形 ∪ 段で読む既定 off） */
export function markCheckSwitchesNow(appLibDir = join(__dirname, "..", "app", "lib")): string[] {
  return markCheckSwitches(offSwitchesInDir(appLibDir), stagedOffNames(STAGED_SWITCHES));
}

if (require.main === module) (async () => {
  const off = offSwitchesInDir(join(__dirname, "..", "app", "lib"));
  // 2027-01-02 作業員W2（問1＝ア）: 印の点検は env で読む形 ∪ 段で読む既定 off・許しは2枚（受け持ち表の関所の数は今まで通り env で読む形だけ）
  const offAll = markCheckSwitchesNow();
  const cov = markCoverage(offAll, coveredSwitches(), loadAllAllowlists());
  console.log(`（印の点検: env で読む形 ${off.length}・段で読む既定 off ${stagedOffNames(STAGED_SWITCHES).length}・合わせて ${offAll.length}）`);
  console.log(`既定 off のスイッチ ${offAll.length}: 印・要る材料あり ${cov.covered.length}・印なし（今ある物・警告）${cov.allowed.length}・印なし（新しい・止める）${cov.fresh.length}${cov.fresh.length ? `（${cov.fresh.slice(0, 10).join(",")}）` : ""}`);
  // 2026-12-07 作業員L 2代目（統括役の頼み 2）: 段上げの前の関所（受け持ち表に行があるか）を既定 off のスイッチ全部に当てた数（関所は audit-night-results の自動で on の判定に入る）
  const dg = switchDutyGate(off, { targetMark: SWITCH_TARGET_MARK, ownRows: OWN_ROWS, duty: CONDUCTOR_DUTY, exempt: MARK_EXEMPT });
  console.log(switchDutyLine(dg));
  console.log(dutyCoverageRateLine(dg).line);
  // 12/07 の名簿（警告だけの古いスイッチ）を書く（初回だけ・以後は足さない）
  if (process.argv.includes("--write-duty-baseline")) {
    const f = join(__dirname, "..", DUTY_BASELINE_FILE);
    if (existsSync(f)) console.log("受け持ち表の名簿は既にある＝足さない（新しいスイッチは表に載せてから on）");
    else { writeFileSync(f, JSON.stringify({ note: "2026-12-07 作業員L 2代目（統括役の決め）: この時点で受け持ち表に行の無い既定 off のスイッチ（段上げの関所は警告だけ）。ここに足さない＝12/08 以降の新しいスイッチは表に載せてから on。表に載せたら消してよい", switches: dg.stop.map((x) => x.sw).sort() }, null, 1)); console.log(`書いた: ${f}`); }
  }
  if (process.argv.includes("--duty")) for (const x of dg.stop) console.log(`  ・${x.sw}: ${x.why}`);
  // 2枚目の許しの一覧（今ある段で読む印なし・理由つき）を書く（初回だけ・以後は足さない）
  if (process.argv.includes("--write-staged-allowlist")) {
    if (existsSync(STAGED_ALLOWLIST_FILE)) console.log("2枚目の許しの一覧は既にある＝足さない（新しい段で読むスイッチには印を付ける決まり）");
    else {
      const fresh = markCoverage(offAll, coveredSwitches(), loadAllowlist()).fresh;
      const walk = (d: string, out: string[] = []): string[] => { for (const f of readdirSync(d)) { if (f === "__tests__" || f === "node_modules") continue; const p = join(d, f); if (statSync(p).isDirectory()) walk(p, out); else if (/\.tsx?$/.test(f) && !/switch-stage\.ts$/.test(f)) out.push(readFileSync(p, "utf8")); } return out; };
      const app = walk(join(__dirname, "..", "app")).join("\n");
      const byName = new Map(STAGED_SWITCHES.map((s) => [s.name, s]));
      const switches = Object.fromEntries(fresh.map((sw) => [sw, stagedAllowReason({ loadTimeOnly: !!byName.get(sw)?.loadTimeOnly, inAppOutsideStage: new RegExp(`(?<![A-Z0-9_])${sw}(?![A-Z0-9_])`).test(app) })]));
      const body: StagedAllowFile = { note: "2027-01-02 作業員W2（#2253 の4歩目・統括役の決め 問1＝ア）: 段で読む既定 off を印の点検に入れた時に、今ある印の無いスイッチ（警告だけ）。ここに足さない＝新しく段で読むスイッチを足す時は material_marks の印と SWITCH_TARGET_MARK を付ける", at: "2027-01-02", n: fresh.length, switches };
      writeFileSync(STAGED_ALLOWLIST_FILE, JSON.stringify(body, null, 1) + "\n");
      console.log(`2枚目の許しの一覧を書いた: ${fresh.length}本`);
    }
  }
  if (process.argv.includes("--write-allowlist")) {
    if (existsSync(ALLOWLIST_FILE)) { console.log("許しの一覧は既にある＝足さない（新しいスイッチには印を付ける決まり）"); }
    else { writeFileSync(ALLOWLIST_FILE, JSON.stringify({ note: "2026-11-27 作業員L: この時点で既定 off で印の無いスイッチ（警告だけ）。ここに足さない＝新しいスイッチは material_marks の印と SWITCH_TARGET_MARK を付ける（統括役の決め）", switches: [...cov.allowed, ...cov.fresh].sort() }, null, 1)); console.log(`書いた: ${ALLOWLIST_FILE}`); }
  }
  if (process.argv.includes("--order")) {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
    const no = new Set([...cov.allowed, ...cov.fresh]);
    const { data } = await sb.from("work_items").select("id, switch_name, stage, priority, title, updated_at").not("switch_name", "is", null).in("stage", ["built_off", "testing", "passed", "todo", "building"]).limit(2000);
    const STAGE_W: Record<string, number> = { passed: 0, testing: 1, built_off: 2, building: 3, todo: 4 };
    const rows = ((data ?? []) as Array<{ id: number; switch_name: string; stage: string; priority: number | null; title: string; updated_at: string }>).filter((r) => no.has(r.switch_name))
      .sort((a, b) => (a.priority ?? 9) - (b.priority ?? 9) || (STAGE_W[a.stage] ?? 9) - (STAGE_W[b.stage] ?? 9) || a.updated_at.localeCompare(b.updated_at));
    const top = Number(process.argv.find((a) => a.startsWith("--top="))?.slice(6) ?? "20") || 20;
    console.log(`\n印を足す順番（印なし ${no.size} のうち off のまま台帳に並ぶ ${rows.length}・値打ち＝台帳の優先→段（passed・testing・built_off の順）→古い順）:`);
    for (const r of rows.slice(0, top)) console.log(`- #${r.id} p${r.priority ?? "-"} [${r.stage}] ${r.switch_name}: ${String(r.title).slice(0, 50)}`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
