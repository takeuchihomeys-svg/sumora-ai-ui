// app/lib/switch-stage.ts — スイッチを段階（rollout の stageOn）で読む読み口（2026-11-27 作業員A・#813 の続き）
//
// 竹内さんの決め 11/27「段階で読む形に移して、悪化したら自動で戻す（推奨）・env は書き換えない」。
//   これから on にする部品は env の "on" ではなく stagedOn で読む。夜の見張り（rollout-watch）が悪化を見たら rollout_overrides に1段下を書き、ここがそれを読む。
// 番ごとの入れ物: ブレイン（analyzeConversation）と generate-reply の入口で prepareSwitchStage(会話 id) を1回呼ぶ。
//   入れ物には会話 id と rollout_overrides（1分の控え）が入る。stagedOn は同期のまま入れ物を読む（今の xOn(env) の形を崩さない）。
// 落とし所（統括役の条件 11/27 ①）: 表が読めない（DB の失敗・時間切れ・鍵が無い・画面）時は表を空にする＝今と同じ env だけの答え。
//   表の読みは PREPARE_TIMEOUT_MS で打ち切り、返信やブレインを待たせない。1番につき1回（入れ物に入っていれば読まない）。
// 今と同じ答えになる理由: rollout.stageOf は `<NAME>=on` を all・`=off` を off と読み、表が空で `<NAME>_STAGE` が無ければ env だけで決まる。
//   既定 on の部品（`!== "off"`）は defaultStage=all で、既定 off の部品（`=== "on"`）は defaultStage=off で、今の読み手と同じ答え（テストで env の組すべてを比べる）。
import { AsyncLocalStorage } from "node:async_hooks";
import { stageOn, loadRolloutOverrides, lastKnownOverrides, rolloutStaleOk, noteColdEmptyServed, type RolloutOverride, type Stage } from "./rollout";

type Env = Record<string, string | undefined>;
export type SwitchStageCtx = { conversationId: string | null; overrides: RolloutOverride[]; loadedAt: number; fellBack: boolean };
// 2026-12-06 作業員A（影の比べの DeepSeek・BRAIN_SHADOW_PROVIDER）: 入れ物は globalThis に1つだけ置く。fetch の包み（instrumentation）とルートが別の束になると、
//   モジュールごとの new では包みの側が影の印を読めず「静かに壊れる」（deepseek-scope.ts と同じ形）。中身・読み方は今までと同じ
const ALS_KEY = "__sumoraSwitchStageAls";
const als: AsyncLocalStorage<SwitchStageCtx> = ((globalThis as unknown as Record<string, AsyncLocalStorage<SwitchStageCtx> | undefined>)[ALS_KEY] ??= new AsyncLocalStorage<SwitchStageCtx>());
export const PREPARE_TIMEOUT_MS = 300;
/** 冷えた起動の1回目だけの待ち（ROLLOUT_STALE_OK=on の時・2026-12-03 作業員D）。手元の実測で冷えた表の読みは 0.4〜1.2秒 */
export const COLD_PREPARE_TIMEOUT_MS = 1500;

/** 段階で読む名簿（rollout-watch が見張る・移した順に足す）。defaultStage はコードの既定（今の読み手の既定と同じにする） */
// loadTimeOnly: 読み込み時の定数で読む（段の yuma・pct が効かない）印（2026-12-08 作業員C）。上げる人は all か env で
//   2026-12-23 作業員W1（統括役の決め C・台帳 #1473 の続き）: 印の名は表（rollout_overrides）を見ず env／コードの既定だけで読む（stagedOn・入れ物の中でも外でも同じ答え）。
//   読み込み時の定数（プロンプトの固定部）は表が読めない時に作られる事があり（本番 12/23: 214回中105回 env だけ）、番ごとの読みだけ表の段になると
//   プロンプトと受け取りが食い違う。上げる・戻すは env（Vercel）で。表に行を書く道具（段上げの候補・試験からの自動 on・夜の見張りの戻し）は loadTimeOnlyRefusal で断る
export const STAGED_SWITCHES: ReadonlyArray<{ name: string; defaultStage: Stage; codeDefaultOnDay?: string; loadTimeOnly?: true }> = [
  // 2026-11-27 移す1・2本目（統括役の条件: 明日の push で本番に出して1日見てから残りを移す）。どちらも env=on（brain_switch_versions に 11/03 から）＝all に上がった日は版の記録から
  { name: "BRAIN_RAG_STATE_FILTER", defaultStage: { kind: "all" } },
  { name: "BRAIN_DIGEST_SITUATION", defaultStage: { kind: "all" } },
  // 2026-11-27 今日作った既定 off の部品（stage-coverage の点検で「新しいスイッチを env だけで読む」と出た物・on にした時に夜の見張りが戻せるように）
  { name: "AFTER_DECISION_RECORDS", defaultStage: { kind: "off" } },
  { name: "PICKUP_SPEC_SHARED", defaultStage: { kind: "off" } },
  { name: "SEARCH_CONDITION_VIEW", defaultStage: { kind: "off" } },
  { name: "SHADOW_REACH", defaultStage: { kind: "off" } }, // #823 影の届き（記録だけ）
  { name: "CHECK_NOW_POSSIBLE_LINE", defaultStage: { kind: "off" } }, // #821 今確かめられるか
  { name: "PICKUP_FIT_NOW_LINE", defaultStage: { kind: "off" } }, // #821 送れる候補が今の条件にも合うか
  { name: "VACATE_VIEWING_HOLD_FIRST", defaultStage: { kind: "off" } }, // #830 退去予定の部屋の内覧が7日以内なら申込で抑える（材料・10/28 から env だけで読んでいた）
  { name: "SILENT_SINCE_OURS_LINE", defaultStage: { kind: "off" } }, // #805 こちらの連絡の後の返事の止まり（事実だけ）
  { name: "ROUTE_MOVE_IN_LATER_SPLIT", defaultStage: { kind: "off" } }, // #737 入居時期が先の次の一手を入居までの日数で2つに（竹内さん 11/28・110日）
  { name: "MOVE_IN_LATER_BRANCH_110", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W3（#737）: farMoveIn の無い読み手（customer-hub・link-conductor）の分かれ道 入居時期が先 を約110日より先・早めでも可でない時だけ開く（ブレインの道は変えない）
  { name: "VIEWED_STATE_LINE", defaultStage: { kind: "off" } }, // #739 内覧後の駅の状態（事実だけ）
  { name: "ROUTE_ESTIMATE_NEXT_REPLY", defaultStage: { kind: "off" } }, // #804 見積の駅の次の一手の候補を返信へ
  { name: "AIX_BRAIN_READ_CARD", defaultStage: { kind: "off" } }, // #827 AIX ボタンの文作りにブレインの読みの札
  { name: "AIX_READ_CARD_FIRST_RESULT_AIMS", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W1（#827 c の2）: 物件確認した の1通目の札の目的・中期を、確認の結果のピッカーの表（竹内さんの決めだけ・KB id 付き・check-result-aims）から。LLM なし
  { name: "COMPANY_FACT_AREA_ALL_PREFS", defaultStage: { kind: "all" } }, // 2026-12-16 作業員W1（stage-coverage の落ち・統括役の頼み）: env だけで読んでいた既定 on を名簿へ（既定 all＝動きは変えない）。府外の網46都道府県（company-facts・12/15 W2）
  { name: "DESK_CARD_SCREENING_MORNING", defaultStage: { kind: "all" } }, // 2026-12-16 作業員W1（stage-coverage の落ち・統括役の頼み）: env だけで読んでいた既定 on を名簿へ（既定 all＝動きは変えない）。札の網の朝の1行（記録だけ・12/15）
  { name: "FC_RULE_CITE_RECORD", defaultStage: { kind: "all" } }, // 2026-12-16 作業員W1（stage-coverage の落ち・統括役の頼み）: env だけで読んでいた既定 on を名簿へ（既定 all＝動きは変えない）。最終の点検の RULE_VIOLATION の出所の記録（記録だけ・12/12 C2）
  { name: "LEDGER_LAG_WATCH", defaultStage: { kind: "all" } }, // 2026-12-16 作業員W1（stage-coverage の落ち・統括役の頼み）: env だけで読んでいた既定 on を名簿へ（既定 all＝動きは変えない）。台帳だけ遅れの照らし（記録だけ・12/12）
  { name: "LINE_WATCH_EVAL_V2", defaultStage: { kind: "all" } }, // 2026-12-16 作業員W1（stage-coverage の落ち・統括役の頼み）: env だけで読んでいた既定 on を名簿へ（既定 all＝動きは変えない）。見張りの一致の物差し V2（記録だけ・12/13 W2）
  { name: "OVERRIDE_WATCH_MORNING", defaultStage: { kind: "all" } }, // 2026-12-16 作業員W1（stage-coverage の落ち・統括役の頼み）: env だけで読んでいた既定 on を名簿へ（既定 all＝動きは変えない）。朝の上書きの見張り（記録だけ・12/12）
  { name: "STAGE_UP_CANDIDATES_WATCH", defaultStage: { kind: "all" } }, // 2026-12-16 作業員W1（stage-coverage の落ち・統括役の頼み）: env だけで読んでいた既定 on を名簿へ（既定 all＝動きは変えない）。段上げの候補の朝の1行（記録だけ・12/12 R4）
  { name: "WRITER_PART_MARKS", defaultStage: { kind: "all" } }, // 2026-12-16 作業員W1（stage-coverage の落ち・統括役の頼み）: env だけで読んでいた既定 on を名簿へ（既定 all＝動きは変えない）。#884 書き手の側の印（記録だけ・12/12）
  { name: "AIX_CM_UNAVAIL_NAME_FIRST", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W1（統括役の頼み）: 物件確認した の会話を合わせる道の「物件なかった」の冒頭を 25714f9b と同じ順（物件名→property_names 1件→台帳→件数）。LLM なし（check-cm-opening）
  { name: "ADAPT_NO_PICKUP_PROMISE", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W1（統括役の頼み・根本の③）: 物件確認した の会話を合わせる言い直しの指示から、探す約束を足させる例を外す（10/01 の決め・90日でスタッフが69%消す）。LLM の指示だけ（adapt-promise）
  { name: "AIX_READ_CARD_FIRST_AIMS_LIVE", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W1（#827 c）: 物件確認した の1通目の札にも、記録に目的・中期が無い時だけ最後のお客様の連投から作る（AIMS_LIVE と同じ決まった計算・LLM なし・AIX_READ_CARD_FIRST が on の時だけ）
  { name: "AIX_READ_CARD_AIMS_LIVE", defaultStage: { kind: "off" } }, // 2026-12-06 作業員A（#796 案A）: 札（AIX_BRAIN_READ_CARD）の目的・中期が記録に無い時に最後のお客様の連投からその場で作る（AIX の番は turn_aims_after が残らない・直近2日 4/22）
  { name: "AIX_READ_CARD_NARROW", defaultStage: { kind: "off" } }, // 2026-12-06 作業員A（#796 案A）: 札を目的・中期・こちら側の状態だけに絞る（AIX_SECOND_DECIDED がこちら側を渡す時は重ねない）
  { name: "AIX_READ_CARD_FIRST", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（#827）: 札を AIX【物件確認した】の1通目（aix/action）にも渡す（結果・金額は入力のまま）
  { name: "REPLY_HINT_RESPECT_SAID", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（effba46a・竹内さん）: ✨の指定生成モードの欄が「もう言った事」を上書きしない・こだまの開口にしない
  { name: "BRAIN_BEFORE_GENERATE_GRACE", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（effba46a・竹内さん）: 画面で押した生成の前のブレインを、25秒の打ち切りの後も最大10秒待つ（T3 で材料を落とさない）
  { name: "PENDING_CHECK_ANSWERED_GUARD", defaultStage: { kind: "off" } }, // #829 文で答えた確認タスクを確認中から外す（generate-reply）
  { name: "APPLY_ROUTE_NEXT_BY_TURN", defaultStage: { kind: "off" } }, // #617（#870 で移した）番ごとに地図の次の一手を選び直す
  { name: "APPLY_ROUTE_NEXT_SHADOW_MARK", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W3（#617 の振り分け）: APPLY_ROUTE_NEXT_BY_TURN が off の番でも、選び直しが当たる番に根拠と印 route_next_by_turn_shadow だけ付ける（記録だけ・材料の文は変えない・影の比べと試験の問題選びを当たる番に絞る）
  { name: "CHECK_ORDER_GUIDE", defaultStage: { kind: "off" } }, // #151（#870 で移した）確かめる順番となぜの1行（竹内さんの P0 7d6fe3eb）
  { name: "ACK_PICKUP_AIX_PATH", defaultStage: { kind: "off" } }, // #612（#870）約束の後のお礼で AIX【物件ピックアップした】への道
  { name: "STAFF_PROMISE_C_NOTE_FOLLOW", defaultStage: { kind: "off" } }, // 2026-12-27 W1（#598 柱6）: 約束の材料の行に退役した決定 C の1文を入れない（ack-exhausted-reply と同じ読み・同じ行の A2 と食い違わない）
  { name: "AIX_SET_ACK_TURN", defaultStage: { kind: "off" } }, // 2027-01-02 統括役（#2307・竹内さん 01/02「AIX セットして…返信してない部分」）: 約束の返信は済み・お客様はお礼だけの番の見分けを1つにし、材料の1行・2段・見積の書き換え・出口の守りに同じ物を渡す（aix-set-ack）
  { name: "CHAIN_INSIGHT_LINE", defaultStage: { kind: "off" } }, // #800（#870）連鎖の型の見立ての1行
  { name: "PICKUP_WHY_TO_BRAIN", defaultStage: { kind: "off" } }, // #511（#870）物件を選んだ理由を LINE のブレインへ
  { name: "EQUIPMENT_WISH_LOOKUP", defaultStage: { kind: "off" } }, // #132（#870）設備の希望を物件の記録から引く・決め KB 107e2f8b
  { name: "FIRST_CONTACT_READY_TWO_STAGE", defaultStage: { kind: "off" } }, // #36（#870）初回の条件がそろった番の2段
  { name: "SCREENING_SIGNAL_BRAIN_FIRST", defaultStage: { kind: "off" } }, // #169（#870）審査の合図はブレインを先に
  { name: "APPLY_ROUTE_ACK_SETUP_NOT_TODAY", defaultStage: { kind: "off" } }, // #870 段取りの後のお礼で内覧が2日以上先（APPLY_ROUTE_NEXT_BY_TURN の中）
  { name: "APPLY_ROUTE_GREETING_SENT_SKIP", defaultStage: { kind: "off" } }, // #870 今日ご挨拶を送った内覧予定の番は次の一手からご挨拶を外す
  { name: "APPLY_ROUTE_BACKPLAN", defaultStage: { kind: "off" } }, // #870（#745）申込から逆算した計画
  { name: "BRAIN_DEMOTE_ANSWERABLE_DIRECT", defaultStage: { kind: "off" } }, // #870（#821）答えられる問いの上書きを下げる
  { name: "BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3", defaultStage: { kind: "off" } }, // #870（#821）日時の希望の S3 の上書きを下げる
  { name: "BRAIN_DEMOTE_SIGNAL_GUARANTOR", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W1（決め打ち→ブレイン基準）保証会社の問いの信号 signal:scene_S3_guarantor だけ下げる・竹内さん 9/15 の決め＝聞いてから
  { name: "BRAIN_DEMOTE_BROUGHT_ESTIMATE", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W1（竹内さん「ブレインに任せる」）持ち込みの見積の2段と two_choice_narrow(estimate) を当てず材料の1行に
  { name: "BRAIN_DEMOTE_WORK_SUPPORT", defaultStage: { kind: "off" } }, // 2026-12-23 作業員W1（#1461・竹内さんの決め 730c727e）アリバイ会社の問いの「お仕事面サポート」の返信の書き換えを当てずブレインの AIX のまま
  { name: "BRAIN_DEMOTE_SIGNAL_ROOM_PHOTO", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W1（KB d4d7b2cf 竹内さん「室内写真もブレインに任せる」）signal:scene_S11_room_photo だけ下げる＋材料の1行
  { name: "AIX_ITEM_KEEP_SAME_TURN", defaultStage: { kind: "off" } }, // 2026-12-17 作業員W1（統括役の依頼）お客様の新しい発言が無いまま同じ番の読み直しで「AIX なし」に揺れても、物件確認・物件を送る要対応を閉じない（初回は FIRST_CONTACT_PAIR）
  { name: "AIX_ITEM_KEEP_PENDING_CHECK", defaultStage: { kind: "off" } }, // 2026-12-18 作業員W1（統括役の依頼）新しい発言（物件の URL・画像の追加）に確認の約束で返信した番（2段 check・ブレインの目的 confirm_promise・台帳の確認の約束 未報告）は【物件確認した】の要対応を閉じない
  { name: "MIXED_PROMISE_RESULT_SPLIT", defaultStage: { kind: "off" } }, // 2026-12-18 作業員W1（竹内さんの決め「中身で分ける」）1通に確認の約束と結果が混ざった返信は、約束した物件と結果の物件が別なら【物件確認した】の要対応を本文で済みにしない
  { name: "AIX_PICKER_MOVE_1219", defaultStage: { kind: "off" } }, // 2026-12-19 作業員W1（竹内さんの決め 8ede0717・187445ce）AIX ツールの画面: 管理会社に確認した→募集状況について を外す・近隣の月極駐車場 を 物件について→その他物件の事 へ（画面は client-stages の名簿で揃える）
  { name: "BRAIN_DEMOTE_CUSTOMER_WILL_SEND_VIEWING", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W1（決め打ち→ブレイン基準）持込の予告でブレインの内覧調整・待ち合わせを消さない（q045）
  { name: "AIX_EDIT_COUNT_RECOMMENDATION", defaultStage: { kind: "off" } }, // #839 AIX の文の手直しの数の候補（記録だけ・印の対象外）
  { name: "STAFF_TODO_SILENT_FOLLOWUP", defaultStage: { kind: "off" } }, // #805 やることリストの追いの行（cron・印の対象外）
  { name: "COMPOSE_CLOSING_TABLE", defaultStage: { kind: "off" } }, // #347（#870）書き手の締めの表（返信の下書きの注記・番ごと）
  { name: "COMPOSE_DEST_FROM_BRAIN", defaultStage: { kind: "off" } }, // #199（#870）書き手の行き先をブレインの次の一手から
  { name: "COMPOSE_LEAD_JUDGE_FIRST", defaultStage: { kind: "off" } }, // #198（#870）書き手の導きは判断を先に
  { name: "SENT_HOOK_IMAGE_NAME_RENT", defaultStage: { kind: "off" } }, // #793 pickup_id の無い画像の引用を物件名・号室・家賃の代わりの文で（記録だけ）
  { name: "BRAIN_RELATIVE_DATES", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（統括役の決め・env だけで読んでいた物を名簿へ）: #211 日付の距離（送った日と今日・期限まで）をブレインの材料と読み方の前置きへ（静的な前置きも段で変わる＝キャッシュの前置きが2通りになる）
  { name: "ESTIMATE_REQUEST_ITADAKITAI", defaultStage: { kind: "off" } }, // 2026-12-10 作業員C（竹内さん 12/10 aya ae321772）: 「見積もりいただきたい」も見積の依頼（entry-misread-fix.ts・入口の決定論）
  { name: "IMAGE_READ_NOT_FORM", defaultStage: { kind: "off" } }, // 2026-12-10 作業員C（同）: 画像の読み（【物件の画面】…①②）を条件フォームと読まない（isConditionFormMessage・入口の決定論）
  { name: "FC_REVISION_NOW", defaultStage: { kind: "off" } }, // 2026-12-10 作業員C（同）: 最終チェックの書き直しに【現在時刻】と履歴の日付を渡す（「年明けにご連絡いただき」）
  { name: "SENDBACK_WATCH_MARK", defaultStage: { kind: "off" } }, // 2026-12-10 作業員C（統括役の決め）: こちらの資料の送り返しの番の札 materials.reply.sendback {n, interest}（記録だけ・印の対象外）
  { name: "MEET_START_RECORD", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2（KB 944f1baa→34c4e0e6・統括役の決め）: こちらが出した枠に当てた待ち合わせの開始時刻を materials.reply.meet_start {mark, ymd, start, reason}（記録だけ・60日の監査 読めた31・食い違い0）。meet-start-from-offer.meetStartWatchOf
  { name: "TIME_FACTS", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（統括役の決め・env だけで読んでいた物を名簿へ）: #276 時間の事実（今・曜日・祝日・営業・経過・期限）をブレインの材料へ（PROMISE_DEADLINE_WORDS と同じ作業ツリー）
  { name: "SIP_WHY_TO_BRAIN", defaultStage: { kind: "off" } }, // 2027-01-02 作業員W1（台帳 #2266・#790 の子・統括役の決め）: 送った資料の読み（sent_image_properties.facts・選んだ channel だけ）を判定に通し、送った物件の合う点・気になる点をブレインの「選んだ理由」の1行へ（印 pickup_why・pickup_why_sip。売上サポの送った印が 11/23 の週から付かない代わり・AIX の2通目は SIP_JUDGE のまま）
  { name: "PICKUP_WHY_PENDING_MATCH", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（統括役の決め・env だけで読んでいた物を名簿へ）: #791 選んだのに送った印が付かない pending の行を送った AIX の物件名で読み手へ（印 pickup_why_pending）
  { name: "PROMISE_READ_UNIFIED", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（統括役の決め・env だけで読んでいた物を名簿へ）: #152 約束の読みを promise-read に1つに（書き手の側6か所・印 promise_read_unified・notExam）
  { name: "VIEWING_SAME_DAY_ADD_ON", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（統括役の決め・env だけで読んでいた物を名簿へ）: #224 確定した内覧の当日の追加の内見（notExam・YUMA で1回）
  { name: "STAR_SENT_LIKE", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（統括役の決め・env だけで読んでいた物を名簿へ）: #379 送ってきた・刺さった物件の像で🌟の順に加点（notExam・物件出しの道は入れ物の外＝効くのは表の all か env だけ）
  // 2026-12-10 昼 作業員D（統括役の決め・built_off の (b) で名簿なしだった物を既定 off で名簿へ）: 読む所は stagedOnGlobal／stagedOn（env の =on は今どおり）
  { name: "ACK_SOFT_NEXT", defaultStage: { kind: "off" } }, // #815 お礼の番の柔らかい次の一手（rollout.stageOn で読んでいた・名簿だけ足す）
  { name: "AIX_BRAIN_CONTRACT_TEMPLATE", defaultStage: { kind: "off" } }, // AIX の2通目にブレインの本質（aix-template-generate）
  { name: "AIX_CATALOG_LEARNED", defaultStage: { kind: "off" } }, // #36 一覧のピッカーに学んだ1行
  { name: "AIX_CHECK_VALUE_PREFILL", defaultStage: { kind: "off" } }, // 2通目に確認の結果の値
  { name: "AIX_CONTRACT_SITUATION", defaultStage: { kind: "off" } }, // aix-brain-contract の今の状況
  { name: "AIX_SECOND_APPEAL_POINTS", defaultStage: { kind: "off" } }, // 2通目の推しの要点
  { name: "AIX_SECOND_KNOWLEDGE", defaultStage: { kind: "off" } }, // 2通目の判断に知見
  { name: "AIX_SECOND_LEAN", defaultStage: { kind: "off" } }, // 2通目を軽く
  { name: "AIX_SECOND_LINK", defaultStage: { kind: "off" } }, // 2通目に決め手の残り
  { name: "AIX_SECOND_REREAD", defaultStage: { kind: "off" } }, // 2通目の読み直し（段は on だけ・b は env だけ）
  { name: "AIX_TOOL_FACTS_TO_REC", defaultStage: { kind: "off" } }, // 2026-12-16 W4（KB 1a4792c2）: AIX ツールの物件の事実（画像の読みの広さ・設備・合い外れ・唯一）を物件オススメの文へ（2通目・シンプル）
  { name: "AIX_SECOND_WISH_GAP_FIRST", defaultStage: { kind: "off" } }, // 2026-12-16 W4（竹内さん 12/16「２はぞれで」）: 物件オススメの2通目で希望とのずれを1文目に先に（aix-brain の hint・資料の合わない点・家賃の上限超え）
  { name: "AIX_SECOND_THIRD_LINE", defaultStage: { kind: "off" } }, // 2026-12-16 W4（KB 2b64e02e）: 物件オススメの2通目の3行目（広さ・ご希望の言葉・唯一の事実）を1通目と資料の字から
  { name: "AIX_SECOND_DECLARE_SPLIT", defaultStage: { kind: "off" } }, // 2026-12-16 W4（KB 2b64e02e）: 物件オススメの2通目（比べる形）の1行目を宣言だけ・理由は次の行（竹内さん 38/50・AI 0/36）
  { name: "BRAIN_DEMOTE_SEARCH_EXHAUSTED", defaultStage: { kind: "off" } }, // 弱い印の出し切りを材料に（override-demote の家族と search-exhausted の2か所）
  { name: "BRAIN_GUARANTOR_WORDING", defaultStage: { kind: "off" } }, // 11/03 No.20 保証会社の言い方の1行
  { name: "BRAIN_OWNER_BOOK_ONLY_BASE", defaultStage: { kind: "off" } }, // 竹内さんの土台の行だけ
  { name: "BRAIN_RULES_678_FACTS", defaultStage: { kind: "off" }, loadTimeOnly: true }, // ⚠ 読み込み時の定数（brain-core の BRAIN_RULES_678_FACTS_ON・プロンプトの固定部分）＝上げるのは all か env だけ
  { name: "BRIEF_CARRY_TO_WRITER", defaultStage: { kind: "off" } }, // 指示書の頭とつなぎを書き手へ
  { name: "BROUGHT_SCREENING_NO_PROMISE", defaultStage: { kind: "off" } }, // 持ち込みの審査で約束を作らない（two-stage）
  { name: "COMPANY_FACT_SCREENING_DAYS_UNIFY", defaultStage: { kind: "off" } }, // 審査の日数を会社の事実に1つ
  { name: "COST_Q_OTHER_UNSENT", defaultStage: { kind: "off" } }, // 費用の問い・送っていない物件
  { name: "PICKUP_FOCUS_ONE", defaultStage: { kind: "off" } }, // ピックアップで1件に絞る
  { name: "SENT_CONFIRMED_NOTE", defaultStage: { kind: "off" } }, // 送った事を確かめた1行
  { name: "SITUATION_WRITER_TIMELINE_PROMISES", defaultStage: { kind: "off" } }, // 書き手の今の状況に帳面の約束
  { name: "TIMELINE_VIEWING_HOLD", defaultStage: { kind: "off" } }, // 決まっていない内覧を帳面の予定にしない
  { name: "TWO_MESSAGE_SEND_TEMPLATE", defaultStage: { kind: "off" } }, // 物件を送る AIX の続きの通（画面は NEXT_PUBLIC_ のまま）
  { name: "TWO_STAGE_ACK_NO_CHECK", defaultStage: { kind: "off" } }, // 了承の番を2段の確認にしない
  { name: "TWO_STAGE_STAMP_ACK", defaultStage: { kind: "off" } }, // ピックアップの約束の直後のお礼（ack-topic-scope と two-stage の2か所）
  { name: "VIEWING_CONFIRMED_ACK_WAIT", defaultStage: { kind: "off" } }, // 内覧が決まった後の了承だけの1行
  { name: "VIEWING_CONFIRMED_ONLY", defaultStage: { kind: "off" } }, // 決まった内覧だけを数える
  { name: "MOVE_IN_GENERAL_QUESTION_LINE", defaultStage: { kind: "off" } }, // #876 物件を指していない入居時期の問いという事実の1行（竹内さんの決め 11/29）・決め KB a9f6477a
  { name: "CONTRACT_TERMS_SCREENING_GUARANTOR", defaultStage: { kind: "off" } }, // #882 ② 物件を指して審査の通りやすさを聞く問いで、資料の保証会社の行を読む
  { name: "CONTRACT_TERMS_PARKING_REQUEST", defaultStage: { kind: "off" } }, // 2026-12-21 W1 q662: 送った物件で「駐車場借りたい」と頼む文も資料の駐車場の行で答える
  { name: "VIEWING_REF_ACCEPT", defaultStage: { kind: "off" } }, // 2026-12-21 W1 型D: 「その時間帯でお願い」を候補の日を選んだ返事に読む（viewing-flow・staged-global で読む）
  { name: "HOLD_NEW_ARRIVAL_PIERCE", defaultStage: { kind: "off" } }, // 2026-12-23 W1 竹内さんの決め 470df100: 保留の番の「引き続き新着で〜お送り」は送った部屋が刺さっていない時だけ（ブレインの材料 decided-turn-close ③＋書き手の型の末尾・注記・hold-new-arrival.ts）
  { name: "CONTRACT_TERMS_ALL_SENT", defaultStage: { kind: "off" } }, // #882 ⑤ 送った物件の全体を指す問いで送った物件を全部見る（竹内さんの決定 311b379e ⑦）
  { name: "VIEWING_SYNC", defaultStage: { kind: "off" } }, // #883 会話で決まった内覧の日時を viewings にそろえる（今は挨拶のボタンの重なりを直すだけ・会話から書く道は shadow の数を見てから）
  { name: "BUDGET_FORECAST_ADVICE", defaultStage: { kind: "off" } }, // 竹内さんの決め 11/30「案だけ出す」: 月末の見込みが特典を越えそうな時に朝の1枚へ線を前に動かす案（線は自動で動かさない）
  { name: "EXAM_NIGHT_CAP_ACTUAL", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W2（#1625）: 晩の上限 $10 を流す前に晩の始めからの試験の実際の呼び出し（llm_usage_logs の script:）＋見込みで見る（試験の係の側だけ・off は記録だけ gate-night-actual.jsonl）
  { name: "EXAM_GATE_ACTUAL_RATIO", defaultStage: { kind: "off" } }, // 費用の④つなぎ 試験の係の晩の上限の関所に 前の3晩の 実際÷見込み の比を掛ける（試験の係の側だけ・off は記録だけ）
  { name: "BRANCH_SPLIT_LINE", defaultStage: { kind: "off" } }, // #752 分かれ道×こちらの前の通の種類（v4）で7割以上で決まる組の記録の1行（分:持ち込み×探す約束）
  { name: "UPTAKE_TO_AIX_DESK", defaultStage: { kind: "off" } }, // 訴求の持つ→使う: 直前のこちらの送信の受け取られ方を AIX の統括の状況のまとめへ事実の1行で（統括役の決め 11/30）
  { name: "BRAIN_CHECK_PROMISE_FLOW", defaultStage: { kind: "off" } }, // 2026-12-01 作業員A: env だけで読んでいた物を名簿へ（確認の約束の後の流れの材料（悪化0 3回）・globalThis.__switchStagedOn の口）
  { name: "AIX_BOUNDARY_LINE", defaultStage: { kind: "off" } }, // 【退役 12/16 #1366】材料の1行としては on にしない（統括役の決め）: 確認の4行＝BRAIN_CHECK_PROMISE_FLOW・ピックアップ＝BRAIN_PICKUP_PROMISE_FLOW／ACK_PICKUP_SEARCH_NOW・見積⇄確認＝ESTIMATE_CHECK_FIRST＋AIX_CATALOG_BOUNDARY_NOTES に置き換わり、旧3行は今の決めと逆か古い・general_explain は問いの番の全部に付く。表 AIX_BOUNDARIES は AIX_DICT_CARD と監査の元として残す。 2026-12-01 作業員A: env だけで読んでいた物を名簿へ（隣り合う AIX の境目の1行（悪化0 2回）・globalThis.__switchStagedOn の口）
  { name: "LEDGER_AWAIT_CUSTOMER_PROMISE", defaultStage: { kind: "off" } }, // 2026-12-06 作業員C（台帳 #976）: お客様の材料待ちの確認の約束を台帳に開く（期日は材料が届いた時から）
  { name: "BRAIN_RULE6_OPEN_PROMISE", defaultStage: { kind: "off" }, loadTimeOnly: true }, // ⚠ 2026-12-08 作業員C（統括役の決め）: 読み込み時の定数（プロンプトの固定部分に入る）＝段（yuma・pct）では上げられない（効くのは all か env だけ・入れ物の中で読み込まれるとその会話の段が起動の全員に固まる恐れ）。 2026-12-01 作業員A: env だけで読んでいた物を名簿へ（旧のルール⑥の差し替え（悪化0 2回・指示文＝全部の番）・globalThis.__switchStagedOn の口）
  { name: "BRAIN_PICKUP_PROMISE_FLOW", defaultStage: { kind: "off" } }, // 2026-12-01 作業員A: env だけで読んでいた物を名簿へ（ピックアップの約束の後の流れの材料（悪化0 1回）・globalThis.__switchStagedOn の口）
  { name: "STATION_OURS_SPLIT_LINE", defaultStage: { kind: "off" } }, // 2026-12-01 作業員A: 駅×前の通の種類（v4）で7割以上で決まる組の記録の1行（BRANCH_SPLIT_LINE と同じ形・表は今夜の数の後）
  { name: "AIX_DESK_REVIEW_REPLY", defaultStage: { kind: "off" } }, // 2026-12-01 作業員A（AIX の連携の地図の土台①）: ブレインが返信にした番でも、入口が AIX と読んだ・入口の読みが無い番を AIX の統括の相談に（記録だけ）
  { name: "AIX_DESK_PROMISE_RECHECK", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W2（統括役の頼み・shadow の数え 363番で机の差し戻し promise は 直る6／悪化0）: AIX の机の答えが差し戻し promise の番だけ、ブレインに読み直しを1回させる（not_aix・違う札・相談は今のまま・AIX_DESK_COMMAND の env の読みは変えない・aix-desk-promise-recheck）
  { name: "CONDUCTOR_FOCUS_TO_BRAIN_WIDE", defaultStage: { kind: "off" } }, // 2026-12-01 作業員A（統括→ブレインの受け渡し・案1）: 入口の統括の重点の1行を question・cost・property_share・ack の場面にも
  { name: "CONDUCTOR_ACK_KEEP_FOCUS", defaultStage: { kind: "off" } }, // 2026-12-01 作業員A（統括の層の外れ relation×T5 66回）: 了承だけの番で確認の約束が開いている時、ブレインに渡す重点を promise_keep に
  { name: "CUSTOMER_PART_TYPES", defaultStage: { kind: "off" } }, // 2026-12-01 作業員A（合わせの点検 stage-coverage）: お客様の一通の部分の型の表（型だけ・配線は試験の後）
  { name: "ACK_PICKUP_SEARCH_NOW", defaultStage: { kind: "off" } }, // 2026-12-01 作業員A（C の調べ・pendingPromise の7問・竹内さんの決め 11/26）: 探す約束の後のお礼だけ・条件そろい＝候補0件でも【物件ピックアップした】・決め KB 9397fa5a
  { name: "ESTIMATE_MULTI_PROPS", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（C の見積書の取り違え A 型・竹内さんの確認⑤）: 複数の物件の見積を頼まれた番は頼まれたまとまりを今の番の物件の先頭に
  { name: "CURRENT_PROPERTY_NAME_REPAIR", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（C の見積書の取り違え B 型）: 今の番の物件名の読み違いを号室が同じ台帳の物件の表記へ
  { name: "AIX_BOUNDARY_PREVAIX", defaultStage: { kind: "off" } }, // 【退役 12/16 #1366】材料の1行としては on にしない（統括役の決め）: 確認の4行＝BRAIN_CHECK_PROMISE_FLOW・ピックアップ＝BRAIN_PICKUP_PROMISE_FLOW／ACK_PICKUP_SEARCH_NOW・見積⇄確認＝ESTIMATE_CHECK_FIRST＋AIX_CATALOG_BOUNDARY_NOTES に置き換わり、旧3行は今の決めと逆か古い・general_explain は問いの番の全部に付く。表 AIX_BOUNDARIES は AIX_DICT_CARD と監査の元として残す。 2026-12-02 作業員A（夜の読み）: AIX の境目 見積書⇄物件確認した を直前の AIX で分ける3行（AIX_BOUNDARY_LINE の中）
  { name: "PREVAIX_BOUNDARY_V2", defaultStage: { kind: "off" } }, // 2026-12-13 作業員W1（R2 の見直しの案）: aix-boundary の旧3行（prev_none・prev_check・pickup_ack_not_ready）を a092eb66・1f03674d・d9dbb756・9de893ed に合わせた V2 の3行に（AIX_BOUNDARY_LINE の中）
  { name: "PREVAIX_ESTIMATE_NARROW", defaultStage: { kind: "off" } }, // 2026-12-13 作業員W1（統括役の頼み）: aix-boundary の見積の番の語（ESTIMATE_TURN_RE）を読む前に条件フォームの項目名・貼り返しの雛形・条件としての初期費用（安く・ゼロ・○万円くらいの物件）を剥がす（30日で見積の行が当たった77番の多くがフォームの「初期費用の限度額」）
  { name: "BRANCH_SPLIT_PREVAIX", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（夜の読み）: 分かれ道 条件変更 を直前の AIX で分ける2行（BRANCH_SPLIT_LINE の中）
  { name: "AIX_LINK_TO_INTAKE", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（AIX の連携の地図の⑤-1）: 入口の統括に この場面で竹内さんが AIX で動いた割合と外れやすい段の1行（静的な表）
  { name: "BRAIN_FRESH_VOLATILE_LAST", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（試験の費用の見直し・brain_fresh の入力の外れ 19%）: 今回の層の材料を 変わりにくい物（区切り）→ A → B → 毎回変わる物 の並びに
  { name: "OVERDUE_NUDGE_RULE_LINE", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（#64・竹内さんの決め）: 確認の約束の後の催促の番に 結果あり→AIX／無し→お詫び＋新しい期限 の1行
  { name: "COMPANY_FACT_CHECK_DIRECT", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（竹内さんの決め 12/02 昼）: 二人入居・ライフラインは 資料にあれば即答・無ければ約束を挟まず AIX【確認した（条件・交渉）】
  { name: "COMPANY_FACT_BROKERAGE_FEE", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（竹内さんの決め 12/02 昼）: スモラの仲介手数料 2,980円（スモ割の最大とは別の事実）・決め KB 89182cde
  { name: "COMPANY_FACT_SWITCH_AGENCY", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（竹内さんの決め 12/02 昼）: 他社で申込中の乗り換えは可能・交渉の約束・結果は AIX
  { name: "MGMT_FACT_CHECK_DIRECT", defaultStage: { kind: "off" } }, // 2026-12-12 作業員R2（竹内さんの決め 12/02 昼 9c749549 を広げる）: ペット・駐車場・床の色・契約の条件・火災保険を聞かれた番に会社の事実（資料にあれば即答・無ければ約束を挟まず AIX【確認した→管理会社に確認した】・夜は明日確認の約束）＋昼はその AIX の行を timing now（mgmt-fact-check-direct.ts・aix-check-direct.ts）
  { name: "APPLICATION_IMAGE_CLASSIFY_ONLY", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（竹内さんの決め・個人の情報の守り）: 申込以降のお客様の画像は種類だけ・書き起こしをしない（YUMA の確かめの後に既定 on）
  { name: "LIFELINE_RULE_V2", defaultStage: { kind: "off" }, loadTimeOnly: true }, // ⚠ 2026-12-08 作業員C（統括役の決め）: 読み込み時の定数（プロンプトの固定部分に入る）＝段（yuma・pct）では上げられない（効くのは all か env だけ・入れ物の中で読み込まれるとその会話の段が起動の全員に固まる恐れ）。 2026-12-02 作業員A（竹内さんの決め）: 返信の決まりのライフラインを 資料にあれば即答・無ければ AIX 直接 に（読み込みの時に1回だけ決まる＝前置きのキャッシュを崩さない）
  { name: "AIX_CHECK_DIRECT_NOW", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（竹内さんの決め 12/02 昼）: 二人入居・ライフライン・入居者の条件の場面の行を 約束を挟まずすぐ AIX（timing now）に
  { name: "MINDSET_FRESH_READ", defaultStage: { kind: "off" } }, // 2026-12-01 作業員A（棚卸し info-kind-1112 の作り直し）: 気持ちの読み直し（前回の気持ちを持ち越さない・開いている約束と口にした不安だけ）
  { name: "COMPANY_FACT_PROACTIVE", defaultStage: { kind: "off" } }, // 2026-12-01 作業員A（同）: 口にした不安から先回りで使える会社の事実（数えは L の w21-night）
  { name: "APPEAL_EFFECT_STUCK_LINE", defaultStage: { kind: "off" } }, // 2026-12-01 作業員A（#878 ④ の書き手の側）: 同じ手が続けて進まない時だけ訴求の材料に事実の1行（印 appeal_effect_stuck・書き手の印）
  { name: "APPEAL_POSITIVE_GUARD", defaultStage: { kind: "off" } }, // 2026-12-27 作業員W2（台帳 #1903・柱5）: 訴求の入力のお客様の読みが「前向き」の番だけ、お客様が送った URL・否定・この部屋以外・条件・懸念（ですが・けど）・見積の頼み（評価の語なし）を読み直す（appeal-timing.appraisalGuardOf・画面からも読まれる所＝staged-global の口・印 appeal_positive_guard）。off は今と1字も同じ
  { name: "APPEAL_POSITIVE_VIEWING_OPTIONAL", defaultStage: { kind: "off" } }, // 2026-12-29 作業員W2（台帳 #2008・竹内さんの決め 12/28 13時台「必ずにはしない」・KB 0a30aab7）: AIX で物件を送った後（物件オススメ・ピックアップ＝appeal-timing.VIEWING_OPTIONAL_SCENES）の前向き×今ご案内できる部屋で、締めの内覧の1文を必須（must）から材料（suggest）にする（見積書の後・物件確認の後は今のまま必須・画面からも読まれる所＝staged-global の口・印 appeal_viewing_optional）。off は今と1字も同じ
  { name: "EQUIP_SCORE_INSTALL_ONLY", defaultStage: { kind: "off" } }, // #479 竹内さんの決め② 物件出しの点数でも「設置可」だけの書き方は付いている扱いにしない（parseListingEquipment・画面からも読む＝globalThis.__switchStagedOn の口）
  { name: "EQUIP_INSTALL_ONLY_SPLIT", defaultStage: { kind: "off" } }, // #479 設備の質問の答えで「ガスコンロ設置可」等の書き方しか無い項目を 有る にせず 記載なし（設置可の書き方だけ）と言い分ける（物件出しの点数は変えない）
  { name: "EQUIP_TEXT_LOOSE", defaultStage: { kind: "off" } }, // #479 資料の設備欄の言い換え（カウンター付キッチン・ガス2口 等）を、厳しい読みが記載なしの項目だけ有るに上げる（設備の質問に答える経路だけ）・決め KB ecc7507c
  { name: "SUBSTATE_FACT_LINE", defaultStage: { kind: "off" } }, // #687 駅の中の状態を事実の1行だけ（目的・狙いは書かない・APPLY_ROUTE_SUBSTATE の q065 の寄りを避ける形）・2026-12-30 統括役の決め（#2108）: 凍結に触れる・統括役の確かめが要る（on にすると網が v1 でも v2 でも判断の前のブレインの材料に入る＝11/12 の凍結の外にならない）＝段上げの候補にしない
  { name: "AIMS_AFTER_AIX_TOO", defaultStage: { kind: "off" } }, // #687 道が決まった後の状態の狙いを AIX の番でも統括の狙いへ（道は変えない）
  { name: "BROUGHT_CHECK_PENDING_BRANCH", defaultStage: { kind: "off" } }, // #657 持ち込みの物件の確認を約束して結果がまだの番は地図の分かれ道「他社物件の持ち込み」（q452・q453）
  { name: "AIX_USAGE_CONTEXT_LINE", defaultStage: { kind: "off" } }, // #688 今の番と同じ状況で竹内さんがどう動いたか（AIX の種類ごとの使い方の表から・記録の1行）
  { name: "PRORATED_RENT_LINE", defaultStage: { kind: "off" } }, // #882 ③ 日割を聞いた番に（家賃＋管理費）÷その月の日数の1日あたりを1行（竹内さんの決定 955299ea）
  { name: "BRAIN_SHADOW_PROVIDER", defaultStage: { kind: "off" } }, // 2026-12-06 作業員A（竹内さんの決め 12/06 21時台「影の比べを DeepSeek で回す」）: on の会話は影の off と on の両方を DeepSeek で作り直して比べる（本番の Claude の off とは比べない・伏せてから渡す・off は今の Claude 片側の形）
  { name: "CONDITION_KINDS_MORE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役・竹内さんの決め）: 条件の段（condition-tiers）に 築浅/新築→築10年以内・駅近→徒歩10分以内・広め（数なし）を足し、共通の条件の読み（readConditionStatements）は condition-tiers を呼んで 広さ・築年数・階・駅近 の種類を出す
  { name: "CONDITION_TIERS_TURN_AGE_SIZE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役の頼み・q566・q567）: フォームより後の発言で足した築年数（築N年以内・築浅）と数の無い広さ（広め）を、ブレインの条件の段の1行に添える（tiers-turn-age-size.ts・検索の値は変えない・材料だけ）
  { name: "CONDITION_RENT_NO_MAN", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役）: 共通の条件の読み（condition-reading.rentStatementOf）で「万」の無い家賃の上限（家賃6,5以下・家賃13以内）も読む（誤読の型 日・階・分・帖 等と 50 超は弾く）
  { name: "NEW_ARRIVAL_WAIT_STATE_LINE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（#739 の残り）: 分かれ道 新着待ち の状態（約束から何日・約束の後の条件の言い直し）の1行（印 new_arrival_wait_state・q521）
  { name: "BRAIN_SHADOW_FLIP_GUARD", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W1（統括役の頼み・W3 の調べ）: DeepSeek の影で off も on も2回ずつ回し、off の2回が割れた番は differs=null＋印 flip:off で効き・悪化から外す（on の割れは印 flip:on だけ・足す対象は最大2・$3 の上限はそのまま）
  { name: "BRAIN_SHADOW_MULTI_TARGET", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（竹内さん「deepseek で大量に」・統括役の決め）: DeepSeek の影で1つの番に印の出た対象を最大3つ回す（off は共有・on を対象ごと・$3 の上限はそのまま・本番の答え・材料は変えない）
  { name: "SHADOW_MARKS_FROM_OFF", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（統括役の頼み・影の比べの対象の0回の穴③）: 当てる印に本番の off の判断の印（LLM の後に付く date_wish_s3_fired 等）も足す（brain-shadow.ts の shadowMatchMarks・on_marks に off:<印>）
  { name: "SHADOW_SCORE_REPLY_ON", defaultStage: { kind: "off" } }, // 2026-12-25 作業員W1（台帳 #1592・統括役 12/25 4時の点検 M4/LOOP-05）: 影の比べの採点の列に on＝返信 の行も入れる（返信の判断は action が空で .not("on_action","is",null) に落ちていた＝12/09 から違った行 47 が未採点・近づいた向きが数えに出ない片寄りの根）。記録の採点だけ・朝の判定（段上げの1枚・試験の関所）の数が変わる＝前と後を scripts/audit-shadow-split.ts で見せてから
  { name: "SHADOW_STARVED_SLOT", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（同②）: 1番の枠に、直近7日で一番回っていない当たりの対象を1つ足す（優先3・印の名前の無い15本が順番待ちで0回・取り替えない・1日の上限の見積もりで先に外れる）
  { name: "SHADOW_STAGE_ON_NOW", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（同④）: 影の入れ物の中で rollout.stageOnNow にも影の上書きを見せる（ACK_SOFT_NEXT のように表を直に読む直しが影で on にならない・本番は口が null＝今と同じ）
  { name: "SHADOW_MASK_APPLY_DOCS", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（統括役の頼み・竹内さんの決め 414dc9d4）: 影の比べの申込の書類の門で会話ごと止めず、本番の DeepSeek の道と同じ伏せ方（maskAltBody＋影の網）で伏せてから回す・伏せきれない番は回さない（Claude にもしない）・印 gate:apply_docs_masked／error ds_mask_stop:
  { name: "BRAIN_SHADOW_OPENAI_STAGE_UP", defaultStage: { kind: "off" } }, // 2027-01-01 作業員W1（台帳 #2185・竹内さんの決め 1986c79e「段上げの候補のスイッチだけ本番と同じ OpenAI で影を回す（1日 $2 まで）」）: DeepSeek の下見で印の出た候補のうち、本番の段が一部 on（yuma・pct:N）の1本だけ off と on の両方を本番と同じ振り分け（OpenAI）で作る（provider=openai の行・上限 BRAIN_SHADOW_OPENAI_DAILY_USD 既定 2・本番の振り分けが Claude に回す番は Claude を呼ばずに見送り）。ほかの候補は今まで通り DeepSeek
  { name: "SHADOW_MASK_KEEP_DATES", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（統括役の頼み）: 影の比べの出口の伏せ（brain-shadow-pii.shadowDsMaskBody）で、名前のある番も日付の日を残す（名前の伏せ maskPIIForAlt が「12月14日」→「12月中」に丸めていた・名前の無い番は前から残す）。名前・電話・申込の値の伏せと網は変えない
  { name: "ALT_BIRTHDATE_MASK", defaultStage: { kind: "all" } }, // 2026-12-24 作業員W1（統括役の頼み・個人情報を DeepSeek に渡さない決まり 414dc9d4 の線）: 別クラウド（Anthropic・OpenAI 以外）に出る本文の年つきの生年月日を fetch の包み（llm-request-sanitize）で伏せる＝入口の丸め（1996年5月中）・斜線・見出しの無い形のすり抜けと直の口 callDeepSeek を全部塞ぐ。既定 on・止めるのは表の off
  { name: "CONDUCTOR_INTAKE_DS_MASK", defaultStage: { kind: "all" } }, // 2026-12-24 作業員W1（同）: 入口の統括の5番に1番の DeepSeek の比べ（記録だけ）に、素の文でなく maskPIIForAlt で名前・電話を伏せた写しを渡す（日付は残す）。Sonnet の読みは変えない。既定 on・止めるのは表の off
  { name: "CONDUCTOR_INTAKE_DS_COMPARE", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（統括役の決め 12/24 11:10・75da346a の記録だけの1週間は 11/11 で終わり）: 入口の統括の5番に1番の DeepSeek との比べ（記録だけ・答えに使わない）を on の時だけにする。既定 off＝比べない（Sonnet の読みは1字も変わらない）。on の時の伏せは CONDUCTOR_INTAKE_DS_MASK
  { name: "SHADOW_DS_SKIP_LABEL", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W3: DeepSeek の影の門（申込の書類・個人の値）で回さなかった行の名前を SHADOW_DS_SKIP に分ける（SHADOW_PREFLIGHT_NO_MARK の error 91 の正体）
  { name: "BRAIN_AIX_REGISTRY_FACTS", defaultStage: { kind: "off" } }, // 2026-12-27 作業員W1（#1771・竹内さん d9c1b1f7・統括役 12/27 の OK「読む所の配線を進めて OK・既定 off」）: AIX をデータベースで管理する表の事実（竹内さんの番・ブレインの当たり・違った時の判断）をブレインの AIX の一覧のボタンの行の下に1行（app/lib/aix-registry-facts.ts・印 aix_registry_facts）
  { name: "BRAIN_AIX_PICKER_MAP", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（竹内さん 12/10 P1「AIXのボタンとそれぞれのピッカーの内容の把握…」）: AIX の地図の子のピッカーの1行をブレインに渡す案（aix-map.aixPickerMapLine・呼ぶ所はまだ無い）
  { name: "BRAIN_SHADOW_MULTI_PREFLIGHT", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役の承認・影の比べの対象を足す）: 下見で回してよい候補を全部 on にして印の出た対象から1つ選ぶ（off は今までどおり対象を1つ選んでから下見）
  { name: "BRAIN_SHADOW_COMPARE", defaultStage: { kind: "off" } }, // 2026-12-06 作業員A（竹内さんの決め「本番の会話で影の比べ」）: 本番の判断の後ろで shadow_targets の直し1つを on にした判断を裏で作り記録だけ（書き込まない・1日 $3）
  { name: "PRORATED_TARGET_WIDE", defaultStage: { kind: "off" } }, // 2026-12-06 作業員A（統括役の頼み・#882 ③ の届き・本番の日割の問い 18通で1行 0）: 部屋が決まらない時は直前の送付の1部屋・月が無い時は登録の入居時期（決まった計算）
  { name: "WRITER_PRORATED_RENT", defaultStage: { kind: "off" } }, // 2026-12-06 作業員A（#882 の棚卸し）: 日割の1行（PRORATED_RENT_LINE と同じ計算）を返信の書き手の注記と資料の値の裏付けにも渡す（PRORATED_RENT_LINE も on の時だけ・印 writer_prorated_rent）
  { name: "APPLICATION_LINE_DOCS_ONLY", defaultStage: { kind: "off" } }, // #882 申込の線＝お客様の申込の書類（記入済みフォーム・本人確認／収入の書類）が届いた時（押下だけは申込前・竹内さんの決定 11/29）・決め KB 701730c4
  { name: "APPLICATION_LINE_STATUS_NEEDS_DOCS", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W2（統括役の決め・KB 701730c4 の届き）: status を付けたのが【申込へ】の押下（aix_apply）だけでお客様の申込の書類がまだ無い申込中／審査中の会話は、自動の下書きとブレインで申込前として扱う（DeepSeek の線は変えない・post-apply.statusAixApplyBeforeDocs）
  { name: "COMPANY_FACT_RESIDENTIAL_ONLY", defaultStage: { kind: "off" } }, // #881 会社の事実: 住居用のみの取り扱い（店舗・事務所だけの物件は仲介しない・SOHO は探す・竹内さんの決定 11/29）・決め KB e2c104bf
  { name: "COMPANY_FACT_VIEWING_AREA", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（竹内さんの決め 12/01 23:50）: 会社の事実 内覧の対象エリア（大阪府の外は対象外・尼崎と三ノ宮は可）・決め KB a70e61e9
  { name: "COMPANY_FACT_OUT_OF_AREA_INTRO", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W2（竹内さんの決め 12/15 92b034a2）: 関西の外（他県）のお部屋を聞かれた番に「紹介はできる・内覧は地場の仲介業者さんで・申込は全国対応」の会社の事実を1行（ブレインと返信の材料・company-facts.ts）
  { name: "COMPANY_FACT_WHERE_AGENCY", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（D の A-3・cd0503c7）: 会社の事実 other_company_viewing を「どこの不動産に行けば・どこで申込すれば」にも当てる
  // 2026-11-29 作業員L（台帳 #870・作業員A の洗い出し）: 試験の候補なのに env だけで読んでいた L の7本（どれも === "on"＝既定 off・答えは1字も変えない）
  { name: "BRAIN_CLOSED_THANKS_NO_REPLY", defaultStage: { kind: "off" } }, // #573
  { name: "BRAIN_FAR_OTHER_FIRST", defaultStage: { kind: "off" } }, // #575
  { name: "BRAIN_LAYOUT_ASK_TEMPORARY", defaultStage: { kind: "off" } }, // #574
  { name: "BRAIN_SEVEN_FIELDS", defaultStage: { kind: "off" }, loadTimeOnly: true }, // ⚠ 2026-12-08 作業員C（統括役の決め）: 読み込み時の定数（プロンプトの固定部分に入る）＝段（yuma・pct）では上げられない（効くのは all か env だけ・入れ物の中で読み込まれるとその会話の段が起動の全員に固まる恐れ）。 #306
  { name: "INFO_FILL_MAP", defaultStage: { kind: "off" } }, // #439
  { name: "SITUATION_TIMELINE_WIDE", defaultStage: { kind: "off" } }, // #578
  { name: "TWO_STAGE_SCREENING_NO_REWRITE", defaultStage: { kind: "off" } }, // #98
  { name: "PROMISE_DUE_BUSINESS_DAYS", defaultStage: { kind: "off" } }, // 2026-12-02 作業員L（合わせ 12/02: 名簿の頭の8本の並びの外へ移した）: 期限の言葉が無い約束を営業日で数える（promise-deadline・遅れの照らしで週末）
  { name: "PROMISE_DUE_WEEK_WORDS", defaultStage: { kind: "off" } }, // 2026-12-04 作業員L 2代目（#952）: 約束の期限の「週末まで」「来週中」を読む（画面からも読まれうる＝__switchStagedOn の口）
  { name: "PROMISE_KIND_WIDE3", defaultStage: { kind: "off" } }, // 2026-12-04 作業員L 2代目（#664 ①）: 約束の網の外だった「探させて頂きます」「候補に加えさせて」「御見積しお送り」
  { name: "PROMISE_PICKUP_NO_CHECK_CLOSE", defaultStage: { kind: "off" } }, // #78 確認の結果で探す約束を閉じない（12/02 L 2代目・竹内さんの決め）
  { name: "PROMISE_PICKUP_PROPERTY_ONLY_CLOSE", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W2（台帳 #671・竹内さんの決め 7ea473e8）: 見張りの探す約束を閉じる AIX を物件を送る AIX だけに（見積書で閉じない＝カレンダーの properties_sent と揃える・promise-drop-watch.ts）
  { name: "PROMISE_ESTIMATE_KEEP_ALT", defaultStage: { kind: "off" } }, // #69 募集終了で見積の約束を閉じず別のお部屋として残す（12/02 L 2代目・竹内さんの決め）・決め KB 79a4695d
  { name: "PROMISE_CHECK_NO_SENT_CLOSE", defaultStage: { kind: "off" } }, // #856 確認の約束を物件の送付で閉じない（11/28 L）
  { name: "PROMISE_CALL_VIEW_FULFIL", defaultStage: { kind: "off" } },
  { name: "COMPANY_FACT_PAYMENT_TRANSFER_FIRST", defaultStage: { kind: "off" } },
  { name: "REACTION_PASS_WIDE", defaultStage: { kind: "off" } }, // 決め KB f86ec2de
  { name: "LEDGER_ESTIMATE_DECL_WIDE", defaultStage: { kind: "off" } }, // 決め KB 30deb9fb
  { name: "LEDGER_SAGASU_PROMISE", defaultStage: { kind: "off" } }, // 2026-12-23 W2（台帳 #1488・竹内さんの決め fb9b0e79）: スタッフの「（お部屋）探させて頂きます」（条件の文は除く）も探す約束として台帳に開く＝カレンダー・やることの【必ず】へ
  { name: "PROMISE_DUE_SOON_TODO", defaultStage: { kind: "off" } }, // 2026-11-30 作業員L（#664 ⑤）期限が近い約束をやることリストに
  { name: "BRAIN_FRESH_STABLE_ORDER", defaultStage: { kind: "off" } },
  { name: "BRAIN_RAG_EXAMPLES", defaultStage: { kind: "off" } },
  { name: "BRAIN_RAG_KNOWLEDGE_FETCH60", defaultStage: { kind: "off" } }, // 2026-12-31 7時台 W1（台帳 #2092 ②・統括役 12/31 6時台の書面の OK）: ブレインのナレッジの RAG の引く数を、段階の絞り on の今の発言の層だけ 30→60（渡すのは上位12のまま・brain-rag-state-filter の knowledgeFetchCountOf）
  { name: "BRAIN_PRIORITY_KB_SITUATION", defaultStage: { kind: "off" } }, // 2026-12-01 作業員L（#902）: 竹内さんの決め（P1）を状況で引く // 2026-12-01 作業員L（#888）: 全体分析の層のお手本を同じ段階の RAG（手打ちの返信だけ）で // 2026-12-01 作業員L: 今回の層の B（前回の全体分析）を最後へ（キャッシュ・並びが答えを動かしうる＝試験で比べてから）
  { name: "BRAIN_KB_SIT_CONTEXT", defaultStage: { kind: "off" } }, // 2026-12-23 作業員W1（台帳 #818・R2）: 状況の表の当て方の直し（一手を決める中身の決めも引く・前のこちらの通の条件 no_vacancy_result・前のこちらの通で確かめた決めを先に）＝BRAIN_PRIORITY_KB_SITUATION の時だけ効く
  { name: "BRAIN_KB_SIT_TURN_QUAL", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W2（統括役 案2）: 状況の表の番の側で作らない条件（出し切り・退去予定・古い資料・確認の結果）を作る（kb-sit-turn-qual.ts）＝BRAIN_PRIORITY_KB_SITUATION の時だけ効く
  { name: "PROMISE_WEEKEND_TODO", defaultStage: { kind: "off" } }, // 2026-11-30 作業員L（#664 ⑤）月曜の朝に週末の約束を // 2026-11-30 作業員L（#878 ② の照らし a59bedf9）見積の約束の続ける形 // 2026-11-30 作業員L（#878 ② の照らし）見送りの取りこぼし（指し示し＋件数・好みでない言い方） // 2026-11-29 竹内さんの決定（KB 380bc8eb）支払いの文の順 // #669 電話・内覧の調整の約束の果たした印（11/28 L）
  // 2026-12-01 作業員D（台帳 #878・関係の地図を統括へ・app/lib/relation-wire.ts）: 4本とも既定 off
  { name: "RELATION_PROMISE_LINE", defaultStage: { kind: "off" } }, // ① 約束の数をこちら側の状態の開いた約束の行へ
  { name: "RELATION_REPLY_SPEED_LINE", defaultStage: { kind: "off" } }, // ② 返事の速さを入口の統括（重点）へ
  { name: "RELATION_DEEP_LINE", defaultStage: { kind: "off" } }, // ③ 深い質問の話題＋催促を入口の統括（重点）へ
  { name: "RELATION_EFFECT_LINE", defaultStage: { kind: "off" } }, // ④ 打った手と効きを入口の統括（重点）へ
  { name: "RELATION_MORE_LINE", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W4（#878）: ①進み ③温度 ⑤見込みの事実の1行（relation-meters-more.ts・まだ配線しない）
  { name: "APPLY_INTENT_CHECK_FIRST", defaultStage: { kind: "off" } }, // 2026-12-13 作業員W3（竹内さんの決め a2b2056b）: 申込の意思の番で退去予定の部屋の入居可能時期が未確定なら「申込の前の確かめ」の分かれ道（apply-route-map・apply-check-first.ts）
  { name: "TSUNAGI_VIEWING_LINE", defaultStage: { kind: "off" } }, // 2026-12-05 作業員C: 物件への感想の番で内覧を誘う判定の時、方向の文に「内覧の案内を一言添える場面」の事実の1行（TSUNAGI_ONE_PLACE=on の時だけ）
  { name: "CONDITION_TIERS_STORE", defaultStage: { kind: "off" } }, // 2026-12-08 作業員L 2代目（竹内さんの依頼 12/08）: 条件を書いた後に第一・第二の段を property_customers.condition_tiers に保存し、GET ?id= はそれを返す
  { name: "SENT_EQUIPMENT_TEXT_V2", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2: 物件について→設備について の文の型を竹内さんの手書きの過半数の言い方に（aix-sent-equipment.SENT_EQUIPMENT_TEXT_V2）
  { name: "PREF_MAP_JUDGE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2（pref_map ⑤）: 送る物件の判定の保留をこだわりの地図で読み直す（必須の外れ→外す候補・第二の外れ→保留にしない）
  { name: "PREF_MAP_RANK", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2（pref_map ⑤'）: 🌟の DeepSeek に地図の1行（maskPII を通す）
  { name: "SEARCH_RESULT_PREF_LINE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2（pref_map ⑥）: 送れる候補のうち地図の必須を満たす数をブレインの材料に
  { name: "PREF_MAP_EQUIP", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2（pref_map ⑦）: 設備の希望の強さ（strong/soft）を地図から読む（資料の照合は決定論のまま）
  { name: "PROPERTY_UNDERSTAND_CARD", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2（台帳 #479）: AIX【物件ピックアップした】に送る物件ごとの合う・外れ・読めていない欄（property-understanding）
  { name: "PREF_MAP_AIX_ABOUT", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2（pref_map ⑦'）: 物件について→設備について の設備の先入れを地図の必須・強く言った物から
  { name: "SEARCH_MODE_AREA_READING", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2（竹内さん「駅の人か地域の人かをちゃんと把握・ブレインと連携」）: 希望エリアの言葉の読みの1行を検索の形の材料に（SEARCH_MODE_BRAIN が on の時だけ）
  { name: "PREF_MAP_BRAIN", defaultStage: { kind: "off" } }, // 2026-12-09 作業員C（竹内さんの決定 12/09・KB f77f229c）: こだわりの地図をブレインが作る。欄は会話ごとの材料に足す（読み込み時の定数ではない）＝yuma・pct で上げられる
  { name: "PREF_MAP_AIX_PICKUP", defaultStage: { kind: "off" } }, // 2026-12-09 作業員C（KB f77f229c）: AIX【物件ピックアップした】の材料にこだわりの地図の1行（pickup-tiers-reason）
  { name: "SEARCH_MODE_BRAIN", defaultStage: { kind: "all" }, codeDefaultOnDay: "2026-12-24" }, // 2026-12-23 作業員W1（統括役の決め C・台帳 #1473 の続き）: コードの既定を all に（表は 12/09 から all＝決まった段に揃えるだけ・読み込み時の定数の出力の欄が表を読めない実体でも入る＝前置きのキャッシュが1通りになる）。戻す: env SEARCH_MODE_BRAIN=off。 // 2026-12-08 作業員C: 出力の欄は読み込み時の定数（STATIC_BRAIN_SYSTEM）だが、yuma・pct の番は searchModeCallField が会話ごとの材料に足す＝段で上げられる。 2026-12-08 作業員L 2代目（竹内さん 12/08 検索の形・所在地／駅／段分け）: ブレインが決め、condition_tiers.search_mode に保存し GET ?id= の search_mode で返す（search-mode-brain）
  { name: "PROPERTY_CONDITION_TIERS", defaultStage: { kind: "off" } }, // 2026-12-02 作業員D 物件出しの条件の段・「〜も・なども」のエリアの和集合（竹内さんの決め 12/02 昼）
  { name: "REPLY_CONDITION_TIERS", defaultStage: { kind: "off" } }, // 2026-12-05 作業員L 2代目: 返信の下書きの材料に条件の段（第一希望・第二希望）の1行（帖数は書かない）
  { name: "REPLY_NO_UNASKED_PROMISE", defaultStage: { kind: "off" } }, // 2026-12-13 作業員W4（竹内さんの決め 1ce03414）: 答えるだけ・聞き返すだけの番は頼まれていない約束（ピックアップ・見積）を書き手へ渡さない
  { name: "REPLY_NO_UNASKED_PROMISE_DIRECTION", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W4（1ce03414・統括役の案1）: 答えるだけの番はブレインの方向の文・予定ステップから頼まれていない約束の句・ステップを外して書き手に渡す（REPLY_NO_UNASKED_PROMISE も on の時だけ）
  { name: "REPLY_NO_UNASKED_PROMISE_GAPS", defaultStage: { kind: "off" } }, // 2026-12-23 W2（台帳 #1488・1ce03414 の入口の抜け）: 送った・持ち込みの「他の物件は募集してなかったですか」「他の物件はどのような感じですか」を探す依頼に数えない（答えるだけの番の見分け・REPLY_NO_UNASKED_PROMISE／BRAIN_ANSWER_ONLY_NOTE が on の時だけ効く）
  { name: "REPLY_NO_UNASKED_MUST_INCLUDE", defaultStage: { kind: "off" } }, // 2026-12-24 W2（型A の入口・1ce03414・REPLY_NO_UNASKED_PROMISE も on の時だけ）: 答えるだけの番に条件の型のセルが選ばれた時、ピックアップ宣言の必須・方向の文・手本・締めを答えの形に差し替える（30日 3番・悪化0）
  { name: "BRAIN_ANSWER_ONLY_NOTE", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W4（竹内さんの決め 1ce03414・統括役の案 (b)）: 答えるだけの番をブレインの番ごとの材料に1行（ルール⑨の再ピックアップを問いに当てない・固定の前置きは変えない）
  { name: "VIEWING_ADD_SENT_DIRECT", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W4（竹内さんの決め b1aa3683→12/24 c51dda3e の②）: 決まった内覧に送った物件を足したい番は確認の約束にせず「一緒にご案内」と即答（書き手の話題・NG の名簿・ブレインの材料1行）。12/24 作業員W1（竹内さんの決め ba80c252・台帳 #1626）: 即答はその日に空きが分かる部屋（今日送った・今日確かめて募集中）だけ・それ以外は話題を触らず部屋ごとの事実の但し書きとブレインの材料（確かめてから AIX【物件確認した】）・当たった名前はどちらも NG の名簿から外す。本番は 12/24 15時に pct:50→off
  { name: "CUSTOMER_KARTE", defaultStage: { kind: "off" } }, // 2026-12-03 作業員L 2代目 #806 お客様のカルテ本体（今まで env だけ・本番の env に無い＝off のまま段で入れられるように）
  { name: "CUSTOMER_KARTE_TIERS", defaultStage: { kind: "off" } }, // 2026-12-02 夜 作業員L 2代目 #806 カルテの欄を条件の段（第一・第二・必須/NG・要確認）から作る（CUSTOMER_KARTE も on の時だけ）
  { name: "AIX_PICKUP_COND_WORDS", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（竹内さん「徹底的に強化」・pickup.cond_words）: 物件ピックアップした の2通目の材料にお客様の元の字（フォームの答え・強さつき）
  { name: "BRAIN_DEEP_RECHECK_MULTI_ASK", defaultStage: { kind: "off" } }, // 2026-12-05 作業員A（q554）: 読み直し（BRAIN_DEEP_RECHECK）の材料に、依頼が2つ以上の時は依頼ごとに「今答えられる／確かめないと答えられない」を分けさせ、結果がまだ無い依頼があれば確認の約束の返信を選ばせる1文
  { name: "AIX_PICKUP_AREA_ANCHOR", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（pickup.area_anchor）: 物件ピックアップした の2通目の材料にエリアの基準（基準の駅・分・足した場所）
  { name: "AIX_RECOMMEND_ROOMS_JO", defaultStage: { kind: "off" } }, // 2026-12-02 作業員A（recommend.rooms_jo）: 物件オススメ の材料に、間取り図の読みで段の広さの条件に合うかの判定だけ（数字は出さない・竹内さんの答え 12/02 午後）
  { name: "AIX_PICKUP_AREA_EXTRA_REASON", defaultStage: { kind: "off" } }, // 2026-12-02 夜 作業員A（pickup.area_extra_reason）: 物件ピックアップした の2通目の材料に「〜も・なども」で足した場所の物件の件数（事実）
  { name: "AIX_TIER_FIT_LINE", defaultStage: { kind: "off" } }, // 2026-12-02 夜 作業員A（tier_fit）: 物件ピックアップした の束と物件オススメの材料に、物件が第何の段に合うか（D の tierFitOf・数字は出さない）
  { name: "PICKUP_SPEC_TIERS", defaultStage: { kind: "off" } }, // 2026-12-02 夜 作業員A（#820 の続き）: 探す条件の1枚（PICKUP_SPEC_SHARED）に条件の段を載せ、物件ピックアップした の文と検索の条件をずらさない
  { name: "AIX_PROPERTY_FACTS_LINE", defaultStage: { kind: "off" } }, // 2026-12-02 夜 作業員A（C の物差し・物件オススメの appeal）: 物件オススメの材料に、この物件の資料の事実を話題ごとに並べる（選ばない・作らない・帖数の読みは書かない）
  { name: "AIX_PROPERTY_FACTS_IMAGE", defaultStage: { kind: "off" } }, // 2026-12-02 夜 作業員A（竹内さん「画像の読みとも連携」）: 物件オススメの資料の事実に、AIX ツールが一度読んだ画像の行の設備を足す（新しい読みなし・数字は取らない）
  { name: "AIX_EXAMPLE_NAME_MASK", defaultStage: { kind: "off" } }, // 2026-12-03 作業員A（D の見つけ・個人の情報）: AIX のプロンプトの手本（他のお客様の実送信・発言）の名前・連絡先を伏せる（入口）
  { name: "AIX_SEND_EMPTY_FALLBACK", defaultStage: { kind: "off" } }, // 2026-12-03 作業員A（D の見つけ）: 物件ピックアップした の JSON の部品が拾えず空の時、段の材料を外して1回作り直す→JSON の値を順に（空で返さない）
  { name: "AIX_GREETING_COND_THANKS", defaultStage: { kind: "off" } }, // 2026-12-03 作業員D（条件のお礼の書き出しに別の挨拶を足さない）・段階で読む形は merge-1203c で L2（画面からも読まれる＝__switchStagedOn の口）
  { name: "AIX_TIERS_INTENDED_LAYOUTS", defaultStage: { kind: "off" } }, // 2026-12-03 作業員A（C の数え: 第二の段の理由の間取りが本番でほぼ空）: 検索の記録の filled が無い時、intended の間取りを読む
  { name: "AIX_TIERS_IMAGE_LAYOUTS", defaultStage: { kind: "off" } }, // 2026-12-03 作業員A: 送る画像の読み（台帳・無ければ読む・全部で8秒まで）の間取りを第二の段の照らしに足す
  { name: "AIX_IMAGE_LEDGER_PREFETCH", defaultStage: { kind: "off" } }, // 2026-12-03 作業員A（統括役 OK）: 物件の AIX で画像を選んだ時に読み（台帳）を前倒しで始め、表 image_read_ledgers に残して押下・送った後は URL で引く（画面は NEXT_PUBLIC_AIX_IMAGE_LEDGER_PREFETCH も要る）
  { name: "AIX_LEDGER_CANON", defaultStage: { kind: "off" } }, // 2027-01-01 作業員W2（#2223・竹内さん 01/01「AIX ツール通ってる資料やったら、そこに聞いたら分かる」・KB 9eb64800）: AIX を通った資料の画像は AIX の台帳（表 image_read_ledgers・生成ログ）を正本に、送った後の記録（sent_image_properties.facts）と詳しい読み（image_details）が読み直さず同じ読みを引く（ledger-canon.ts）
  { name: "DOC_DATES", defaultStage: { kind: "off" } }, // 2027-01-01 作業員W2（#2222・竹内さん 01/01「資料の期間とか時期とか日時…決まってるのがあるんやったら把握する土台」・KB ee5156c5）: 資料の書き写しから入居可能日・退去予定日・内覧できる日・竣工予定・フリーレントの期間・募集や特典の期限・賃料発生日を決まった手で読み、書いていない種類は「分からない」として残す（doc-dates.ts・純関数）
  { name: "AIX_PROPERTY_FACTS_LEDGER", defaultStage: { kind: "off" } }, // 2026-12-03 作業員A（#476）: 売上サポの行が無い物件オススメに、押下で読んだ台帳の設備の言葉だけを事実の行で（読み終わっている時だけ・待たない）
  { name: "BRAIN_AREA_OWN_WORDS", defaultStage: { kind: "off" } }, // 2026-12-05 作業員A: ブレインの橋・条件ブレインの希望エリアの書き込みにも P4_AREA_OWN_WORDS と同じ判定（地名の無い発言で書かない・condition-write-arbiter-server の入口）
  { name: "P4_AREA_OWN_WORDS", defaultStage: { kind: "off" } }, // 2026-12-05 作業員A（竹内さん 12/05 最優先）: P4 の抜き出した希望エリアの地名がお客様のその発言の字に無い（前のスタッフの物件の文の地名）時は希望エリアを書き換えない（路線・地域の言い方は止めない）
  { name: "AIX_HEARING_KNOWN_TIERS", defaultStage: { kind: "off" } }, // 2026-12-05 作業員A（竹内さん 12/05 未明）: 条件ヒアリングの導入文の材料に、お客様がもう伝えてくれた条件の項目の名前だけ（condition-tiers の部品・値は書かない）
  { name: "AIX_CHECK_TIERS", defaultStage: { kind: "off" } }, // 2026-12-05 作業員A（竹内さん 12/05 未明）: 物件確認した の持ち込み物件が条件の第何の段に合うか（送った画像の読みの間取り・㎡を tierFitOf に・数字は書かない）
  { name: "AIX_REC_TIERS_MULTI", defaultStage: { kind: "off" } }, // 2026-12-05 作業員A（案2）: 物件オススメの資料が複数の物件の時、台帳の物件ごとに条件の段（第一・第二・合わない）を並べる（1件を当てない・数字は書かない）
  { name: "AIX_REC_TIERS_FROM_LEDGER", defaultStage: { kind: "off" } }, // 2026-12-05 作業員A（竹内さん 12/05 未明「AIX ツールもちゃんと連携」）: 売上サポの行が無い物件オススメに、押下で読んだ台帳の間取り・㎡を条件の段（第一・第二）に照らした1行（数字は書かない）
  { name: "AIX_DICTIONARY_FULL", defaultStage: { kind: "off" } }, // 2026-12-04 作業員A（台帳 #688 の続き）: AIX の辞書の1行に使う時（aix-catalog の when）を足し、前提だけの6種類（代表に確認・追いかけ・安さの説明・費用の内訳・保証会社・全力サポート）も出す（印 aix_dictionary）
  { name: "PICKUP_AUTO_ANALYZE_ALL", defaultStage: { kind: "off" } }, // 2026-12-04 作業員A（竹内さんの決め 12/04 朝）: 希望が無いお客様の売上サポの行も、資料の字で台所（カウンターキッチンの有無・コンロ）が決まっていなければ自動の画像の分析を回す（1日 PICKUP_AUTO_ANALYZE_ALL_DAILY_MAX・既定 60行・名札 pickup_image_analysis_auto_wide）
  { name: "COUNTER_KITCHEN_FROM_ANALYSIS", defaultStage: { kind: "off" } }, // 2026-12-04 作業員A（#476 の続き）: 画像の分析の字（image_analysis.kitchen の対面・壁付け）を、画像の読みが決まっていない行のカウンターキッチンの有無に使う（AIX の資料の事実・送る前の照合）
  { name: "IMAGE_LEDGER_ROOM_JO", defaultStage: { kind: "off" } }, // 2026-12-03 作業員A（案A の土台）: 台帳の書き起こしに間取り図の部屋の名前と帖を字のまま1行で写す（読めない・字の無い部屋は写さない）
  { name: "AIX_REC_JO_FROM_LEDGER_ONLY", defaultStage: { kind: "off" } }, // 2026-12-03 作業員A（竹内さん決め 案A）: 物件オススメの1通目の帖数は資料（台帳の書き起こし・売上サポの資料）に字で有る時だけ（=shadow でログだけ・台帳が無い時は外さない）
  { name: "BRAIN_TIERS_KEEP_PICKUP_AIX", defaultStage: { kind: "off" } }, // 2026-12-02 夕 作業員A（q547・q549）: 条件の段で探せる条件が揃い・探す約束への了承だけの番は、ブレインの物件の AIX を最後の書き換え（all_reply）から守る（送れる候補の記録が無くても守る＝竹内さんの決め 12/02 19時台）
  { name: "ALL_REPLY_KEEP_SEARCH_NOW", defaultStage: { kind: "off" } }, // 2026-12-30 作業員W1（台帳 #598 ③・統括役 12/30 の OK の書面）: 探す約束の後のお礼だけ・条件そろいで【物件ピックアップした】と読んだ番（印 ack_pickup_search_now）は、ブレインの物件の AIX を最後の書き換え（aix_follows_contract の all_reply）から守る（守るのはブレイン自身の aix が物件の AIX の時だけ・今までの守り2つを先に見る・印 search_now_keep_aix・brain-pickup-tiers.ts・1f03674d・9eb6aa9c）
  { name: "TIERS_READY_INITIAL_COST_NO_RENT", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2（竹内さんの決め 12/10「エリアと間取りと初期費用で揃っている扱い・家賃が無いことは止める理由にしない」・516631e4）: BRAIN_TIERS_KEEP_PICKUP_AIX の「探せる」に、家賃が無くてもエリア・間取り・初期費用の条件が揃えば数える（tiers-ready-initial-cost.ts・tiersSearchReady 自体は変えない）
  { name: "PICKUP_AREA_UNSPECIFIED", defaultStage: { kind: "off" } }, // 2026-12-02 夕 作業員A（q481・決め⑨）: 「駅チカであれば問わない」等のエリアの指定なしを、物件ピックアップの条件のエリアありと数えない
  { name: "FIRST_CONTACT_AREA_ASK", defaultStage: { kind: "off" } }, // 2026-12-02 夜 作業員A（q481・D の firstContactAreaAsk）: 初回にフォームが来てもエリアの指定なしなら物件ピックアップの道を出さず、エリアを聞き直す返信に
  { name: "ROUTE_WEAK_LOOP_MORNING", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W4（台帳 #687・竹内さん「ちゃんと仕組み」）: 朝の自己改善に「弱い駅の輪」の1行（何日前の数・何日同じ1位・台帳の段・次の一手）・記録だけ（route-weak-loop.ts）
  { name: "FIRST_CONTACT_SNS_DETAIL_CHECK", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W1（竹内さんの決め b13a287b・58c6fcc5）: SNS から来た最初の通の「難波の物件の詳細送って」は AIX【物件確認した】（物件番号を聞く・地域でピックアップする約束にしない）
  { name: "FIRST_CONTACT_SELF_SEND_REPLY", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W2（統括役の頼み・作ったのに届いていない形）: 初回にお客様が自分で物件を送ると申し出た番（q432・3690ac6d）は条件ヒアリングを残さず返信（11/12 作業員4・印 first_contact_self_send）。env だけで読んでいた物を名簿へ（段は上げない）
  { name: "FIRST_CONTACT_PAIR", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W4（竹内さんの決め 12/16「初回は挨拶で返信→AIX【物件確認した】＋2枚目（条件が無ければ条件ヒアリング・あれば物件ピックアップ）」）: 返信の後の AIX なしで初回の物件確認の要対応を取り下げない・物件確認を送ったら2枚目を置く（通知しない）・間取り／物件写真の画像の初回は物件確認を先に（first-contact-followup.ts）
  { name: "FORM_AREA_RAW_KEEP", defaultStage: { kind: "off" } }, // 2026-12-02 作業員D 埋まったフォームの⑤エリアを元の言葉のまま desired_area に（「なども」案A・拡張の語の分解の直しの後に on） // 2026-12-02 作業員D 物件出しの条件の段・「〜も・なども」のエリアの和集合（竹内さんの決め 12/02 昼）
  { name: "FORM_AREA_NOTE", defaultStage: { kind: "off" } }, // 2026-12-05 作業員L 2代目（竹内さんの方針「範囲を読み取って条件欄に入れる」）: 埋まったフォームの⑤の言い方は desired_area に条件の段の範囲（駅・区）と area_mode、意味は desired_area_note に
  { name: "CONDITION_TIERS_IMAGE", defaultStage: { kind: "off" } }, // 2026-12-02 作業員D 条件の段にお客様の画像の書き起こし（場面A ヒアリングのスクショ・場面B 気に入った物件の参考）・申込の間は読まない // 2026-12-02 作業員D 埋まったフォームの⑤エリアを元の言葉のまま desired_area に（「なども」案A・拡張の語の分解の直しの後に on） // 2026-12-02 作業員D 物件出しの条件の段・「〜も・なども」のエリアの和集合（竹内さんの決め 12/02 昼）
  { name: "NG_POINTS_GROUNDED", defaultStage: { kind: "off" } }, // 2026-12-02 夜 作業員D 拡張に返す NG の欄（ng_points）をお客様の言葉に芯のある節だけに（property-customers ?id=・property-conditions・search-params）
  { name: "CONDITION_TIERS_BARE_UNITS", defaultStage: { kind: "off" } }, // 2026-12-03 作業員D（C の読み直しの穴）: フォームの家賃・初期費用・広さの欄の単位の無い数を欄の単位で読む（15〜17＝万円・45以上＝㎡）
  { name: "CONDITION_TIERS_AREA_DOT_TRIM", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2（台帳 #1079）: エリアの節の頭・尻の「・」を落とす（地図・段の字が「・西区の…」の切れ端にならない・読めない範囲の時だけ）
  { name: "CONDITION_TIERS_AREA_EXAMPLES", defaultStage: { kind: "off" } }, // 2026-12-04 作業員L 2代目（C の新しい34件 #1 #2）: エリアの例の並びの「など」・範囲の「どこでも」を第一に・括弧の中が全部「〇〇駅」の例は要確認にしない・線の区間（地域の読み）
  { name: "CONDITION_TIERS_SIZE_PLAN", defaultStage: { kind: "off" } }, // 2026-12-04 作業員L 2代目（C の新しい34件 #4 #5・D の読み合わせ）: 頭に「〜」の間取り・言い切った㎡の下限（間取りと同じ節の㎡は外す）
  { name: "CONDITION_TIERS_NEWER_COLUMNS", defaultStage: { kind: "off" } }, // 2026-12-05 作業員D（竹内さん「最新の希望の条件に塗り替え」）: フォームより後に LINE で変わったエリア・間取り・家賃は列から段を作る（フォームの字は退役）
  { name: "AREA_MODE_DIST", defaultStage: { kind: "off" } }, // 2026-12-11 作業員C（竹内さん 12/11「駅の距離の電車と自転車とかの判断の強化・他のパターンも」）: 「Xから電車でN分」・「…か3キロ以内」の起点の引き継ぎ・並べた駅の名の周辺・徒歩＋地名（ミナミ）の通勤の欄のガード（area-phrases.readModeDistMore・commute-mode-guard）
  { name: "AREA_MODE_DIST_MORE", defaultStage: { kind: "off" } }, // 2026-12-11 作業員C（竹内さんの答え 12/11 16時台・KB 00a8908c・c60a1370・490a34f7・7fa55f8e）: 「、」で並べた駅は起点にしない（希望の駅）・バイク 1分0.35km（車より少し遅い）・「自転車か電車で N分」は両方の範囲・数の無い「徒歩圏内」は徒歩20分（walk-zone.ts）
  { name: "AREA_PLAN_MORE_FORMS", defaultStage: { kind: "off" } }, // 2026-12-05 作業員D（竹内さんの答え Q9・C の正解の束 ap05/ap27/ap28）: 「梅田乗り換えなし（の駅15分前後まで）」を基準の駅の範囲に・「〜にアクセスがいい（出来ればミナミも）」の地名を足す（osaka-area-profile・area-want＝条件の段と resolve-area の読み）
  { name: "TIERS_AREA_PLAN", defaultStage: { kind: "off" } }, // 2026-12-05 作業員D（竹内さん「行きやすい等は条件で読んで拡張に渡す」）: 列の言葉で area_plan が作れない時、条件の段の area.plan を search-params の area_plan に（resolve-area で各サイトの駅の名前に直す）
  { name: "CONDITION_TIERS_SITES", defaultStage: { kind: "off" } }, // 2026-12-05 作業員L 2代目（統括役の頼み・物件検索の優先）: 条件の段のエリアにサイトごとの駅・区の表記（area.sites・API に出すだけ）
  { name: "RESOLVE_AREA_KNOWN_FIRST", defaultStage: { kind: "all" } }, // 2026-12-05 作業員D（L2 の YUMA の確かめ・駅を58個以上並べた desired_area で realpro の駅が0個）: resolve-area は名簿に当たる駅を LLM の前に決まった計算で駅に直し、直らない語だけ LLM に（止める時は off＝今まで通り全文を LLM に）
  { name: "KEEP_WARM_BUSY", defaultStage: { kind: "off" } }, // 2026-12-05 作業員D（竹内さんの決め 12/05 朝・KB d6391352）: 返信の生成のキャッシュの温め（cron keep-warm）を、書き手の呼び出しが1時間に1回以上ある込む時間帯だけ（直近7日の同じ時の数）
  { name: "ACK_OPENER_EITHER", defaultStage: { kind: "off" } }, // 2026-12-04 作業員D（竹内さん「了承だけへの返しの開口はどちらでもよい」）: 型の文の開口「はい😊！！」の決め打ちを「はい😊！！」か「はい！！」に緩める
  { name: "VIEWING_ACK_DATE_CLOSE", defaultStage: { kind: "off" } }, // 2026-12-13 作業員W1（竹内さんの決め b9c483c5・②c）: 決まった内覧がこれからの了承だけの番の締めを「本日／明日／M/Dは何卒…」に（本質の closeOnlyShape と場面の札・viewing-ack-date-close.ts）
  { name: "VIEWING_CLOSE_EXPIRE", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W1（統括役の頼み）: 内覧の日付の締めの下書きに「いつまで正しいか」を持たせ、過ぎた物を generate-pending-drafts で消して作り直す（当日の内覧が始まった後の「本日何卒」・STALE_DAY_DRAFT_CLEAR の届かない所）
  { name: "GREETING_OVERNIGHT_CONTINUATION", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（竹内さんの決め KB c6b63c7d・4ea97ead を上書き）: 続きの番でも一晩空いて（翌日・8時間以上）返す時は「〇〇さんお世話になっております」（返信・AIX の本体と2通目の同じ線・前の晩に作った下書きは generate-pending-drafts が送る前の時刻で足す）
  { name: "RETURNING_OPENING_WIDE", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（竹内さんの決め KB ed425c2f）: 以前お部屋を決めたお客様が久しぶりに LINE してきた最初の返事は「〇〇さんお久しぶりです！！⏎お世話になっております！！」（ご無沙汰・以前借りた 等の印・名乗りは付けない）
  { name: "REPLY_BREAKS_BY_LENGTH", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（竹内さんの決め KB ad98546a）: 返信の段落の空行を通の長さで整える（140字未満は詰める・140字以上は挨拶の行の後に必ず1行＝12/24 の答え 238d40e8・ほかの段の間は書き手に任せる・空白だけ）
  { name: "NANISOTSU_BY_END_ROLE", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（竹内さんの決め KB 8ab7558d）: 2回目以降の何卒を通の終わり方と長さで決める（誘い・確認の約束→付けない／了承だけ・新着で続ける→付ける／探す約束・姿勢→140字以上だけ）。入口の注記・姿勢の🔚・出口（最後の1行の何卒だけ足す・外す）・印 nanisotsu_end_role
  { name: "NANISOTSU_FIRST_ENTRANCE", defaultStage: { kind: "off" } }, // 2026-12-26 作業員W1（台帳 #1833・KB b579ad45「初回は付ける」）: 初回の番はセルの何卒の指定（ANY_CONDITION_CHANGE の false）より先に入口の何卒を効かせる（app/lib/nanisotsu-first-entrance.ts・2回目以降は今のまま）
  { name: "NANISOTSU_END_ROLE_PS_COND", defaultStage: { kind: "off" } }, // 2026-12-29 作業員W1（台帳 #2058・竹内さんの決め KB 8a0894d7・統括役の決め 12/29）: 2回目以降の PS_CONDITION_CHANGE（物件を送った後の条件の言い直し）だけ何卒を通の終わり方で決める（入口の注記・姿勢の🔚・出口は足すだけ＝外さない・締めのあいさつがあれば足さない）。NANISOTSU_BY_END_ROLE が on の時はそちらが先。印 nanisotsu_ps_cond
  { name: "ESTIMATE_NEXT_BY_STAGE", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（竹内さんの決め KB 14b7d9af・337c7690）: 見積の後のお礼・前向きな返事の番を、内覧済み・このお部屋探しの申込の経験・退去予定で申込へ（ES_NEXT_APPLY）／それ以外は内覧へ（ES_POSITIVE）。印 estimate_next_by_stage
  { name: "VIEWING_INVITE_AFTER_RESOLVED", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（竹内さんの決め cf7f0c86）: 空室の部屋を送った後の質問だけの番は、答えでその部屋に問題が無いと分かった時だけ最後の1行で内覧へ誘う（書き手の締めの行・印 resolved_viewing_invite）
  { name: "STALE_DAY_DRAFT_CLEAR", defaultStage: { kind: "off" } }, // 2026-12-06 作業員D（統括役の頼み・env だけで読んでいた物を名簿へ・答えは今と同じ）: 日をまたいだ古い下書きを出さない（cron generate-pending-drafts は会話ごとに入れ物の中で読む）
  { name: "LEDGER_APPLY_FORM_LABEL", defaultStage: { kind: "off" } }, // 2026-12-06 作業員D（統括役の頼み・env だけで読んでいた物を名簿へ・答えは今と同じ）: 行動台帳の申込のフォーマット送付の名前（画面からも読まれる＝globalThis.__switchStagedOn の口）
  { name: "SENT_IMAGE_FACT", defaultStage: { kind: "off" } }, // 2026-12-06 作業員D（統括役の頼み・env だけで読んでいた物を名簿へ・答えは今と同じ）: 手の画像の送付を行動台帳の物件の送付に（送信の口は会話の入れ物の中で読む）
  { name: "UNSEND_LOG", defaultStage: { kind: "off" } }, // 2026-12-06 作業員D（統括役の頼み・env だけで読んでいた物を名簿へ・答えは今と同じ）: 送信取り消しの控え（受信の口は会話の入れ物の中で読む・env の =on／=yuma は今と同じ）
  { name: "LINE_WEBHOOK_GAPS", defaultStage: { kind: "off" } }, // 2026-12-06 作業員D（統括役の頼み・env だけで読んでいた物を名簿へ・答えは今と同じ）: 受信の知らない種類の通を1行で残す・channel secret の無い時に貯める（会話の分かる所だけ会話の段・secret の無い所は env／all だけ）
  { name: "SHARED_REF_GUARD_1121", defaultStage: { kind: "off" } }, // 2026-12-06 作業員D（統括役の頼み・env だけで読んでいた物を名簿へ・答えは今と同じ）: 「お送り頂きました物件」への置き換えの守り（返信の番の入れ物の中で読む）
  { name: "CUSTOMER_IMAGE_DEEP_READ", defaultStage: { kind: "off" } }, // 2026-12-06 作業員D（統括役の頼み・env だけで読んでいた物を名簿へ・答えは今と同じ）: お客様の物件の画像の深い読み（読む画像の会話ごとに入れ物の中で読む）
  { name: "BRAIN_DEPTH_V2", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役の決め 12/09・built_off ①の6本）: 段階で読む（既定 off・env の =on／未設定の答えは今と同じ）: 深さの記録（depthGateRecord）を meta に足す（brain-core が番ごとに読む）
  { name: "BRAIN_READ_CANDIDATES", defaultStage: { kind: "off" }, loadTimeOnly: true }, // ⚠ 2026-12-09 作業員D（統括役の決め 12/09・built_off ①の6本）: 段階で読む（既定 off・env の =on／未設定の答えは今と同じ）: brain-core が読み込み時の定数で読む（BRAIN_READ_CANDIDATES_ON）＝段の yuma・pct は効かない・上げる時は all か env
  { name: "LATENT_FIVE", defaultStage: { kind: "off" }, loadTimeOnly: true }, // ⚠ 2026-12-09 作業員D（統括役の決め 12/09・built_off ①の6本）: 段階で読む（既定 off・env の =on／未設定の答えは今と同じ）: brain-core が読み込み時の定数で読む（BRAIN_LATENT_FIVE_ON）＝段の yuma・pct は効かない・上げる時は all か env
  { name: "CONDITION_SHAPE_KEEP_FIRST_ONLY", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役の決め 12/09・built_off ①の6本）: 段階で読む（既定 off・env の =on／未設定の答えは今と同じ）: 条件の番の型の注記の継続の約束を初回だけ（generate-reply）
  { name: "COMPOSE_PHRASE_CATALOG", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役の決め 12/09・built_off ①の6本）: 段階で読む（既定 off・env の =on／未設定の答えは今と同じ）: 竹内さんの言い方の骨と割合の表（書き手の注記）
  { name: "COMPOSE_PLAN_ROWS_V2", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役の決め 12/09・built_off ①の6本）: 段階で読む（既定 off・env の =on／未設定の答えは今と同じ）: 設計図の1行を10欄に（書き手の注記）
  { name: "FC_KEEP_CHECK_PROMISE", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（統括役の指示）: ブレインが確認の約束を決めた番で、最終の点検の直し（ESTIMATE_NO_TRIGGER・TIMING_VOCAB_MISMATCH・AIX_BOUNDARY_PROMISE・SENSITIVE_CASE・RULE_VIOLATION）が消した確認の約束の文を戻す（keep-check-promise.ts）
  { name: "FINAL_CHECK_SNS_SOURCE_ECHO", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（統括役）: rule_check の SNS 言及の禁止を、お客様が送ってきた元を受ける言い方（お送り頂きましたTikTokのお部屋）に当てない（final-check-sns-source.ts・4e457b81）
  { name: "FC_REVISION_KEEP_BRAIN_KEY", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（統括役の頼み・C の D 案と1つ・竹内さん 12/10 夕「最終チェックもボトルネックにならないよう仕組化」）: 書き直しがブレインの方針の要の語を消した／code＋中身で新しい block を作ったら書き直しの前に戻す（final-check-brain-keep.ts・数えは audit-final-check-health.ts）
  { name: "BRAIN_FLOW_SIGNALS", defaultStage: { kind: "off" } }, // 2026-12-07 作業員D（統括役の決め 12/06: 本番の届く数の上位・env だけで読んでいた物を名簿へ・答えは今と同じ・出したら yuma だけ）
  { name: "PROMISE_DEADLINE_WORDS", defaultStage: { kind: "off" } }, // 2026-12-07 作業員D（統括役の決め 12/06: 本番の届く数の上位・env だけで読んでいた物を名簿へ・答えは今と同じ・出したら yuma だけ）
  { name: "TASK_RESULT_TO_LEDGER", defaultStage: { kind: "off" } }, // 2026-12-07 作業員D（統括役の決め 12/06: 本番の届く数の上位・env だけで読んでいた物を名簿へ・答えは今と同じ・出したら yuma だけ）
  { name: "TURN_ELAPSED_TWO_CHOICE", defaultStage: { kind: "off" } }, // 2026-12-07 作業員D（統括役の決め 12/06: 本番の届く数の上位・env だけで読んでいた物を名簿へ・答えは今と同じ・出したら yuma だけ）
  { name: "BROUGHT_ESTIMATE_KEEP_PROMISE", defaultStage: { kind: "off" } }, // 2026-12-12 作業員R2（台帳 #598・竹内さんの決め 0f475703・9de893ed）: 持ち込みの物件で費用だけ聞かれた番（2段 brought_estimate）を、2択の絞りの見積の決め切りで AIX【見積書送る】にせず約束のまま（two-choice.ts narrowPromiseOrNow）
  { name: "OUR_PARTS_PROMISE_WIDE", defaultStage: { kind: "off" } }, // 2026-12-07 作業員D（統括役の決め 12/06: 本番の届く数の上位・env だけで読んでいた物を名簿へ・答えは今と同じ・出したら yuma だけ）
  { name: "ACK_CONFIRM_WAIT_LINE", defaultStage: { kind: "off" } }, // 2026-12-07 作業員D（統括役の決め 12/06: 本番の届く数の上位・env だけで読んでいた物を名簿へ・答えは今と同じ・出したら yuma だけ）
  { name: "DESIRED_AREA_STATIONS_STORE", defaultStage: { kind: "off" } }, // 2026-12-08 作業員D（竹内さんの依頼 12/08・物件検索の条件整理）: 条件を書く時に desired_area を駅の表（station_map）の token の列挙に（元の言い方は other_requests の先頭・desired-area-stations.ts・統括役が yuma→all で上げる）
  { name: "SEED_MAPS_KEEP_MARKS", defaultStage: { kind: "all" } }, // 2026-12-08 作業員D: seed-maps が手で直した station_map の行（印）を上書きしない守り（station-map-seed-guard.ts・安全側なので既定 all・止める =off）
  { name: "AREA_TOWN_STATIONS", defaultStage: { kind: "off" } }, // 2026-12-08 作業員D（竹内さんの決め 12/08 午後）: 町の語（堀江・新町…・ミナミ）を近くの駅に（area-town-words AREA_TOWN_STATIONS・desired-area-stations.ts・竹内さんに表を見せてから yuma）
  { name: "PREF_MAP_TIERS", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役の頼み ②・作業員C のこだわりの地図の上）: 地図の必須・NG の項目は第二の段で替えない・一番先にゆるめてよいのが家賃なら第二は+1万（pref-map-tiers・API の出口だけ・地図なしは今のまま）
  { name: "PREF_MAP_RELAX_ORDER", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役の頼み ③）: condition_tiers.relax_order に地図のゆるめる順を1手ずつの値で（拡張が0件・少ない時に当てる・Cursor H）
  { name: "APPLY_READINESS_WIDE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（#678）: 申込の近さを窓20通でなく7日の通で測る（2026-11-23 作業員L・今までは env だけ）。hot の番が増える＝ブレインの入力が変わる＝試験の後に段で上げる
  { name: "MEMO_LLM_STAFF_MASK", defaultStage: { kind: "all" } }, // 2026-12-10 作業員L2: メモの読み取り（DeepSeek）の前に電話の記録・スタッフの手書きの行を伏せる（customer-memo.memoLlmStaffMaskOn・既定 all）
  { name: "AREA_BIKE_MINUTES_FIRST", defaultStage: { kind: "all" } }, // 2026-12-11 作業員C: 「X駅まで N分で自転車」「自転車で X駅まで N分」を自転車の距離で読む（area-phrases.areaBikeMinutesFirstOn・竹内さんの決め 12/11・既定 all・止める =off）
  { name: "COMMUTE_MODE_GUARD", defaultStage: { kind: "all" } }, // 2026-12-11 作業員C: 通勤の欄に自転車・徒歩の分を入れない出口（commute-mode-guard・竹内さんの決め 12/11・既定 all・止める =off）
  { name: "AIX_EXAMPLE_BRAIN_SNAPSHOT", defaultStage: { kind: "all" } }, // 2026-12-10 作業員F（記録だけ）: 送った例の控えに送った時点のブレインの判断（tpo-debug-fallback.aixExampleBrainSnapshotEnabled・既定 all・止める =off）
  { name: "SUBSTATE_MATCH_ADD", defaultStage: { kind: "off" } }, // 2026-12-31 作業員W2（#2175 ③-3 (a)）: 判断書の合うに足す行（竹内さん本人の番・全部の記録で2番以上）を足す（route-record.substateMatchAddOn・ROUTE_SUBSTATE_ALSO_AT の入れ子・記録だけ）
  { name: "ROUTE_SUBSTATE_ALSO_AT", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2（#1019）: 駅の中の状態を隣の駅でも合うと数える（route-record.substateAlsoAtOn・今までは env だけ＝表の all が届かなかった）
  { name: "VIEWING_LAPSED_BRANCH", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役の頼み・#621）: 内覧後で実施が未確認の番に地図の分かれ道「内覧が流れた」を開く（apply-route-next.lapsedViewingBranchOn・今までは env だけ）。ブレインの入力が変わる＝試験の後に段で上げる
  { name: "VIEWING_LAPSED_FROM_HISTORY", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役の頼み・#621）: 分かれ道「内覧が流れた」に渡す「実施は未確認」を viewing_history でも確かめる（その日に done の行があれば内覧した＝開かない・viewing-lapsed-signal.ts）。VIEWING_LAPSED_BRANCH と一緒に上げる
  { name: "VIEWING_SCHEDULED_STATE_LINE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（#739・統括役の頼み）: 内覧予定の駅に、内覧まで何日・待ち合わせの案内・今日の挨拶・案内の後のお客様の通の事実の1行（station-gap-lines・ブレインの入力が変わる＝試験の後に段で上げる）
  { name: "MOVE_IN_LATER_STATE_LINE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（#739）: 入居の希望まで約110日の線の内の時、日数と線の内の事実の1行（線の外は FAR_MOVE_IN_FACT が既にある・station-gap-lines）
  { name: "EXAM_UNUSABLE_LOOP", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（竹内さん 12/09「試験もやり方悪ければ改善されていく土台つける」）: 判断に使えなかった試験の訳を節約の台帳 exam_savings（unusable:<訳>）へ・2晩続いた訳は仕事の台帳へ・朝の1行（audit-exam-unusable・記録だけ）
  { name: "EXAM_QUALITY_METRICS", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（竹内さん 12/09「試験の質も上げていくように仕組み化する」）: 試験の質の物差し7つ（使えた割合・使えなかった額・1問の秒/1回の分・入力の比べ・揺れ・効きの見え・効く問題2未満の直し）を quality_daily exam:* に書き、朝の self-improve に1行・2晩続けば台帳に1行（scripts/audit-exam-quality.ts・記録だけ）
  { name: "TIME_MAP_RECORD", defaultStage: { kind: "off" } }, // 2026-12-09 作業員C（#808・統括役の頼み）: 時間の地図（入居・内覧・約束・営業日の予定の並び）を見張りの番 materials.brain.time_map に残すだけ（記録だけ・ブレインの材料に入らない・1行 TIME_MAP_LINE は次の段）
  { name: "JUDGE_EXAMPLES_ACK_LABEL", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W1（地図 1216 C3）: 判断の手本の acknowledge_check を AIX【確認します】と見せる（データの「確認した」は取り違えの名前）
  { name: "JUDGE_EXAMPLES_SKIP_SCREENING", defaultStage: { kind: "off" } }, // 2026-12-10 作業員C（統括役の決め・「前の基準なし」の根）: 判断の手本の入口で、審査の事情の網に当たる手本（他のお客様の事情）を選ばない（judge-examples-screening.ts・印 judge_ex_screen）
  { name: "SCREENING_STATIC_TEXTS_EXTRA", defaultStage: { kind: "off" } }, // 2026-12-10 作業員C（統括役の決め）: 網に通す前に取り除くこちらの決まった文の足し分（testMode のログで当たった文だけ・screening-static-texts-extra.ts）。本番で on にすると呼び先が Claude→DeepSeek に変わる＝試験で悪化0を見てから
  { name: "DESK_CARD_SCREENING_WATCH", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W2（統括役・試験の網の null の根の続き）: AIX の担当の札を作り直す時（cron aix-desk-cards）、審査の事情の網に当たる行を数えて記録に残す（記録だけ・札の題の行で取り除く表に無い当たり＝黙って網の null に戻る候補・desk-card-screening-watch.ts）
  { name: "AIX_EDIT_SIZE_MORNING", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W2（統括役 12/10・台帳 #1085）: AIX の直しの大きさ（生成と竹内さんの送信の近さ・ずれの型）をボタン×ピッカーごとに朝の1行へ（記録だけ・was_edited は1字でも変えた数として残す・aix-edit-size.ts）
  { name: "ESTIMATE_SECOND_APPEAL_COUNT", defaultStage: { kind: "off" } }, // 2026-12-12 作業員R3（台帳 #120・竹内さん 12/12「推す点は1〜2点まで」）: 見積書の2通目にも物件オススメと同じ推す点の数の出口（estimate-second-appeal-count.ts・上限＋1 を超えたら1回作り直し）
  { name: "RAG_KNOWLEDGE_SKIP_SCREENING", defaultStage: { kind: "off" } }, // 2026-12-12 作業員R3（統括役の頼み・試験の網の null q175）: お客様が審査の事情を書いていない会話だけ、ブレインの【関連ナレッジ】から網に当たる行を外す（rag-knowledge-screening.ts）。on で外した番は呼び先が Claude→DeepSeek に変わり得る
  { name: "FURTHER_DISCOUNT_THANKS_SKIP", defaultStage: { kind: "off" } }, // 2026-12-10 作業員C（37677382 の型C の調べ・90日の rule:further_discount_daihyo 6番のうち2番）: 割引へのお礼（お値引きありがとうございます）を代表確認の依頼と読まない（further-discount.ts discountThanksOnly・印は brain の decision_source）
  { name: "PROCEDURE_MATERIAL_FRESH", defaultStage: { kind: "off" } }, // 2026-12-10 作業員C（ギガ 54f412ce・#876）: 手続きの質問の入居時期は資料の読み取りから7日（PROCEDURE_MATERIAL_FRESH_DAYS）を過ぎたら分からない扱い＝two_choice（move-in-material-fresh.ts・印 procedure_material_stale）
  { name: "FC_NG_EXCLUDE_ASKED", defaultStage: { kind: "off" } }, // 2026-12-10 作業員C（ギガ 54f412ce・竹内さん 12/10）: 最終チェックの提案禁止物件（＝送った物件ぜんぶ）の名簿から、お客様が今聞いている物件（今の文・引用先・current_property・turn_contract の asks）を外す（ng-mention-asked.ts・印 fc_ng_asked）
  { name: "TIME_MAP_LINE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員C（#808・統括役「全部前倒し」）: 予定表の1行（入居・申込の目安・内覧・約束・管理会社の次の営業日）をブレインの材料に（time-map-record-server・印 time_map＝字数・申込以降は出さない）
  { name: "TIME_MAP_VIEWING_ALIGN", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2代目（統括役「全部前倒し」・C の予定表）: 今の状況とカレンダーの内覧の日が食い違う時、会話で後に言われた方の1つにする（決まらない時は2つとも「食い違い」の注）・TIME_MAP_LINE の1行の中だけ（time-map-align.ts）
  { name: "TIME_MAP_MGMT_CLOSED_LINE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2代目（同）: 確認の約束・物件確認の番で、今日が管理会社の休みか営業時間外の時だけ事実の1行（次の営業日・竹内さんの決め KB 9fd703f4／5fe999f8）（time-map-align.ts）
  { name: "TIME_MAP_NEXT_DATE", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W2（#808・統括役）: 時間の地図の予定と申込までの地図の駅をつなぎ「次の一手を何日までに」の1行（約束の期日→内覧の当日→110日の線→内覧／申込の目安・営業日に寄せる・time-map-next.ts・station-gap-lines から・印 time_map_next）
  { name: "APPLY_ROUTE_INTEREST_LEAF", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2代目（KB 944f1baa→34c4e0e6・a8af7479）: 地図の提案中・気に入ったの次の一手を関心の葉で選ぶ（関心だけ→返信で内覧・費用の気配→見積書）（interest-leaf.ts）
  { name: "ABOUT_MOVE_IN", defaultStage: { kind: "off" }, loadTimeOnly: true }, // ⚠ 2026-12-10 作業員L2代目（54f412ce・統括役の頼み）: 何についての値に move_in（入居の時期）を見せる（request-ledger aboutPromptValues・turn-contract BRAIN_AXIS_ASK_FIELD）＝読み込み時の定数・上げるのは all か env
  { name: "MINDSET_GAP_NEAR_ONLY", defaultStage: { kind: "off" }, loadTimeOnly: true }, // ⚠ 2026-12-23 作業員W1（統括役の決め C・台帳 #1473 の続き）: 読み込み時の定数（ブレインのプロンプトの固定部の決まりの一文 MINDSET_GAP_NEAR_RULE）＝表を見ない・上げるのは env で。 // 2026-12-10 作業員L2代目（KB 944f1baa→34c4e0e6）: 心の読みの決め手の残り（decide_gap）は今の番の言葉だけ・ヒアリングの一覧の一語や資料の字は候補に入れない（customer-mindset.ts）
  { name: "STAFF_CHECK_NOTE_MATERIAL", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2代目（竹内さんの決定 KB P1「電話の後はスタッフが内容を入れる」・統括役）: 画面で入れた電話の内容（customer_memos の callnote: の行）を、伏せてブレインの注記・返信の下書きの注記・AIX【物件確認した】の補足に載せる（staff-call-note-server.ts）
  { name: "PREF_MAP_ARBITER_PATHS", defaultStage: { kind: "off" } }, // 2026-12-09 作業員C（統括役の頼み）: 関所を通らず条件を書いていた format・p4・path_c の道を、こだわりの地図の関所（PREF_MAP_WRITE_ARBITER）に通す（pref-map-arbiter-paths.ts）
  { name: "CONDITION_FLOOR_MIN_STORE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（竹内さんの許可で列 floor_min・統括役の頼み）: こだわり・NG・その他 が変わった後に「〇階以上」の下限を property_customers.floor_min に書く（floor-min-store.ts・2階以上／1階以外→2・数の無い物とできればの節は書かない・消えても列は消さず floor_min_stale を1行）
  { name: "CONDITION_FLOOR_MIN_READ", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（同）: 物件出しの点数（parseEquipmentWants）で、文に階の希望が無い時だけ列 floor_min を「〇階以上」の希望として足す（書く方を先に上げて列を目で確かめてから）
  { name: "EQUIP_WANT_ALIAS_WIDE", defaultStage: { kind: "off" } }, // 2026-12-11 作業員D（竹内さんの決め 12/11「広さ以外は AIX ツールで分析」・統括役）: お客様の設備の言い方の言い換え（洗面所とトイレ別＝独立洗面台・屋内洗濯機置き場・アイランドキッチン・キッチンはガス・トイレシャワー）を parseEquipmentWants のキーに（listing-equipment.WANT_ALIAS_WIDE）
  { name: "EQUIP_SCORE_TEXT_LOOSE", defaultStage: { kind: "off" } }, // 2026-12-11 作業員D（統括役 B）: 物件出しの採点の設備にも資料の言い換え（listing-equipment-loose.fillLooseEquipment）を当てる（ok に上げるだけ・ng と設置可は触らない・独立洗面台は洗面台とトイレが分かれているの両方が読める時だけ）
  { name: "MOVE_IN_SET_AT_HISTORY", defaultStage: { kind: "off" } }, // 2026-12-11 作業員D（統括役 C(1)）: 物件出しの採点で入居時期の年の基準を条件を直した日（property_condition_history）に
  { name: "MOVE_IN_RENT_EARLY_NOTE", defaultStage: { kind: "off" } }, // 2026-12-11 作業員D（統括役 C(2)）: 資料の入居できる日が入居の始まり（move-in-range の from）より30日以上早い物件に MOVE_IN_RENT_EARLY の印（0点）
  { name: "VIEWING_LAPSE_DONE_CHECK", defaultStage:{ kind: "off" } }, // 2026-12-09 作業員D（統括役の頼み・KB 00a691b7）: viewing-status-update の cron が日付の過ぎた予定を lapsed にする前に、実施の手がかり（その日を言うスタッフのお礼・AIX 内覧後の挨拶）があれば done（actual_date=予定日）にする（viewing-lapse-done.ts・lapsed 151行のうち 105行がお礼あり）
  { name: "APPLY_READINESS_LEVEL_MARK", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（台帳 #678）: ブレインの塊の記録 brain:blocks に申込の近さの段（applyLevel）を残し、連携の地図 read.apply_readiness を hot の番だけで割る（塊は hot の番だけ作る＝全部の番で割ると空が多く見えた・記録だけ）
  { name: "AIX_MISSING_BRAIN", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（竹内さん「AIX も必要な物が見つかれば記録して、俺に確認する仕組み」）: 人だけが知る情報の話題の番だけ、返信を選んで合う AIX が無い時に aix_missing を書く頼み（user の最後の別ブロック）→ digest.am（aix-missing-brain・記録だけ）。on の前に brain-exam
  { name: "AIX_SUGGEST_TOP3", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D: 毎朝の報告に「AIX の提案 上位3つ（はい／いいえ）」と磨き・ズレの件数の1行（aix-suggestion-triage）
  { name: "PRO_SEARCH_MISS_CAUSE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2（台帳 #474 の案3）: 統括Pro の根拠の先頭に物件検索の外れの一番弱い所（quality_daily の pro_search_miss_weakest）を1行足し、pro-cause-relearn が原子 c_search_miss_<型> にする（search-miss-daily-server.withSearchMissEvidence・並びは変えない）
  { name: "SEARCH_MISS_DAILY", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2（台帳 #474・統括役の頼み）: 毎日の cron（search-audit-daily）で前の日の物件検索の外れ（0件・条件違い・こだわりの地図との食い違い）を数え quality_daily の pro_search_miss:* に書く／毎朝の1枚に一番弱い所の1行（search-miss-daily・記録だけ）
  { name: "FOCUSED_ESTIMATE_ASK_WIDE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2（台帳 #291 の ab7ea742 の型）: 主のお部屋（こちらが送った物）への見積もりの依頼の形を4つ広げる（くら・初期費用お願い・おしえて・どうなり／focused-estimate-request.FOCUSED_ESTIMATE_ASK_WIDE_RE）
  { name: "FOCUSED_ESTIMATE_LAST_SEND", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2（統括役の頼み・9faff2ec）: 主のお部屋が無い時だけ、一番新しい送付の束が1部屋で、その後に今の連投までお客様の発言が無ければ、その部屋を見積もりの依頼の相手にする（focused-estimate-request.focusRoomForEstimateAsk）
  { name: "COMPANY_FACT_PRORATED_MGMT", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2（竹内さんの決め 11/29 fact_reapply_back_and_prorated）: 会社の事実に「日割家賃は管理費（共益費）込み（家賃＋管理費）÷その月の日数・円未満切り捨て」を足す（company-facts.prorated_rent_mgmt・段階で読む）
  { name: "AIX_BRAIN_AIM_NUDGE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員L2（台帳 #796・竹内さんが AIX の提案 87e7dba6 を採用）: AIX の2通目の締めの前に、ブレインの狙い（地図の駅→この先）から内覧か申込への一言を1つ（竹内さん本人の型・この会話の前の2通目に同じ誘いがあった時だけ・aix-aim-nudge.ts）
  { name: "SEARCH_AUDIT_COUNT_FROM_STEPS", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役の頼み ③の土台）: 件数の無い検索の回に、手順の印（rows=N・行N・番号[..]）を result.count_from_steps として残す（search-audit-count・記録だけ）
  { name: "AUTO_CUSTOMER_FROM_SENT", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（竹内さんの決め 12/09「自動で作って良い」・統括役の頼み (B)）: 書式の無い会話で物件を送った時、お客様の行が無ければ発言の読みから最小の行を作り会話と送った物件を結ぶ（同じ LINE の行があれば結ぶだけ・アカウントまたぎは結ばない・auto-customer-from-sent）
  { name: "AUTO_CUSTOMER_FROM_ANSWER", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（竹内さん 12/10・統括役の頼み 1「条件の行が作られない穴」）: 見出しの無い条件の答え（ワンケー・トイレ風呂別・N階以上・数字の並び＋エリア名）が届き会話に行が無い時、generate-draft-bg-async の入口で読めた欄から行を作る（customer-from-answer・90日の監査で誤って作る0）
  { name: "AUTO_CUSTOMER_FROM_FREETEXT", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2（統括役の頼み・516631e4「初期費用ゼロの1LDK」の自由文で行が無かった）: 送る前の自由文で「エリアか駅」と「間取りか家賃」がお客様の言葉で揃い会話に行が無い時、generate-draft-bg-async の入口で行を作る（同じ LINE の行は結ぶだけ・customer-from-freetext）
  { name: "DEPOSIT_KEY_FILL", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（統括役の頼み 案1・案2）: 候補の敷金・礼金の空きを決定論で埋める（リアプロの「敷金礼金」の列のセルを見出しの位置で読む・保証金がある時は敷金を 0 にしない・円だけの敷礼を家賃で月数に）・deposit-key-fill.ts
  { name: "BRAIN_MATERIAL_MISS_NOTE", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（統括役の頼み・竹内さんの決め f181f5c3「拾えなかった物は黙って空にせず拾えなかった印をブレインに渡す」）: env だけの読みから段の表へ（brain-material-miss・台帳 #209 は頻度で dropped＝決めを上書きする後の決めは無い）
  { name: "IMAGE_READ_B64_FALLBACK", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（統括役の頼み）: 資料の画像の読みで DeepSeek が 400「Failed to download image／unsupported image」を返した時だけ、こちらで取った画像を base64 で1回やり直す（property-image-read・本番30日 877回中 20回が 400）
  { name: "BRAIN_COND_SCOPE_FIRST", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（統括役の頼み・stage-coverage）: stagedOn で読んでいたのに名簿に無かった（表の段は今も効く・見張り rollout-watch と入れ物の外の印だけが届いていなかった）。既定 off＝中身は同じ
  { name: "COND_MERGE_ADD_KEEP", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（統括役の頼み・stage-coverage）: stagedOn で読んでいたのに名簿に無かった（表の段は今も効く・見張り rollout-watch と入れ物の外の印だけが届いていなかった）。既定 off＝中身は同じ
  { name: "PREF_MAP_AREA_UNREAD", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（統括役の頼み・stage-coverage）: stagedOn で読んでいたのに名簿に無かった（表の段は今も効く・見張り rollout-watch と入れ物の外の印だけが届いていなかった）。既定 off＝中身は同じ
  { name: "PREF_MAP_MOVE_IN", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（統括役の頼み・stage-coverage）: stagedOn で読んでいたのに名簿に無かった（表の段は今も効く・見張り rollout-watch と入れ物の外の印だけが届いていなかった）。既定 off＝中身は同じ
  { name: "PREF_MAP_WRITE_ARBITER", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（統括役の頼み・stage-coverage）: stagedOn で読んでいたのに名簿に無かった（表の段は今も効く・見張り rollout-watch と入れ物の外の印だけが届いていなかった）。既定 off＝中身は同じ
  { name: "PREF_MAP_COLUMNS_SYNC", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W3（統括役の頼み・こだわりの地図の残り・f77f229c）: 条件を書いた後に地図の src=columns の項目を今の列で付け直す（12/09 の埋め戻しを続ける形・ブレインの項目と要確認は触らない・pref-map-columns-sync.ts・出口の決定論）
  { name: "CUSTOMER_CREATED_TIERS", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W3（統括役の頼み・作る口を書いた後の1か所に合流）: お客様の行を作った直後に saveConditionTiersAfterWrite を1回（auto-customer-from-sent・POST /api/property-customers・sync-from-screening。line-webhook-text は触らない・customer-created-tiers.ts）
  { name: "CUSTOMER_TIERS_ON_READ", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W3（統括役の頼み・案A）: 条件を読む口（GET /api/property-customers?id=・/api/property-brain/judge）で、地図が無く列から作れる客だけ書いた後の1か所を1回（PREF_MAP_COLUMNS_SYNC が on の時だけ・customer-created-tiers.ts）
  { name: "PREF_MAP_REACH_MORNING", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W3（統括役・こだわりの地図の残り）: 条件のある客に地図が届いているかの朝の1行（7日・地図なしの id8・項目の出どころ・必須/NG の数・記録だけ・pref-map-reach.ts）
  { name: "CHECK_PARTIAL_ACK_CLOSE", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W3（竹内さんの決め 216ef0bb・357b2fb6）: 募集なし（全部募集なし・別の間取りだけ募集中）の報告の後のお礼だけの番は「都度確認＋引き続きピックアップ」で締める（ブレインの材料に1行・decided-turn-close.ts／書き手の側の 10/16 の形も同じ締めに差し替え・unavailable-ack.unavailableAckClose）
  { name: "SECOND_RANK_WAIT_CLOSE", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W3（竹内さんの決め fa3c2889・5e6912d4 で ec4d5990 と両方残す）: 2番手で申込中の「検討します」の番は「空きを毎日確認＋募集が出たらすぐ連絡」・ピックアップの約束を付けない（decided-turn-close.ts）
  { name: "SECOND_RANK_DECLINE_CONTINUE", defaultStage: { kind: "off" } }, // 2026-12-23 作業員W2（竹内さんの決め 46571924・台帳 #1464・実物 25581）: 2番手で申込中のお客様が別に持ち込んだ物件を見送って「引き続きよろしく」と言った番も、申込中のお部屋の空きを毎日確認＋進捗あり次第ご連絡で締める（ピックアップの約束なし）。decided-turn-close ④・② SECOND_RANK_WAIT_CLOSE の番には出さない。印 second_rank_decline_continue
  { name: "SCOPE_ADD_REPAIR", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（統括役の頼み・stage-coverage）: stagedOn で読んでいたのに名簿に無かった（表の段は今も効く・見張り rollout-watch と入れ物の外の印だけが届いていなかった）。既定 off＝中身は同じ
  { name: "IMAGE_READ_BLANK_DK_ZERO", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（竹内さんの決め 12/10「itandi 型の物件概要の資料で敷金・礼金の欄が空白なら、なし（0）と読む」）: 資料の画像の読みの指示に1行足す（property-image-read）
  { name: "ZERO_ZERO_SINGLE_ROOM", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（竹内さんの決め 12/10「敷金礼金0なら点数を高くする・AIX ツールで判断・拡張は今まで通り」）: 1K・ワンルームだけの方（初期費用は書いていない）の敷礼0を +8 → +14（ZERO_ZERO_SINGLE_ROOM・加点だけ・zero-zero-single-room.ts・90日: 1K/1R の方の🌟は書かなくても敷礼0 50.9%）
  { name: "ZERO_INITIAL_COST_COND", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2（竹内さんの決め 12/10・KB 0dfb586e）: 言い切りの「初期費用ゼロ／0／なし／ゼロゼロ」を条件に（preferences に「敷金礼金なし（初期費用ゼロ）」＝拡張の敷礼なしの網・採点で AD2ヶ月未満は保留 ZERO_INIT_AD_UNDER_2・読めない AD は保留 ZERO_INIT_AD_UNKNOWN）。「抑えたい」（P1 483b3f92）は触らない・zero-initial-cost.ts
  { name: "BRAIN_PET_FALSE_WORDING", defaultStage: { kind: "off" } }, // 2026-12-11 作業員D（統括役の頼み・F の調べ）: ブレインの材料の pet=false を「ペット: 不可」と書かない（顧客条件は書かない・検索条件は「希望なし」・true は「可（必須）」・brain-pet-wording.ts）
  { name: "BRAIN_SEARCH_COND_EXTRA", defaultStage: { kind: "off" } }, // 2026-12-11 作業員F（条件の層の数え）: ブレインの材料に NG（検索条件の欄）と階の下限 floor_min を渡す
  { name: "BRAIN_COND_ORIGINAL_SIDE", defaultStage: { kind: "off" } }, // 2026-12-11 作業員F（竹内さん 12/11 昼「細部にこだわって強化」）: ブレインの顧客条件の列の値の横に元の言い方（エリア・間取り）
  { name: "INITIAL_COST_TOTAL", defaultStage: { kind: "off" } }, // 2026-12-11 作業員F（竹内さんの答え Q10・KB e7e50939）: 初期費用の上限を 敷金・礼金・前家賃・仲介手数料・保証料・鍵交換・火災保険 の合計 − AD の割引（最大）で比べる。確かに超える時だけ保留・全部読めた時だけ上限内・それ以外は0点の INITIAL_COST_PARTIAL（initial-cost-total.ts）
  { name: "RENT_MAX_MGMT_FLAG_STORE", defaultStage: { kind: "off" } }, // 2026-12-11 作業員F（竹内さんの答え Q5・KB 8f6b32df）: 関所の入口で「管理費込み／管理費別・家賃だけ」を列 rent_max_includes_mgmt へ（rent-mgmt-flag.ts）
  { name: "RENT_MAX_MGMT_FLAG_READ", defaultStage: { kind: "off" } }, // 2026-12-11 作業員F（同上）: 採点の家賃の比べで列が false（家賃だけ）の時だけ家賃で比べる（null・true は今まで通り 家賃＋管理費）
  { name: "COND_UNREAD_DAILY", defaultStage: { kind: "off" } }, // 2026-12-11 作業員F（竹内さん 12/11 昼）: 毎朝の self-improve に条件の読み残しの言い方 上位10と人数（記録だけ・quality_daily cond_unread_top）
  { name: "STAFF_ADDED_PHRASES_MORNING", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W1（台帳 #815）: 毎朝の self-improve にスタッフが足した一言の型の1行（書き直しを除いた番で足した／消した割合・過半数の型の数・記録だけ・LLM なし）
  { name: "FLOOR_PLAN_COLUMN_SYMBOLS", defaultStage: { kind: "off" } }, // 2026-12-11 作業員D（統括役・条件の読みの続き「③間取りの欄に文」）: 書く口で間取りの欄を記号にそろえる（文は other_requests の先頭「間取りの元の言い方: 」・記号の無い文は欄に書かない・否定／上限の言い方は書き換えない・floor-plan-column.ts）
  { name: "FLOOR_PLAN_COLUMN_NEG_UPPER", defaultStage: { kind: "off" } }, // 2026-12-11 作業員D（竹内さんの答え 12/11 Q6〜Q9・KB 1867335e・4e1a3511）: 間取りの欄の「1K以外」「最大1LDK」「〜2LDK」「1〜2LDK」を並べて保存（floor-plan-column.ts expandFloorPlanWords・FLOOR_PLAN_COLUMN_SYMBOLS が on の時だけ）
  { name: "FLOOR_NG_SECOND_READ", defaultStage: { kind: "off" } }, // 2026-12-11 作業員D（竹内さんの答え 12/11 Q11・KB 938a4611）: 「2階NG」は2階だけを外す（基本は1階希望・3階以上の希望は文から読む・決め打ちしない）・「1階・2階NG」は3階以上（listing-equipment parseEquipmentWants）
  { name: "CLIENT_STAGE_MIRROR", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2（統括役 19:11 の道の点検）: 画面（ブラウザ）で読む段のスイッチ（名簿 client-stages.ts・今は ZERO_INITIAL_COST_COND）を /api/client-stages でサーバーの段（会話なし・all/off）に揃える。off＝画面は env だけ（初期費用ゼロの札が画面だけ出ない）
  { name: "AIX_CHOICE_SENDBACK_MARK", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2（竹内さん 19:40・aix_feature_suggestions 96dcbb67・はるか effba46a）: お客様が資料を送り返した部屋を AIX ツール（売上サポ）と AIX 見積書の「AIX ツールの物件から選ぶ」でピンクの枠・上にまとめる（表示だけ・画面で読む＝client-stages.ts の名簿）。sendback-rooms.ts
  { name: "AIX_CHOICE_SENDBACK_PRESELECT", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2（同上の案）: AIX 見積書（1件）で送り返しが1部屋だけ・確かな時に先に選ぶ（複数の枠は親の状態が1回ずつなので選ばない）
  { name: "CHECK_RESULT_AIX_OFFER", defaultStage: { kind: "off" } }, // 2026-12-11 作業員D（竹内さん「交渉の結果とかはAIXから送る部分なぜAIXで送るようになっていないのか 管理会社確認したから」・提案 86f45e86・型0 judge:aix_not_reply）: 確認の約束が開いている間、入力欄の上に「確かめたらこちら: AIX【物件確認した→話題】」（画面だけ・client-stages の名簿）。check-result-offer.ts
  { name: "STAFF_RESULT_TYPED_NUDGE", defaultStage: { kind: "off" } }, // 2026-12-11 作業員D（同上）: 返信の欄に管理会社に確認・交渉した結果を打ち始めたら「AIX【物件確認した→話題】で送る」ボタン（打った文は消さない・画面だけ）。check-result-offer.ts
  { name: "CHECK_RESULT_PICK_FROM_RESULT", defaultStage: { kind: "off" } }, // 2026-12-12 作業員R2（型0 の続き）: 上のボタンのピッカーを、お客様の問いでなく結果の文から読む（鍵交換→初期費用・募集に出ていない→物件なかった 等・30日 38通で正 17→38・悪くなる0）。check-result-topic.ts
  { name: "EXT_COND_WORDS_FILL", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2（統括役の頼み・初期費用ゼロと同じ型の洗い出し）: 拡張の網に当たらない言い方を関所の入口で寄せる（敷金礼金無し/ゼロ→preferences「敷金礼金なし」・トイレ風呂別→preferences「バストイレ別」・ペット可の文→列 pet=true）。ext-cond-words.ts
  { name: "PROMPT_TIME_WORDS_LEDGER", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2（竹内さん「日付把握していない等も含めて根本的な部分の土台」・aya ae321772 年明け）: 文を書く LLM（生成・AIX の文・整形・強化）に時の言葉を含む前の日の発言を発言日つきで・最終チェックの履歴の行に日付。time-words-ledger.ts
  { name: "EXT_COND_COLUMN_FILL", defaultStage: { kind: "off" } }, // 2026-12-10 作業員L2（統括役の頼み・ペットと同じ型）: 文にだけある構造（鉄骨造・鉄筋造・RC・木造NG）を関所の入口で列 structure_types（「鉄骨造　RC造　SRC造」の形）へ。広さは F の COND_TEXT_NUMERIC_FILL。ext-cond-columns.ts
  { name: "LINE_ALONG_NO_THROUGH_RUN", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（竹内さんの決め 12/09）: 「〇〇線沿線」の全駅に直通の別の線（片町線に対する JR東西線・北大阪急行は竹内さんに確かめ中）の駅を入れない（station-direct.alongLineNames）
  { name: "SENT_PROPERTIES_LINK_FILL", defaultStage: { kind: "off" } }, // 2026-12-09 作業員D（統括役の頼み (A)）: 会話が物件顧客に結ばれた時、その会話で先に送った物件の property_customer_id の空きを埋める（sent-properties-link・空きだけの条件付き・消さない）
  { name: "AREA_TOWN_UNKNOWN_PENDING", defaultStage: { kind: "off" } }, // 2026-12-08 夜 作業員D（統括役の頼み・95d81930「瓦屋町周辺」が印なしで残った）: 町の表に無い「〇〇町（周辺）」も other_requests の要確認の1行に（area-town-words unknownTownWords・駅に直さない）
  { name: "STATION_AROUND_ADJ", defaultStage: { kind: "off" } }, // 2026-12-08 夕 作業員D（竹内さんの決め 12/08 夕「〇〇駅周辺は隣の駅まで広げてよい」）: 駅＋周辺をその駅と line_stations の前後1駅に（desired-area-stations.ts stationAroundStations・統括役が yuma→all で上げる）
  { name: "AREA_SPLIT_NAME_BOTH", defaultStage: { kind: "all" } }, // 2026-12-08 夕 作業員D（統括役・C の比べ dd2dab8f・竹内さんの決め「同名駅は沿線ごとにすべて」KB 385fe891）: 「今里駅周辺」は地下鉄と近鉄の両方の前後1駅（area-phrases-more dropSplitNeighbors・地下鉄の今里と書いた時だけ近鉄の側を外す・off で前の形＝正解の束 ap12）
  { name: "AREA_LISTED_WITH_PHRASES", defaultStage: { kind: "all" } }, // 2026-12-08 夕 作業員D（統括役・C の比べ 4d51caa5）: 言い方（周辺・徒歩N分 等）がある時も同じ欄に並べた駅を area.stations に足す（condition-tiers listedStationsBesidePhrases・行き先の直前の駅は足さない・402件監査で17行・誤り0）
  { name: "RENT_SECOND_TIER", defaultStage: { kind: "off" } }, // 2026-12-08 夜 作業員D（竹内さんの決め 12/08 20時）: 条件の段の第二の家賃（2つの額を書いた人は第一＝理想の額・第二＝上限の額／1つだけの人は第二＝第一＋1万・必須は作らない）（condition-tiers rentTiersOf・拡張が tiers[1].rent_max を読むまで off）
  { name: "AREA_SECOND_TIER", defaultStage: { kind: "off" } }, // 2026-12-08 夜 作業員D（竹内さんの決め 12/08 夕・案B）: 条件の段の tiers[] にエリア（area）を足す。お客様が順を書いた時はその通りの第二・駅だけで書いた人は同じ路線の前後1駅を第二（area-second-tier.ts・API の出口だけ・拡張が tiers[].area を読むまで off）
  { name: "SECOND_PREF_CUSTOMER_ONLY", defaultStage: { kind: "off" } }, // 2026-12-27 統括役（竹内さん 12/27「第二希望がない人は第二希望があると誤解させないようにする」KB a4fa6861）: 条件の段の第二はお客様が言った第二希望だけ（家賃+1万・前後1駅・地図の推測の第二を作らない・言った項目は said・印 second_rule customer_only）（condition-tiers・area-second-tier・pref-map-tiers・拡張が tiers の second_state を読むまで off）
  { name: "SEARCH_NEXT_STEP", defaultStage: { kind: "off" } }, // 2026-12-27 統括役（竹内さんの決め 12/27 KB e21c3fdc「第二希望より第一希望の広げて検索を優先」）: 次の検索をサーバーが決める（GET /api/property-search-next・search-next-step*.ts）。AIX（自動）＝第一希望の絞り込み→第一希望の広げて→〔第一希望5件未満〕第二希望の絞り込み→第二希望の広げて→次のお客さん・AIX（選択）＝選んだ項目だけ。on の間、印 intended.next_step の付いた回は別の命令の広げてを積まない（search-widen-chain mayDecideOwnedRuns）。拡張が API を読むまで off・上げるのは竹内さんの OK の後
  { name: "SECOND_PREF_CHILD", defaultStage: { kind: "off" } }, // 2026-12-27 統括役（竹内さん 12/27「○○さん（第一希望）　○○さん（第二希望）のように」「第一希望のようにうめていれる」KB 05e032a2・493462d9）: 言った第二希望を別の行「○○（第二希望）」に（第一と同じ項目を全部・言っていない項目は第一と同じ・印 second_pref）・一覧に pref_label／display_name（second-pref-child*.ts・second-pref-view.ts・拡張が独立の項目にするまで off）
  { name: "AREA_PLAN_LINE", defaultStage: { kind: "off" } }, // 2026-12-08 作業員D ブレインのエリアの1行（area-plan-line.ts・印 area_plan_line）
  { name: "AREA_PLAN_SITES_API", defaultStage: { kind: "off" } }, // 2026-12-08 作業員D GET ?id= の area_plan（駅ごとの各サイトの路線・area-plan-sites.ts）
  { name: "MOVE_IN_RANGE_API", defaultStage: { kind: "off" } }, // 2026-12-11 作業員D（統括役・Cursor 渡し書きの 5）GET ?id= の move_in_range（入居時期の文→from/to・急ぎ／未定・move-in-range.ts）。拡張はまだ読まない
  { name: "CONDITION_TIERS_TIMEOUT", defaultStage: { kind: "all" } }, // 2026-12-05 作業員D（作業員A の調べ・試験の止まりの元）: 条件の段の DB の読みに 8秒の時間切れ（過ぎたら段なしで続ける・印 cond_tiers_timeout・止める時は off）
  { name: "MOVE_IN_VIEWING_TIME_GUARD", defaultStage: { kind: "off" } }, // 2026-12-08 作業員C（統括役②）: LINE の条件の読み取り（LLM）が内覧の日時を入居時期として返した物を欄に書かない（入口・condition-reading.viewingTimeAsMoveIn・全件監査で誤削除0・統括役が段で上げる）
  { name: "COMMUTE_COLUMN_PLACE", defaultStage: { kind: "off" } }, // 2026-12-08 作業員C（竹内さんの決定 12/08・通勤 0.23 の原因の分け）: 通勤の欄が駅で読めない時（地名・店の名前）も COMMUTE_UNKNOWN（0点・要確認）で採点に出す・地名→駅は正本の口 opts.placeStation からだけ（area-want.ts・画面からも読まれる＝__switchStagedOn の口）
  { name: "MOVE_IN_LINE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員C（#808・統括役の頼み）: 入居の時期と期限の1行（move-in-line.ts・印 move_in_line）。11/27 に作ってから env だけで読み、本番で off のままだった＝段の表で読む形に
  { name: "MOVE_IN_PAST_LINE", defaultStage: { kind: "off" } }, // 2026-12-08 作業員C（竹内さんの決定 12/08・統括役①）: 入居時期の欄が過ぎた時期のままの事実と聞き直しの候補をブレインの材料の1行に（move-in-line.ts・印 move_in_past_line）
  { name: "UNSCORED_WISH_LINE", defaultStage: { kind: "off" } }, // 2026-12-08 作業員C（#790・竹内さんの決定 12/08）: 設備の鍵に当たらない希望（点に入らない）をブレインと AIX の物件を送る文の材料に1行（unscored-wish-line.ts・印 unscored_wish_line）
  { name: "MOVE_IN_WANT_KINDS_SCORE", defaultStage: { kind: "off" } }, // 2026-12-08 作業員C（竹内さんの決定 12/08「条件の欄は全部 AIX ツールの採点に届かせる」）: 入居時期の過ぎた・幅のある・縛り無し・読めない希望の札（move-in-want-score.ts・売上サポの記録の口 recordPickupBatch で読む）
  { name: "NEW_ARRIVAL_SENT_ROOM_ONLY", defaultStage: { kind: "off" } }, // 2026-12-06 作業員A（統括役・会話 3d2b1f6a の件）: 売上サポの🆕新着の数で、送った物件の建物に当たる行を外すのを「こちらが前に送った同じ部屋だけ外す」に（物件確認した＝お客様の持ち込みの記録は外す元にしない・new-arrivals.ts ⑤'・画面からも import される＝__switchStagedOn の口）
  { name: "SENT_PROPERTY_AREA_CUE", defaultStage: { kind: "off" } }, // 2026-12-08 作業員A（案 C）: お客様が送ってきた物件の駅 → 希望エリアに足すかの候補（記録だけ・sent-property-area-cue）
  { name: "TODO_TWO_LINE", defaultStage: { kind: "off" } }, // 2026-12-08 作業員C（built_off の棚卸し B・統括役の頼み）: やることリストの2行（スタッフの画面だけ・env だけで読んでいた物を名簿へ・答えは今と同じ）
  { name: "TARGET_SUMOWARI", defaultStage: { kind: "off" } }, // 2026-12-08 作業員C（同）: 注目の一覧のスモ割の印（スタッフの画面だけ）
  { name: "BRAIN_COND_OBJECT_GUARD", defaultStage: { kind: "off" } }, // 2026-12-08 作業員L2（3bc32fb5）: 特定の物・送った範囲を指す問いをブレインの condition_change_type だけで条件の変更にしない（reply-context ④）
  // 2026-12-09 作業員F（統括役の頼み・built_off の「段表なし」12件）: env の =on だけで読んでいた物を名簿へ（staged-global.stagedOnGlobal の口・表が空なら答えは今と1字も同じ）
  { name: "CONDUCTOR_DEAL_FLOW_LINE", defaultStage: { kind: "off" } }, // #728 統括に成約の流れの1行
  { name: "MATERIAL_PRIORITY", defaultStage: { kind: "off" } }, // #747 3段（off／shadow／on）のうち「on の段」だけをこの名前で上げる（入らない番は今の既定 shadow・env の =off は off）
  { name: "MATERIAL_PRIORITY_SHADOW_LATE", defaultStage: { kind: "off" } }, // 2026-12-16 作業員W3（#747）: shadow で入口の答えが後から来た番も「まず見る3つ」を選んで記録だけ（mpr の ready=l・材料は変えない）
  { name: "ROUTE_MINDSET_LINE", defaultStage: { kind: "off" } }, // #795 気持ち×駅の次の一手の1行
  { name: "BRIEF_FILL_FROM_TYPE", defaultStage: { kind: "off" } }, // #465 統括の指示書の空いた欄を型から埋める
  { name: "BRAIN_AIX_CATALOG_MAP", defaultStage: { kind: "off" } }, // #614 ボタン×情報の種類の表（⚠ プロンプトの一覧の頭が変わる＝pct の間は会話ごとにキャッシュの前置きが2通り）
  { name: "UNANSWERED_ASKS_LINE", defaultStage: { kind: "off" } }, // #814 聞かれたのに答えていない事の照らし（影の比べ shadow-reach の対象）
  { name: "BRAIN_SCREENSHOT_SPEAKER", defaultStage: { kind: "off" } }, // #468 スクショの中の文の話し手の札
  { name: "CHECK_RESULT_STATE", defaultStage: { kind: "off" } }, // #615 確認の結果が手元か（TASK_RESULT_FROM_AIX と組で効く）
  { name: "ACK_FORM_COUNT_WITH_AIX", defaultStage: { kind: "off" } }, // #625 了承の番の ack_form の数に AIX を先に送った番も
  { name: "BRIEF_READ_EXTRA", defaultStage: { kind: "off" } }, // #674 統括の指示書が読んでいなかった材料を読む
  { name: "TURN_READ", defaultStage: { kind: "off" }, loadTimeOnly: true }, // ⚠ 2026-12-23 作業員W1（統括役の決め C・台帳 #1473 の続き）: 読み込み時の定数（ブレインのプロンプトの固定部の出力の欄 turnReadOutputItem）＝表を見ない・上げるのは env で。 // #681 3段（off／log／on）のうち「on の段」だけをこの名前で上げる（入らない番は今の既定 log・env の =off は off）
  { name: "IMAGE_READ_ROOMS", defaultStage: { kind: "off" } }, // #427 画像の読み取りに部屋ごとの帖数（画像の読みは会話の入れ物の外のことが多い＝効くのは all か env だけ）
  { name: "GENERAL_MOVEIN_ANSWER", defaultStage: { kind: "off" } }, // 2026-12-09 作業員F（台帳 #876・竹内さん 11/29）: 物件を指さない「最短でいつ入居」はその場で目安（材料の1行＋募集状況の確認の2段に倒れた番だけ返信に）
  { name: "TWO_STAGE_EQUIP_DEFER_BRINGIN_ONLY", defaultStage: { kind: "off" } }, // 2026-12-09 竹内さんの決め（作業員F）: 設備の問いの後回しは初めての持ち込みの番だけ・送った/確かめた部屋の設備は先に答えと確認・交渉の約束→ピックアップ（two-stage planPromiseSequence）
  { name: "PROPERTY_REF_ANCHOR_HINT", defaultStage: { kind: "off" } }, // 2026-12-09 作業員F（q034・58ae93f3）: 探す話の中の「この部屋みたいに」の指し先を台帳の文に「比べの元」の1行で（▶ にはしない・current_property の取り違えの材料）
  { name: "BRAIN_COND_OBJECT_SOURCE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員F: BRAIN_COND_OBJECT_GUARD の当たる番（送った範囲・指し示し・持ち込み）のブレインの condition_change_type を brain-core の出口で消す（条件の橋・条件ブレイン・two-stage・現在の物件の行まで同じ答え）
  { name: "ACK_HEAD_ADDON_ASK", defaultStage: { kind: "off" } }, // 2026-12-09 作業員F（q567）: 了承の頭＋条件の言い足しの番で、ブレインの asks に無い言い足しの行を ask として足す（道は変えない・ack-head-addon-ask.ts）
  { name: "COND_TEXT_NUMERIC_FILL", defaultStage: { kind: "off" } }, // 2026-12-09 作業員F（統括役の頼み・65c2df5b 築浅）: format・p4 の書き込みで新しく足された文字（築浅・〇万以内・〇㎡以上）から数の列を一緒に書く（関所 gatePrefMapPath の入口・cond-text-numeric.ts）
  { name: "COND_TEXT_NUMERIC_AGE_MORE", defaultStage: { kind: "off" } }, // 2026-12-11 作業員F（条件の層の直す順5）: 新築・浅いほど・築年数はできるだけ新しい も築浅（10年）に
  { name: "AIX_CATALOG_BOUNDARY_NOTES", defaultStage: { kind: "off" } }, // 2026-12-12 作業員R1（#688・竹内さん 11/25「ここ大切に」）: AIX の一覧に隣の AIX との境目の1行（物件あった＝御見積書同封・確認の結果の後の探す約束・幅の候補日から時刻を選んだ＝待ち合わせ）。⚠ 一覧の文が変わる＝pct の間はキャッシュの前置きが2通り
  { name: "AIX_DICT_CARD", defaultStage: { kind: "off" } }, // 2026-12-15 作業員W1（#688・竹内さん 11/25「ここ大切に」）: 次の一手の候補の AIX の札（使う時・前提・隣との境目・手本を1か所で・aix-dict-card）。読み手はまだつないでいない（案は aix-dict-card の頭）
  { name: "PROMISE_STALE_CHECK_SKIP", defaultStage: { kind: "off" } }, // 2026-12-12 作業員R1（#688 根本③・統括役の決め）: 確認（＋見積）の約束を 物件確認した の結果で返した後の探す約束の番は、古い確認・見積の約束を先にしない（aix-task-link・pickupAfterCheckResult）
  { name: "VIEWING_MEETING_RANGE_PICK", defaultStage: { kind: "off" } }, // 2026-12-12 作業員R1（#688 根本③・統括役の決め）: 幅の候補日の中の時刻・「その時間帯で」を選んだ番は signal:viewing_flow_meeting_too_early で内覧調整に戻さない（viewing-range-pick.ts）
  { name: "VIEWING_MEETING_AGREED_WIDE", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W2（統括役「両方 AIX で種類が違う番」の残り20番・網 meeting_too_early の30日4回はスタッフの内覧調整0）: 時刻1つの打診を受けた番・日時を書いた後に住所を尋ねた番も、ブレインの待ち合わせ場所を内覧調整に戻さない（viewing-range-pick.ts）
  { name: "VIEWING_DECL_POSSIBLE_REASON", defaultStage: { kind: "off" } }, // 2026-12-13 作業員W2（統括役・根本点検 A2b）: こちらの「12/18日16:00よりお部屋ご案内可能ですので2部屋ご案内させていただきます」の「可能ですので」（言い切りの理由）を打診の語として外さず、内覧の確定の宣言と読む（viewing-premature.findStaffViewingDeclaration・段の読み・台帳・出口の免除が同じ値を見る）
  { name: "ESTIMATE_PROMISE_FIRST", defaultStage: { kind: "all" }, loadTimeOnly: true }, // 2026-12-27 作業員W1（#1491・10/28 の決まり「悪化0を確かめた直しは既定を on」・統括役の頼み）: 既定 all に。試験 epf1227n（504ba1699・OpenAI・4問×3）悪化0・良化3・材料の欠け0／昼の組 9問は q497 の悪化1 を 11a70a880 で直した。戻し方: 読み込み時の定数なので表の行では戻らない＝本番 env に ESTIMATE_PROMISE_FIRST=off を入れて出し直す（estimate-promise-first.ts の既定も all・=off で今までの文に1字も違わず戻る）。⚠ 読み込み時の定数（turn-contract の BRAIN_TURN_CONTRACT_RULES＝プロンプトの固定部分）＝上げるのは all か env だけ。2026-12-24 作業員W1（#1491・竹内さんの決め ce45f2ac「初期費用はどれくらい？」「見積も見せて」は、返信（作成してお送りします）→あとで AIX【見積書】）: answerableDirectRule の★の見積・初期費用／sentCostEstimateRule の送った物件の見積を約束の返信が先に・すぐ AIX(estimate)・two_choice_narrow(estimate)・主のお部屋の見積書の上書きも揃える（持ち込みの見積は触らない・estimate-promise-first.ts）
  { name: "ESTIMATE_CHECK_FIRST", defaultStage: { kind: "off" } }, // 2026-12-09 作業員F（竹内さんの決め a092eb66・棚卸し）: 確認＋見積の約束の残り／7日以内にこちらが送り・確かめていない部屋の見積の依頼は【物件確認した】が先（estimate-check-first.ts）
  { name: "ESTIMATE_CHECK_FIRST_WIDE", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W2（統括役「見積書送る⇄物件確認した の11番」・23460・a092eb66 ①）: 確認＋見積の約束を「確認し、」の形と、最後の文でない（後に別の約束を書いた）まだ果たしていない見積の約束からも読む（estimate-check-first.ts・ESTIMATE_CHECK_FIRST も on の時だけ）
  { name: "BRAIN_DEMOTE_CHECK_PROMISE", defaultStage: { kind: "off" } }, // 2026-12-09 作業員F（竹内さん 7c426287「確認の約束はブレインにまかせてよい」）: ブレインの依頼に確認の約束が無い番は check_question で書き換えない（check-question-brain-first.checkQuestionKeepSrc）
  { name: "BRAIN_CHECK_RESULT_TURN", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（確認の札の材料の1行・check-tag.ts・記録 facts.checkTag/digest.ck は常に）
  { name: "AIX_MOVEIN_ABOUT_PICKER", defaultStage: { kind: "off" } }, // 2026-12-11 作業員C（竹内さん 58ae93f3・KB【決定】P1）: 退去予定でない物件の入居日の問い→場面の証拠 about_move_in・now（AIX 物件について→入居日について を直接・確認の約束を挟まない）・退去予定は今まで通り（aix-movein-about.ts）
  { name: "BRAIN_CP_FLOOR_COLOR_READ", defaultStage: { kind: "off" } }, // 2026-12-30 作業員W1（台帳 #2125 案1・統括役 12/30 16:50 の OK・竹内さん cd550b96）: ブレインの check_pattern「mgmt_floor_color」（確認した（条件・交渉）→床の色について）を brain-check-pattern.ts の名簿で捨てずに読む（入口の catalog は既に見せている＝入口で見せて出口で捨てる静かな壊れ・全部の結果で 6/6 が捨てられていた）
  { name: "SENT_SCOPE_EQUIPMENT_AIX", defaultStage: { kind: "off" } }, // 2026-12-08 作業員L2（竹内さん KB 379f3ca0）: 送った物件の中の設備の問い→材料の1行と check_pattern sent_equipment（AIX 物件について→設備について）
  { name: "AIX_TEMPLATE_VERBATIM", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（竹内さん KB 1eba4f39）: AIX の続きの決まった文（②申込時フォーマット（続き）等）は AI 最適化で書き直さずテンプレートの文のまま（aix-template-verbatim.ts）
  { name: "PICKER_SUGGEST_PROMISE", defaultStage: { kind: "off" } }, // 2026-12-25 作業員W1（台帳 #1664・AI 提案 dda1630f approved・竹内さん 12/24「設備についてのピッカーに、こう光ってたら押しやすい」）: 管理会社に確認した のおすすめを約束の要件名から（【必ず】と同じ表）・設備の網・画面から外したピッカーは光らせない（画面＝client-stages の名簿・picker-suggest.ts）
  { name: "PICKER_SUGGEST_LOG", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（統括役の決め①）: AIX を送った時のピッカーのおすすめと実際の選びを prefill.picker_suggest に（記録だけ・段を all に上げて使う）
  { name: "CHECK_NAME_FILL", defaultStage: { kind: "off" } }, // 2026-12-08 作業員C（同）: 物件確認した の物件名の先入れと記録（決定論）
  { name: "PROPERTY_AGE_FROM_YEAR", defaultStage: { kind: "off" } }, // 2026-12-08 作業員C（同）: お客様が送った物件の資料の築年を「築年月」の形からも取る（決定論の読み取り）
  { name: "WORKPLACE_AREA_CUE", defaultStage: { kind: "off" } }, // 2026-12-08 作業員A（案 B）: 職場・〇〇寄り・〇〇線も視野 → 条件の変更の案（記録だけ・workplace-area-cue）
  { name: "SENT_PROPERTY_STATION_READ", defaultStage: { kind: "off" } }, // 2026-12-08 作業員A（統括役の決め・案2/案3）: お客様が送ってきた物件の駅が取れない時だけ「駅 間取り」の行・徒歩の数字の落ちた交通の行から、正本に完全一致する駅を読む（customer-sent-property.stationByExactCanon）
  { name: "PORTAL_READ_STORE", defaultStage: { kind: "off" } }, // 2026-12-08 作業員A（竹内さん OK 案1-b）: お客様が送ってきた SUUMO の URL を受け取った時に読み customer_portal_reads に残す・🌟 と案 C が先に使う（portal-read-store.ts）
  { name: "SWITCH_NO_CTX_TABLE", defaultStage: { kind: "off" } }, // 2026-12-08 作業員C（統括役「入れ物の外の点検」(a)）: 入れ物の外でも前に読めた表の all（と off）を効かせる（yuma・pct は効かないまま）。表のこの行を all にすると on
  { name: "PAIR_BRAIN_FIRST", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（統括役・54f412ce）: 往復の型（CR_ANY 等）を参考に下げ、ブレインの方向を主に（reply-context.pairBrainFirstApplies）
  { name: "PAIR_BRAIN_FIRST_WIDE", defaultStage: { kind: "off" } }, // 2026-12-21 W1（統括役・find-offtarget-drafts の本番30日）: 往復の型の上書きの多い6型（ANY_QUESTION・PS_QUESTION・PS_POSITIVE・PS/PD/ANY_CONDITION_CHANGE）もブレインの方向を主・型は参考（reply-context.pairBrainFirstApplies・PAIR_BRAIN_FIRST の CR_ANY は変えない）
  { name: "HOLD_BRAIN_MOVE_FIRST", defaultStage: { kind: "off" } }, // 2026-12-23 W2（統括役・型G「言うべき一手が抜ける」13番・KB 246945a7・台帳 #1460）: 検討中の4型（PS/APPLY/VI/ES_THINKING）でブレインの方向に約束の一手（見積・新着）がある番だけ、ブレインの方向を主・型は参考（hold-brain-move-first.ts・刺さっている保留の新着だけは W1 の読みに従い入れない）
  { name: "ESTIMATE_REPORT_NOT_PROMISE", defaultStage: { kind: "off" } }, // 2026-12-23 W2（統括役・#744 AIX と返信の分けの誤り 9番の 20732・KB 246945a7・台帳 #1474）: 直前のこちらの塊で旧の見積の語に当たる文が全部「送った報告」（🌟御見積書同封させて頂きました 等）の時、見積作成宣言の繰り返しの門の二重の約束の旗を立てず報告の物件の見積の記録として渡す（estimate-report-read.ts・消す文は増えない）
  { name: "PROPERTY_THREAD_SAME_BUILDING_FOCUS", defaultStage: { kind: "off" } },
  { name: "VIEWING_NO_VIEW_ONE_PROPERTY_APPLY", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（はたけ 54f412ce）: 内覧なしの迷い × お部屋が1つ → 書き手への目的を申込の意思へ（道は変えない） // 2026-12-10 作業員F（竹内さん 12/10・はたけ 54f412ce の申込の取りこぼし）: 建物の名前だけの言及を今話しているお部屋に絞る（same-building-focus.ts）
  { name: "BRAIN_DIR_FULL", defaultStage: { kind: "off" } }, // 2026-12-11 作業員D（W18・竹内さん 12/11「ブレイン基準で連携」）: ブレインの方向を書き手へ160字で切らない（brain-dir-full.ts）
  { name: "CHECK_ALT_TAKEUCHI_FORM", defaultStage: { kind: "off" } }, // 2026-12-10 作業員D（竹内さん 12/10 19:15・提案 07f16c38/11e72a73）: 物件確認した→別の部屋（同じ間取り）を竹内さんの実物の形に（check-alt-room.ts）
  { name: "H4_CELL_STRIP", defaultStage: { kind: "off" } }, // 2026-12-10 作業員F（read-to-use ⑧）: 往復の型が方向を上書きした4型だけ本質に無い確認の約束を出口で消す
  { name: "TWO_STAGE_KEEP_BRAIN_AIX", defaultStage: { kind: "off" } }, // 2026-12-11 作業員F（B21・竹内さん「ブレイン基準で連携」）: ブレインの AIX を2段の約束に書き換えない種類だけ材料に下げる
  { name: "TWO_STAGE_KEEP_AIX_AFTER_PROMISE", defaultStage: { kind: "off" } }, // 2026-12-11 作業員F（B21 の目読み）: 会話の最後がこちらのピックアップの約束（後にお客様の発言なし）の番は、ブレインの物件の AIX を約束に書き換えない
  { name: "TWO_STAGE_KEEP_AIX_NO_CUSTOMER_TURN", defaultStage: { kind: "off" } }, // 2026-12-12 作業員R1（B21 の悪くなる51番の目読み）: 最後のこちらの発言の後にお客様の発言が無い番は、ブレインの AIX を2段の約束に書き換えない（30日 すぐAIX 5・約束 0）
  { name: "CURRENT_PROPERTY_CARRY", defaultStage: { kind: "off" } }, // 2026-12-11 作業員F（鮮度で戻る17番）: お客様の発言が空・お礼だけで間に別の物件が無い番は current_property に前の番の物件を持ち越す
  // 2026-12-11 作業員D（統括役・台帳 on と本番 off の照らし (b)）: 段の表は 12/09 の振り分け (a) から all なのに env だけで読んでいて効いていなかった5本（根本①）
  { name: "BRAIN_INPUT_KEY_STRICT", defaultStage: { kind: "off" } }, // #115 同じ入力の番はブレインの判断を使い回す（強制の読み直しでも鍵が同じなら）
  { name: "UNSEND_REFRESH", defaultStage: { kind: "off" } }, // #118 お客様の送信の取り消しで判断と下書きを片付けて分析し直す
  { name: "CHECK_FORM_VACATING_HOLD", defaultStage: { kind: "off" } }, // #207 退去予定の締めのお部屋抑えは申込が入りそうな時だけ（竹内さんの決定 No.16）
  { name: "PROMISE_RESTATE_MARK", defaultStage: { kind: "off" } }, // #442 同じ約束を何度も言う下書きに印（書き手の注記）
  { name: "PROMISE_KIND_WIDE", defaultStage: { kind: "off" } }, // #665 約束の種類の網の穴（見張りと B1）
  { name: "AREA_RANGE_FROM_TO", defaultStage: { kind: "off" } }, // 2026-12-12 作業員S（竹内さん 12/12・実物 b375bb14「梅田から堀江ぐらいまで」が読めずエリアに「入居時期・急ぎ」）: 「AからBまで」「A〜B」を両端をつなぐ線の間の駅＋町の表の駅に（案A・乗り換え1回まで）・ラベル無しの行の入居時期の見出し・別の欄の語をエリアに入れない関所・関所の「〜」区切り（area-range-from-to.ts）
  { name: "AREA_RANGE_REST_NFKC", defaultStage: { kind: "off" } }, // 2026-12-12 作業員S2（古い行の開き直し案で見つけた）: 希望エリアの欄の範囲を駅に直す時、全角の「～」で書いた範囲（f786388b「松屋町～南堀江」）も外せるよう字をそろえる（desired-area-stations.ts）
  { name: "AREA_RANGE_LINE_SECOND", defaultStage: { kind: "off" } }, // 2026-12-12 作業員S2（竹内さんの答え 12/12 23時台「範囲が第一・沿線は第二」・実物 79f97cea「御堂筋線梅田～大国町までの間 御堂筋線が繋がってれば他の駅でも」）: 範囲の駅を第一（希望エリアの欄・条件の段）・書き添えの線の他の駅を第二（area-second-tier・直通の北大阪急行は入れない）（area-range-line-second.ts）
  { name: "AREA_RANGE_SIBLING_LINES", defaultStage: { kind: "off" } }, // 2026-12-12 作業員S2（竹内さん 12/12「他の場合でもちゃんと判断」・実物 cd0503c7 地下鉄7本の区間の大正〜京橋が環状線に）: 並べた範囲の線の決まらない区間は、同じ文の他の区間（2つ以上・全部地下鉄）か「地下鉄」の語で地下鉄の線を選ぶ（area-range-from-to.ts・KB 70d37b07 の当てはめ）
  { name: "AREA_LIST_LOOKBACK", defaultStage: { kind: "off" } }, // 2026-12-12 作業員S2（竹内さん 12/12「地域や駅についてちゃんと読みとる」・実物 e8154cab 7駅の列→「大物」1駅）: 空の希望エリアを1駅で埋める時、前の通（行ができる前も含む・24時間）でお客様が並べた駅の列の一部なら列で書く（area-list-lookback.ts・condition-write-arbiter-server）
  { name: "WATCH_FIRST_MOVE", defaultStage: { kind: "off" } }, // 2026-12-16 W2（統括役の決め・KB 1c850ca2）: 見張りの判定に「この番の最初の一手」（次のお客様の通より前のスタッフの最初の送信）が文か AIX かを verdict_detail.first_move に並べる（記録だけ・決定論・今の数え方は残す・watch-first-move.ts）
  { name: "LINE_WATCH_MONEY_SAME", defaultStage: { kind: "off" } }, // 2026-12-24 W2（KB 246945a7・本物の外れの事実7番）: 見張りの物差し V2f＝両方が金額を言った食い違いを値・幅（前半／後半／台）・会話で比べ直す（watch-money-same.ts）。2026-12-28 統括役: 見張りの判定を変える＝90% の数（reply_match_28d）が動く（前の説明の「記録だけ」は誤り・段の表は訳付きの off・台帳 #1575）
  { name: "LINE_WATCH_MISS_CAUSE_FACT_ROOT", defaultStage: { kind: "off" } }, // 2027-01-01 W1（#2221・KB 178b3086）: 外れの原因の分けで食い違いを事実の根（言い足し・物差しの揺れ・土台が無い等）で分け直す・記録の分けだけ（材料に入らない）・01/02 朝に段上げ
  { name: "SIMPLE_REC_TAKEUCHI_FORM", defaultStage: { kind: "off" } }, // 2026-12-16 W2（竹内さん「AIX物件オススメのシンプルの部分の質も…実際竹内が送っているように」KB 2b64e02e）: シンプルの時だけ竹内さんの実送信の形（・始まり・家賃（合計）・間取り：・駅・新着の1文）の注記を利用者の文の最後に置く（simple-rec-form.ts・入口だけ）
  { name: "SIMPLE_REC_BULLET_FIX", defaultStage: { kind: "off" } }, // 2026-12-16 W2（KB 2b64e02e・1a4792c2）: シンプルの文で見出しの下に「・」の行が1つも無い時だけ行頭に「・」を足す出口（足すだけ・竹内さんの実送信 123通で変わるのは「・」無しの1通だけ・simple-rec-form.ts fixSimpleBullets）
  { name: "CHECK_SOURCE_AXIS", defaultStage: { kind: "off" }, loadTimeOnly: true }, // ⚠ 2026-12-23 作業員W1（統括役の決め C・台帳 #1473 の続き）: 読み込み時の定数（ブレインのプロンプトの固定部の check_pattern の注 checkSourceSchemaNote）＝表を見ない・上げるのは env で。 // 2026-12-16 W2（竹内さんの決め・出所で選ぶ）: 確かめた結果のボタン→ピッカーを情報の出所（募集の確認・資料・管理会社）で選ぶ（check-source.ts・brain-check-pattern・判断の手本・LINE の1行・globalThis.__switchStagedOn の口）
  { name: "RESULT_NOW_READY_LINE", defaultStage: { kind: "off" } }, // 2026-12-16 W2（竹内さん e97d7467「営業時間も見る」）: 今すぐ結果を出せるかの事実の1行（管理会社の営業時間・台帳の候補・資料の空き）（result-now-ready.ts・材料だけ・決め打ちにしない）
  { name: "DOC_FACT_AIX", defaultStage: { kind: "off" } }, // 2026-12-16 W2（竹内さん ebf25577「資料の事実は全部 AIX」・79d3d6ca 退役）: 資料に答えがある番を返信にしていた4か所（confirm_topic/contract_terms_in_material）を AIX【物件確認した→物件について】へ（印 +doc_fact_aix・check-source.ts・globalThis.__switchStagedOn の口）
  { name: "AIX_CATALOG_DECIDED", defaultStage: { kind: "off" } }, // 2026-12-27 作業員W1（台帳 #1943・統括役 12/27 18:57）: ブレインの AIX の一覧（catalogBlockForBrain）の古い線（「資料にあれば返信（8巡目）」など33行）を竹内さんの今の決め（12/16 ebf25577・7aef7138 ほか・行ごとに KB の id）で差し替える・判断の順番②に資料の事実の例外・分かれ道の1段（aix-catalog-decided.ts・印 aix_catalog_decided・off は一覧が1字も変わらない）
  { name: "AIX_MOVEIN_DOC_ROUTE", defaultStage: { kind: "off" } }, // 2026-12-31 作業員W1（台帳 #2168・竹内さん 7b576a28・統括役 12/31 の書面2の OK）: 入居日の問いを資料で分ける表（movein-doc-route）を4つの読み手（場面の証拠の注・AIX の一覧・資料の道・出口）で使う。AIX_MOVEIN_ABOUT_PICKER も on の時だけ効く
  { name: "AIX_CATALOG_ABOUT_SIBLINGS", defaultStage: { kind: "off" } }, // 2026-12-31 作業員W1（台帳 #2125 案5・統括役 12/31 の OK＝設備だけ）: 出口が SENT_SCOPE_EQUIPMENT_AIX で読む sent_equipment がブレインの一覧に出ない（名札で mgmt_equipment と1つにまとめて落ちる）ずれを閉じる。on かつ出口が読む時だけ【物件について】に 設備について（sent_equipment）の行と、確認した→設備について の境目の線（aix-catalog-about-siblings.ts・印 aix_catalog_about_siblings・off は一覧が1字も変わらない・入居日は入れない）
  { name: "LEARN_BUNDLE_REBUILD_ONLY_NEW", defaultStage: { kind: "off" } }, // 2026-12-20 W2（竹内さん「拡張ツールかなりおもい」）: 学びの束は時間で古くても、前の束より後に動きの記録・監査が無ければ作り直さない（夜の30分ごとの作り直し 19回/晩・learn-rebuild-new-rows.ts）
  { name: "LEARN_SUPERVISOR_THINK_NO_FRESH", defaultStage: { kind: "off" } }, // 2026-12-20 W2: supervisor-think の cron が ?fresh=1 で 22:20 の広い束（30日）を狭い3日の束で上書きしていた（12/19 id 3173→3174）→ 今ある束を読む
  { name: "SUPERVISOR_PRO_PROMPT_ORDER", defaultStage: { kind: "off" } }, // 2026-12-20 W2（竹内さん「プロンプトキャッシュ」）: 統括 Pro の材料を変わりにくい物→変わる物の並びに・lead を後ろに（当たり 41%→60% 以上の目安・supervisor-pro-cache.ts）
  { name: "SUPERVISOR_PRO_REUSE_SAME", defaultStage: { kind: "off" } }, // 2026-12-20 W2: 統括 Pro の材料の hash が12時間以内の前回と同じなら呼ばずに前の答え（meeting.pro_cache）を使う
  { name: "JUDGE_PARALLEL_LOAD", defaultStage: { kind: "off" } }, // 2026-12-20 W2（統括役の頼み）: /api/property-brain/judge のお客様ごとの材料（約10本・順番で 4.4〜8.9秒）を同時に読み・同じお客様は60秒控え（送った物件と条件の行は毎回・judge-parallel-load.ts）
  { name: "LOOP_LOST_SEPARATE", defaultStage: { kind: "off" } }, // 2026-12-20 W2（指示書 brief_stall_loop_lost の1）: 拡張 2.8.379 の error_kind=loop_lost（裏が落ちて一括が途切れた回）を完走にも止まりにも数えず別に数える・札は LOOP_LOST の warn だけ（見立てを頼まない）・cause_key は loop_lost:<site>:<最後の段>（audit-loop-lost.ts）
  { name: "SWEEP_FROM_LAST_STEP", defaultStage: { kind: "off" } }, // 2026-12-20 W2（同 2）: 見回りの75分を作成からでなく最後の進み（steps の最後の at）から数える（長く進んでいる回を切らない・audit-loop-lost.sweepShouldAbandon）
  { name: "CUSTOMER_ID_CONV_NARROW", defaultStage: { kind: "off" } }, // 2026-12-20 W2（同 4）: GET /api/property-customers?id= の会話を全部（2.4〜4.8秒）読まず本人と親の分だけ読む（応答の形は同じ・customer-list-page.parentConvIdsToFetch）
  { name: "LIST_PAGE_PARALLEL", defaultStage: { kind: "off" } }, // 2026-12-23 W2（台帳 #1481・竹内さん「土台整えて改善」「質が悪くなったら一番あかん」）: GET /api/property-customers?view=list&offset= の読み（順番に5回・2.7〜3.3秒）を同時に2回（親が変わった時だけ3回）に・返す中身は off と同じ（customer-list-page.loadListPage）。入れ物の外で読む＝上げる時は all か env
  { name: "AUTOMATION_PENDING_LIGHT", defaultStage: { kind: "off" } }, // 2026-12-20 W2: /api/automation/pending の候補を選ぶ列だけ読む・戻しと期限切れの片付けを1分に1回（automation-pending-light.ts）
  { name: "SUMMARY_REQ_GROUNDED", defaultStage: { kind: "off" } }, // 2026-12-11 要約の要望をお客様の発言の根で分ける（物件への質問・根の無い条件）
  { name: "COND_CHANGE_UPDATE_14", defaultStage: { kind: "off" } }, // 2026-12-20 W1（竹内さん KB 300dd028「条件変わったら14日以内の物件で新条件で検索」）: 条件が最後に物件を出した日より後に変わった人の最初の検索は更新日14（手の値が先・午後の便の1より先）・一覧に condition_changed_at（rp-update-days.condChangeBaseDays・search-update-days-server.planUpdateDaysFor）
  { name: "REPLY_MATCH_AIX_BY_TEXT", defaultStage: { kind: "off" } }, // 2026-12-21 W2（統括役の頼み・型E）: 返信の一致の物差しで、AI は AIX・スタッフは AIX の中身（管理会社の答え・案内の時間）を手打ちの番を判断の一致に数える（見張りの aix_by_text_staff_fact と揃える・記録だけ・aix-by-text-turn.ts）
  { name: "REPLY_MATCH_AIX_BY_TEXT_KINDS", defaultStage: { kind: "all" } }, // 2026-12-24 W1 午後（統括役・KB 31314d83 ②「記録だけ・出口の決定論は試験なしで即 all」）: 既定 all（数える台本は段の表を読まない＝コードの既定 reply-match-daily.replyMatchAixByTextKindsOn も all・毎日の数字の detail.measure に版と名前）。元: 2026-12-24 W1（統括役 12/24 05:48・型E 12問・KB 246945a7）: 返信の一致の物差しで、ブレインの AIX と同じ種類の中身（申込の受け・保証会社・費用の内訳・内覧の待ち合わせ／時刻の変更）をスタッフが手打ちした番を一致に（aix-by-text-turn.aixContentByText・30日 41番の型E のうち7番・90日 223番のうち15番・目で読んで誤り0・記録だけ）
  { name: "REPLY_MATCH_AIX_SAME_TEXT", defaultStage: { kind: "all" } }, // 2026-12-24 W1 午後（統括役・KB 31314d83 ②）: 既定 all（コードの既定 reply-match-daily.replyMatchAixSameTextOn も all・30日 11番・誤り0）。元: 2026-12-24 W1（統括役 12/24「一致の物差しの穴2つ」(a)・KB 246945a7）: 返信の一致の物差しで、AI は AIX・スタッフはまとまりで押さずに AI の下書きと同じ文を手打ちした番（見張りの文の近さ exact／acts_equal_close＝返信の番の中身の一致と同じ線）を一致に（aix-by-text-turn.aixSameTextTurn・30日 11番・目で読んで誤り0・acts_equal_employee_wording は 20380 が本物の外れなので入れない・記録だけ）
  { name: "REPLY_MATCH_AIX_ESTIMATE_BY_TEXT", defaultStage: { kind: "off" } }, // 2026-12-24 W1（統括役 12/24「一致の物差しの穴2つ」(b)・KB 246945a7）: 返信の一致の物差しで、AI は見積書の AIX・スタッフは返事のまとまりで見積書を手で送った（過去形の送った文）番を一致に（aix-by-text-turn.aixEstimateSentByText・30日 0番＝手打ちの「お送りしました」は全部まとまりの後の AIX の添え書きで、後の AIX は番の道にしない BURST_ROUTE ① と同じ線・記録だけ）
  { name: "REPLY_MATCH_LATER_AIX", defaultStage: { kind: "off" } }, // 2026-12-21 W2（統括役の頼み・型F/型M）: 返信の一致の物差しで、AI は返信・スタッフも同じ中身の文を送った後に次の手の AIX を押した番を判断の一致に数える（見張りの文の判定が same／same_meaning の時だけ・記録だけ・reply-match-daily.laterAixAfterSameText）
  { name: "REPLY_MATCH_BURST_ROUTE", defaultStage: { kind: "off" } }, // 2026-12-23 W1（統括役の頼み・竹内さんの決め 9e0ef8e5）: 返信の一致の物差しで、スタッフの道を番の返事のまとまり（burst）で決める・内覧の挨拶だけの番と AI の道が無い番は数えない・スタッフがまとまりで AIX の番は AI の約束が全部その AIX（まとまり・その後）で果たされたら一致（本物の外れの表の作り realmiss-table と同じ3つの決め・記録だけ・scripts/lib/reply-match-burst-route.ts）
  { name: "SENT_IMAGE_SHEET_URLS", defaultStage: { kind: "off" } }, // 2026-12-21 W2（統括役の頼み・①材料が届いていない）: 画像だけで記録された送った資料（sent_image_properties・物件確認した／見積書の AIX の資料）の image_url も読み、送った物件の現況・入居可能日（image_details）をブレインに届ける（sent-props-text.sentImagePropsSelect）
  { name: "KB_REACH_GAP_MORNING", defaultStage: { kind: "all" } }, // 2026-12-23 W2（統括役の頼み・根本①決めたのに届いていない）: 毎朝の1枚に、竹内さんの P1 の返信の決めのうちコードの印も状況の表（kb-situations.json）も無い＝ブレインに届く道の無い行の数を1行（記録だけ・kb-reach-gap.ts）
  { name: "STATION_MAP_SERVE_STATIONS_ONLY", defaultStage: { kind: "off" } }, // 2026-12-23 W2（竹内さん 12/23「拡張が押せへんかった駅…自己学習できる方法に」・KB 1c8fe0f8）: GET /api/station-map が否定の控え（unknown）・町（town:）・誤字（typo:）・駅でない語（not_station）を配らない（station-miss-learn.stationMapRowsToServe・本番 113行・入居時期・急ぎ・柏里…が駅として押されていた）
  { name: "SITE_STATION_ALIAS_LEARN", defaultStage: { kind: "off" } }, // 2026-12-28 作業員W2（台帳 #2022・竹内さんの決め d58ff188「押せなかった駅を、スタッフが手で押した記録やサイトの札から学んで貯める表を作る」）: 毎朝の scripts/station-miss-learn.ts --apply-sure が、読み替えの確かな物（2回以上・駅の表の名・同じ札に別の駅が無い）を表 site_station_aliases に書く（off＝案と数だけ・app/lib/site-station-aliases.ts aliasLearnPlanOf）
  { name: "DAILY_IMPROVE_SHARE", defaultStage: { kind: "all" } }, // 2026-12-23 統括役（竹内さん 12/23 の頼み・KB fd22c4de）: 朝の報告の後に売上番長グループへ1日1回の改善の共有（DB の事実だけ・LLM なし・記録と知らせだけ）
  { name: "CRON_LOG_TRIGGER", defaultStage: { kind: "all" } }, // 2026-12-24 W1（stage-coverage の落ち・自分の 315c4cf08）: cron_run_logs.result_json の trigger（schedule／manual）を書く（既定 all＝動きは変えない・=off で止まる・cron-log-wrap.cronTriggerOn・記録だけ）
  { name: "IMPORTANCE_FLOOR", defaultStage: { kind: "all" } }, // 2027-01-01 統括役（台帳 #2242・KB 47a264e1＝竹内さん 01/01「重要度がめっちゃ低いから抜ける・めっちゃ重要なところちゃんと分かるように」）: 竹内さんが答えた問いの source_ref が指す開いた行を、柱の列の床の帯（pillar_order -40〜-11）へ毎回自動で置く（台帳の並べだけ・ブレインの材料と文は変えない）。表の行 off で今までの点の並べだけに戻る
  { name: "ROLLOUT_WATCH_APPLY", defaultStage: { kind: "all" } }, // 2027-01-01 統括役（台帳 #2236・KB ea6e70ef＝竹内さん 11/27「悪化したら自動で1段戻す・env は書き換えない」）: 夜の見張り rollout-watch の戻しの門を段の表で読む（env dry のまま 12/24〜01/01 の8晩、戻しが一度も書かれなかった）。表の行 off で dry に戻る・env ROLLOUT_WATCH=off は非常口
  { name: "ROLLOUT_WATCH_SE_LINE", defaultStage: { kind: "all" } }, // 2026-12-24 W1（台帳 #1591・統括役の決め 1「線を変える（W1 の案のまま）」・C 確かめ）: 夜の見張り rollout-watch の下げる線を max(今の線, 2.5×SE) を2晩続けて・印の番は段を変えた時から各10番・all の前後比べは後ろ3日40番からに（記録だけ＝段に書くのは ROLLOUT_WATCH=on の時だけ・12/24 は dry・=off で 12/24 の形に戻る・app/api/cron/rollout-watch）
  { name: "FORECAST_WATCH_TURNS", defaultStage: { kind: "all" } }, // 2026-12-24 W1（台帳 #1591・統括役の決め 3「見込みの物差しを替える」・C 確かめ）: これからの自動の見込みは見張りの番（watch:match_7d・7日で約126番・線は max(2pt, 2.5×SE)）で判定・core:conductor_aix は判定に使わず記録だけ・窓を過ぎた細い pending は「細い（n<MIN_N）」と注を付けて pending から外す（判定し直さない・数は別に）。記録だけ＝ブレインの答えは変えない・=off で 12/24 の形・scripts/lib/forecast-watch-turns.ts
  { name: "SECOND_TAKEUCHI_IMPORT", defaultStage: { kind: "all" } }, // 2026-12-24 W1（台帳 #1613／#1624・竹内さんの決め KB 20a19fea・6241d4b1・統括役の決め 12/24 15:42「名簿の3本…記録だけ既定 on」）: 第2の竹内 ①記録（takeuchi_records）を元の表から毎日の cron（JST 03:50）で取り込む（記録だけ・LLM なし・費用 0・返信と AIX は読まない・=off で止まる・second-takeuchi-import-server.secondTakeuchiImportOn）
  { name: "SECOND_TAKEUCHI_PREDICT", defaultStage: { kind: "all" } }, // 2026-12-24 W1（同上）: 第2の竹内 ③予想（takeuchi_predictions）に竹内さんへの問いのおすすめ・予想を1行ずつ・答えが来たら当たり外れ（owner_verdict か rule・人の採点は書き換えない・記録だけ・LLM なし・=off で止まる・secondTakeuchiPredictOn）。SECOND_TAKEUCHI_BOOK（試験までは off）はまだ作っていない＝名簿に入れない
  { name: "SECOND_TAKEUCHI_POINTER_KEEP", defaultStage: { kind: "all" } }, // 2026-12-24 夜 W1（台帳 #1635 の found_gap・統括役の答え (b)「進めてください（コード・既定 on・テストつき）」）: 第2の竹内の取り込みで、帳面の写し（source=kb）の合流先の決めが P2/P3 で作られない時は、帳面の行を指示として残す（現行の決めだけ・退役した決めは残さない・合流先ができたら残した行を退役）。記録だけ（takeuchi_records）・=off で今まで通り（行き先なし）
  { name: "VIEWING_CHECK_OTHER_APPLICATION", defaultStage: { kind: "off" } }, // 2026-12-23 W1（台帳 #1432・竹内さんの決め b474e476・見張り 25033・試験 q671）: 他の方の申込が入っている部屋の内覧の依頼（日時なし）は、すぐ AIX【内覧調整】にせず内覧できるかの確認の約束（viewing-other-application.ts・two-stage の viewing_check）
  { name: "BRAIN_AIX_FOLLOWS_PROMISE_ONLY", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W2（本物の外れの型E・KB be81beea・竹内さんの決め ce45f2ac）: 見積書送る／物件確認した の AIX なのにブレイン自身の依頼が約束だけの番を約束の返信に揃える（aix-follows-contract ④）
  { name: "FC_VERIFY_KEEP_OTHERS", defaultStage: { kind: "off" } }, // 2026-12-24 W1（統括役・本物の外れ q800 #23218・KB 246945a7）: 最終チェックの照合（FABRICATED_*）の後に、照合の対象でない指摘（RULE_VIOLATION 等）を残す（app/lib/fc-verify-keep-others.ts）。off は今と同じ
  { name: "SECOND_TAKEUCHI_PRESS_ONCE", defaultStage: { kind: "all" } }, // 2026-12-25 作業員W2（台帳 #1682 の決め2・統括役 12/25「取り込みの側の二重（2通目以降の押し）は元でも直す（はい）・今ある欄の中で、1回の押しを1行にする」）: 第2の竹内の取り込みで、押した AIX の2通目以降を同じ押しの行の also_in に（記録だけ・既定 all・=off で通ごとに1行に戻る・古い行は消さない＝読み手の関所 dedupePressedAix が落とす）
  { name: "CONDUCTOR_DECISION_RECORD", defaultStage: { kind: "all" } }, // 2026-12-25 作業員W2（統括役の決め 12/25 (a)「meta.conductor_decision v1・記録だけ・純関数1つ・brain-core は呼び出し1行」）: 番ごとの統括の判断書（状況・重点と優先・候補 2〜4・予測・選んだ手・渡した物・手元の材料）を meta と digest.cdv に記録だけ（返信と AIX とプロンプトは変えない）。=off で作らない
  { name: "LINKAGE_META_FROM_LAST", defaultStage: { kind: "all" } }, // 2026-12-25 作業員W2（台帳 #992・統括役の決め 12/25「見張りの読む元を last_brain_meta に」）: 連携の地図の見張りが読む判断の記録を conversations.last_brain_meta（brain_full_analyzed_at）に（旧の suggested_aix_meta は通・送信で消え省略の番でも時刻が進む＝3日で5件）。見張りの数え方だけ・返信と AIX は変えない。=off で旧の読み
  { name: "ROUTE_PROGRESS_FULL_TURNS", defaultStage: { kind: "all" } }, // 2026-12-28 統括役（台帳 #1711）: 旧と新を4晩並べた（12/24〜12/27・新の番は旧の約1.4倍・候補の一致は約7pt 低く進みはほぼ同じ・晩ごとに安定）→ 既定 all（止める時は env の ROUTE_PROGRESS_FULL_TURNS=off・on の日に scripts/route-full-turns.ts --rebase-forecast --apply）。2026-12-25 作業員W2（台帳 #1682・統括役の決め1 12/25 2時「guideTurnsOf を fullTurnsOf に揃える（はい）」・KB b8746c44）: 申込までの地図の監査（audit-route-progress-takeuchi＝route:next_match_60d・route:progress_60d と同じ json を読む駅ごとの数の元）の主の番を全部の記録の番（turn-segments の正本・fullTurnsOf と同じ）にする（記録だけ・ブレインの判断も文も変えない。既定 off の間は旧の番で出し、新の番の数を compare.jsonl に並べる・3日並べて 3日以内に on・on の日に scripts/route-full-turns.ts --rebase-forecast --apply で台帳の見込みを始め直す）
  { name: "AIX_BROUGHT_TURN_FIRST", defaultStage: { kind: "off" } }, // 2026-12-25 W1（台帳 #1662 の 1・提案タブ d29406b8 承認済み）: 物件確認した の物件名の先入れで ▶（その番の物件）が持ち込みの中にあれば先頭へ（本番の記録 262通で +5・−1＝既定 off）
  { name: "AIX_BROUGHT_OURS_EMPTY", defaultStage: { kind: "all" } }, // 2026-12-25 W1（同 3）: 持ち込みが無い時は ▶ のこちらの物件（送った・オススメした物件）の名前だけ先入れ（件数に数えない・画面の型（物件あった／なかった）で +2・−0・空で送った通に入る 0＝既定 on・10/28 の決め）
  { name: "NEAR_OPINION_WAIT", defaultStage: { kind: "off" } }, // 2026-12-26 W1（台帳 #1765・統括役の OK・KB 4c9a9e9a／92c024b6）: 入口の意見（近い竹内さんの番）の読みを待つ秒を 2秒→5秒（本番 30日で 1,028回のうち時間切れ 769・conductor-near-opinion.nearOpinionWaitMs・brain-core は同じ行で関数に）。off は今の 2秒
  { name: "NEAR_OPINION_TOP2", defaultStage: { kind: "off" } }, // 2026-12-26 W1（同上・770c76bb ⑤ 決め打ちにしない）: 入口の意見の1行を「割合 0.8 以上の1つ」から「上位2つの一手と割合」に（返信は種類・AIX はボタン×ピッカー＝#1736 の鍵・conductor-near-opinion の中だけ）。off は今と1字も同じ
  { name: "NEAR_MAP_KEY_RECORD", defaultStage: { kind: "off" } }, // 2026-12-28 作業員W2（台帳 #1890 A・統括役の決め 12/28「A と B を1つの正本で」）: 入口の意見の近い番を 80件・線 0.3 で引いて行の駅と細かい状態を読み、受け取りの所で「文の近さ＋0.05×同じ駅＋0.1×同じ細かい状態」で並べ替えた答えをログ（brain:near-map）にだけ出す（材料は今のまま・記録だけ・app/lib/near-map-key.ts）
  { name: "NEAR_MAP_KEY", defaultStage: { kind: "off" } }, // 2026-12-28 作業員W2（同上）: 並べ替えた意見を入口の意見の1行に使う（記録の1行も出す）。試験の off／on の後に段で上げる
  { name: "NEAR_SUB_READ", defaultStage: { kind: "off" } }, // 2026-12-28 作業員W2（台帳 #1890 B・統括役の条件 (a)〜(e)）: 今の番の細かい状態を伏せた状況の文だけで gpt-6-luna に裏で読ませ provider_shadow_logs に記録だけ（1日 $0.1 まで・DeepSeek に送らない・app/lib/near-sub-read.ts）
  { name: "BRAIN_DIGEST_AFTER_AIX_TEMPLATE", defaultStage: { kind: "all" } }, // 2026-12-28 作業員W2（台帳 #2025 ②・統括役 12/28 16時台の OK）: 判断の記録の digest に AIX の後のテンプレの名前 aat（40字まで・本文ではない）を残す。#2025 ③ で組の表の選び cmb（24字まで・短い字だけ）も同じスイッチに束ねた。記録だけ・off は digest が1字も変わらない（brain-decision-ledger.brainDecisionDigestExtra）。2026-12-29 作業員W2（#2025 の済みの線「既定 on」・10/28 の決まり）: 本番は表で 12/28 19時台から all（cmb 17行中16行）＝既定も all（読む側の3つ目の引数 STAGE_ALL と同じ値・止めるのは =off／表の off）
  { name: "NEAR_OPINION_LINE_TO_COMPOSE", defaultStage: { kind: "all" } }, // 2026-12-27 作業員W1（#1793・10/28 の決まり・統括役の頼み）: 既定 all に（試験 nlc1227 p1〜p3＋取り直し nlc1227r 悪化0）。戻し方: 段で読む＝表（rollout_overrides）の行を off か env の =off（near-opinion-line.ts の既定も all）。2026-12-26 W1（台帳 #1793・統括役の 05:00 の合図）: 近い番の意見を読む口（near-opinion-line.nearOpinionTextOf）を digest の符号（meta.near_opinion: timeout・-|n 等）から意見の番だけの読む側の1行（meta.near_opinion_line）に。本番で LLM に届くのは文の統括の設計図の注記だけ。off は今と1字も同じ
  { name: "CONDITION_MAP_LINE", defaultStage: { kind: "off" } }, // 2026-12-27 W1（台帳 #1759 柱4・統括役 12/27 2時台の 5)「呼ばれない3つを包みにつなぐ・既定 off・印付き・brain-core は今の呼び出しのまま」）: 条件の地図の1行（前回の検索で拡張が使った値と条件の要約の食い違い＝狭い向きの欄・金額は出さない）を物件出しの条件の段の包み brain-pickup-tiers の後ろに（condition-map-brain.brainConditionMapMaterial・印 condition_map＝食い違いの欄の数・試験の回は出さない＝写しに search_audits が無い）。off は今と1字も同じ
  { name: "STRATEGY_TABLE_LINE", defaultStage: { kind: "off" } }, // 2026-12-27 W1（同上）: 作戦の表の候補（今の位置の葉を竹内さんのこの駅の一手の多い順に 進める2・待つ2）を申込までの地図の文の後ろに（route-map-extras.withRouteMapExtras・apply-route-map の包み・印 route_strategy＝候補の数）。off は今と1字も同じ
  { name: "ROUTE_ARMS_LINE", defaultStage: { kind: "off" } }, // 2026-12-27 W1（同上）: 駅の中の分かれ道（腕）の1行と時刻で送る手（番への返しにはしない）を同じ所に（apply-route-map の routeArmOf・routeTimedArmsOf・印 route_arm）。off は今と1字も同じ
  { name: "PROPERTY_STAGE_LINE", defaultStage: { kind: "off" } }, // 2026-12-28 W1（台帳 #1971 ③・#657 の子・統括役 12/28 05時台「物件ごとの段・既定 off のスイッチの下で影の材料に」）: 生きている物件ごとの段（送った→見積→内覧の調整・予定→内覧後→申込）の1行を申込までの地図の文に（route-map-extras・駅は変えない・印 property_stage）
  { name: "STATION_EXPECT_LINE", defaultStage: { kind: "off" } }, // 2026-12-28 W1（台帳 #1964・柱4・KB 181aad1b）: 駅の想定（竹内さん本人の最新の記録から毎朝作る表 quality_daily route:station_expect・次の駅・一手ごとの次の駅・駅の申込の見込み）の1行を申込までの地図の文に（route-map-extras・off は DB も読まない・印 station_expect）
  { name: "MAP_TREE_LINE", defaultStage: { kind: "off" } }, // 2026-12-28 W1（台帳 #2004 ④・柱4・統括役 12/28 13時台の OK）: 地図の木（竹内さん本人の番の木 quality_daily route:map_tree の今の節〔駅→駅:場面→お客様の通・薄い段は上の段へ戻す〕と、その節の本人の一手の数）を地図の文に1行足す。数だけ・一手を勧めない（P0 9eb6aa9c）・同じ番に駅の想定の1行が出る時は次の駅を外す・申込への一番太い道は出さない（#2003）。off の時は地図の文も digest も1字も変わらない
  { name: "MAP_TREE_ROUTES_LINE", defaultStage: { kind: "off" } }, // 2026-12-28 W1（台帳 #2003・柱4・統括役 12/28 16時台の OK）: 逆算の道（竹内さん本人の番の木の今の節から申込まで、1手先の駅を k=3 通り・木の1つ目＋駅の段で埋める・道ごとに網の一番太い道と網の割合の積・その道の会話が実際に申込まで行った割合・今の駅の実際の申込の割合）を地図の文に1行足す。数だけ・どの道で進めるかはブレインが選ぶ（P0 9eb6aa9c）・同じ番に駅の想定の1行が出る時は1手先の割合を外す。off の時は地図の文も digest も1字も変わらない
  { name: "MAP_TREE_ROUTES_FIT", defaultStage: { kind: "off" } }, // 2026-12-29 W1（台帳 #2003 手5「当てはめて判断」・KB 5c06b451・3b3bacfb・統括役 12/29 19時台の OK）: 道の当てはめ（竹内さん本人の番の木の今の駅の次の駅の全部＝細分化した道を k 本に絞らず、今の節の数で 当てはまりそう〔割合 5% 以上〕／少ない／数で外せる〔今の節 10番以上と親の段の両方で 0〕に分ける）の1行を地図の文に足す。on の番は逆算の道の1行の代わり・数だけ・どの道が当てはまるかはブレインが会話と把握を読んで決める（P0 9eb6aa9c）・同じ番に駅の想定の1行が出る時は割合を外す・出た番は木の1行の次の駅を外す。off の時は地図の文も digest も1字も変わらない
  // 2027-01-02 統括役（#2253・KB 180ef0ef）: 作ったまま off で「段の名簿に無い」＝試験に通っても段の表で on に出来なかった物（読み手を stagedOn に替えた7本＋もう段で読んでいた BRAIN_MATERIAL_PARALLEL）
  { name: "BACKPLAN_NEXT_STONE", defaultStage: { kind: "off" } },
  { name: "BACKPLAN_TO_WRITER", defaultStage: { kind: "off" } },
  { name: "STATION_STATE_LINE", defaultStage: { kind: "off" } },
  { name: "BRAIN_ESTIMATE_REACTION", defaultStage: { kind: "off" } },
  { name: "BRAIN_FULFIL_TURN", defaultStage: { kind: "off" } },
  { name: "SUBSTATE_CONTEXT", defaultStage: { kind: "off" } },
  { name: "SUBSTATE_MULTI_STATION", defaultStage: { kind: "off" } },
  { name: "BRAIN_MATERIAL_PARALLEL", defaultStage: { kind: "off" } },
  { name: "BRAIN_ROUTE_FIT", defaultStage: { kind: "off" } }, // 2026-12-30 W1（台帳 #2003 L2 の2段目・KB 5c06b451・3b3bacfb・P0 9eb6aa9c・竹内さんの答え c3cdbbce＝最大5本まででよい・統括役 12/30 19時台の書面の OK）: 道の当てはめ（MAP_TREE_ROUTES_FIT）の1行の後ろに、ブレインが道ごとに判断する道（木の頭 最大4本＋竹内さんの似た番の次の駅の頭1・最大5本・app/lib/brain-route-fit）の名前を「／判断する道: ①…」で足し、詳しく書く道を4本にする。MAP_TREE_ROUTES_FIT が on で1行が出る番だけ効く・候補が無い番と off の時は地図の文も digest も1字も変わらない・入らない時は L1 の縮め方→段を落とす（印 brain_route_fit_dropped）
  { name: "NEAR_MAP_COLS_LATER_READ", defaultStage: { kind: "all" } }, // 2026-12-31 2時台 W1（台帳 #2003 L2 の3段目の戻すスイッチ・統括役 12/30 20時台の頼み・名前は 21時台の決め「既定は on（今の 68b6d3940 の形）。off の時は、前の URL（later・turn_at なし）で読む」）: on＝入口の意見の地図の段の列を turn_at・later つきで読む（BRAIN_ROUTE_FIT の on と off で同じ URL）／off＝前の URL で読み、判断する道の似た番の行を置き場に置かない（BRAIN_ROUTE_FIT が on でも置かない）。app/lib/brain-route-similar-store.ts
  { name: "BRAIN_READ_FIRST", defaultStage: { kind: "off" } }, // 2026-12-29 W1（台帳 #2064 案2・統括役 12/29 16:44 の決め・竹内さん KB P1 253a706b）: ブレインを2回呼ぶ（② 読む→③〜⑤ の数→一手・app/lib/brain-read-first.ts）。on の最初の1回だけ・1回目が使えない番は今の1回
  { name: "BRAIN_READ_INTAKE", defaultStage: { kind: "off" } }, // 2026-12-29 W1（台帳 #2064 案1・統括役 12/29 17:56 の頼みの変更「② の形を3案で比べる」・竹内さん 2bd2b56a・KB 5e4aef1e）: 入口の統括の LLM が ② の読み（今の駅・訳・読みの1行）も書き、ブレインの1回の最後に読みの駅で引いた ③〜⑤（app/lib/read-intake.ts・brain-read-first.ts）。off は入口とブレインの送る文が今と1字も同じ
  { name: "BRAIN_READ_ORDER", defaultStage: { kind: "off" } }, // 2026-12-29 W1（台帳 #2064 案3・同上）: ブレインは1回のまま、地図の行を最後のブロックへ移し、答えの欄の順を 読み→駅→一手 に頼む（app/lib/brain-read-first.ts）。off は今と1字も同じ
  { name: "SCENE_TREE_LINE", defaultStage: { kind: "off" } }, // 2026-12-27 W1（同上）: 大きな地図の木（竹内さんの全部の記録の駅ごとの内覧・申込の割合と申込まで行った番の一手・scripts/build-route-record-snapshot.ts の写し route-record-snapshot・印 scene_tree＝読んだ節の深さ）を同じ所に。off は今と1字も同じ
  { name: "AIX_FLOW_OLD_MAP_DROP", defaultStage: { kind: "off" } }, // 2026-12-30 作業員W1（台帳 #1727 案④ (0)・竹内さん 05036e16・統括役 12/30 13時台）: 流れの注（aix-flow-note）の【成約実績・次打ちマップ】（aix_transition_stats＝成約会話の次の AIX の累計・全スタッフ・期間なし）をブレインに渡さない。on で buildAixTransitionMap が空＝毎回の分析と戦略の層の2か所とも消える（brain-core は触らない）
  { name: "EXT_SNAP_POLL_ABORT", defaultStage: { kind: "all" } }, // 2026-12-24 作業員W2（竹内さん「シンガポールにしてたやつ…エラー起きてるはず」・KB 14097f34）: 拡張の心拍 GET /api/extension-snapshots?poll=1 の DB の3本を1つの締め切り 6秒で切り 200＋error（12/23 夜の60秒の時間切れ6回は Supabase 全体の詰まり・拡張は 8秒で切っている＝見える事は同じ・返信の材料に触らない＝既定 all・=off で今の形・extension-snapshots.snapPollAbortOn・入れ物の外で読む）
];

/** コードの既定を on にした部品の「版の変わり目」（その既定が入った commit の日・JST）。brain_switch_versions に出ない物の all に上がった日 */
export function codeDefaultOnDayOf(name: string): string | null {
  return STAGED_SWITCHES.find((r) => r.name === name)?.codeDefaultOnDay ?? null;
}

/** 表を読む（時間切れ・失敗は空＝env だけ）。純粋に近い形で試せるように読み手を渡せる */
export async function loadOverridesSafe(
  load: () => Promise<RolloutOverride[]> = () => loadRolloutOverrides(),
  timeoutMs = PREPARE_TIMEOUT_MS,
  // 2026-12-03 作業員D: 時間切れ・失敗の時、前に読めた表があればそれを使う（ROLLOUT_STALE_OK=on の時だけ渡す・既定は今まで通り空）
  lastKnown: () => RolloutOverride[] | null = () => (rolloutStaleOk() ? lastKnownOverrides() : null),
  // 2026-12-08 作業員C（統括役「入れ物の外の点検」(a)・D の見つけ「冷えた起動の1回目は 1.5秒で時間切れ→段が off に倒れる」）:
  //   SWITCH_NO_CTX_TABLE の時は ROLLOUT_STALE_OK が無くても、時間切れ・失敗で前に読めた表（lastKnownOverrides・5分以内）に倒す。倒れた回数は [switch-stage:no-ctx] fallback に出す
  noCtxTableOn: () => boolean = () => noCtxTableOnNow(),
): Promise<{ rows: RolloutOverride[]; fellBack: boolean }> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  // 2026-12-25 作業員W2（台帳 #1487 の続き・記録だけ）: 渡す表が2回とも落ちた後の空の控えなら cold-empty-served の ctx に数える（答えは変えない）
  const fallback = (why: "timeout" | "error") => { const k = lastKnown() ?? (noCtxTableOn() ? lastKnownOverrides() : null); noteFallback(k !== null, why); noteColdEmptyServed("ctx", k ?? []); return { rows: k ?? [], fellBack: true }; };
  // 冷えた起動（前に読めた表がまだ無い）の1回目だけ、待ちを COLD_PREPARE_TIMEOUT_MS まで延ばす（その実体の最初の1番だけ・2番目からは控えをすぐ返す）
  const waitMs = rolloutStaleOk() && lastKnownOverrides() === null && timeoutMs === PREPARE_TIMEOUT_MS ? COLD_PREPARE_TIMEOUT_MS : timeoutMs;
  try {
    const timeout = new Promise<null>((res) => { timer = setTimeout(() => res(null), waitMs); });
    let failed = false;
    const rows = await Promise.race([load().catch(() => { failed = true; return null; }), timeout]);
    if (rows) noteColdEmptyServed("ctx", rows);
    return rows ? { rows, fellBack: false } : fallback(failed ? "error" : "timeout");
  } catch { return fallback("error"); } finally { if (timer) clearTimeout(timer); }
}
/**
 * 冷えた起動の1回目（控えがまだ無い）の抜けを無くす先読み: サーバーでこのモジュールが読み込まれた時に表を1回読み始める（待たない）。
 * ROLLOUT_STALE_OK=on の時だけ（画面・鍵の無い所では loadRolloutOverrides が何もしない）
 */
export function prefetchRolloutOverrides(): void {
  if (typeof window !== "undefined" || !rolloutStaleOk()) return;
  void loadRolloutOverrides().catch(() => undefined);
}
prefetchRolloutOverrides();

/** 番の入口で1回: 会話 id と表を読んで入れ物の中身を作る（同じ番の中で2回目は読まず今の物を返す）。
 *  入れ物に入れるのは呼んだ側で enterSwitchStage(await loadSwitchStageCtx(id)) と書く（async の関数の中の enterWith は await の後だと呼んだ側に届かないため） */
export async function loadSwitchStageCtx(conversationId: string | null | undefined, load?: () => Promise<RolloutOverride[]>): Promise<SwitchStageCtx> {
  const cur = als.getStore();
  if (cur && cur.conversationId === (conversationId ?? null)) return cur;
  const { rows, fellBack } = await loadOverridesSafe(load);
  return { conversationId: conversationId ?? null, overrides: rows, loadedAt: Date.now(), fellBack };
}
/** 呼んだ関数のこの後の流れ（await の先も含む）で stagedOn が ctx を読む */
export function enterSwitchStage(ctx: SwitchStageCtx): SwitchStageCtx { als.enterWith(ctx); return ctx; }
/** テスト・台本用: 入れ物の中で fn を回す */
export function runWithSwitchStage<T>(ctx: SwitchStageCtx, fn: () => T): T { return als.run(ctx, fn); }
export function currentSwitchStage(): SwitchStageCtx | null { return als.getStore() ?? null; }

/** 2026-12-23 作業員W1（統括役の決め C・台帳 #1473 の続き）: 読み込み時の定数（名簿の loadTimeOnly）の名 */
const LOAD_TIME_ONLY: ReadonlySet<string> = new Set(STAGED_SWITCHES.filter((s) => s.loadTimeOnly).map((s) => s.name));
/** 表に行を書く道具が使う: 読み込み時の定数の名なら断る理由（書いてよい名は null） */
export function loadTimeOnlyRefusal(name: string): string | null {
  return LOAD_TIME_ONLY.has(name) ? `${name} は読み込み時の定数（名簿の loadTimeOnly）＝表の行は効かない・上げる／戻すは env（Vercel）で` : null;
}
/** 段階で読む（同期）。入れ物が無い所（テスト・台本・画面）は会話 id 無し・表は空＝env だけの答え（今と同じ） */
export function stagedOn(name: string, env: Env = typeof process !== "undefined" ? process.env : {}, defaultStage: Stage = { kind: "off" }): boolean {
  if (LOAD_TIME_ONLY.has(name)) return stageOn(name, null, env, [], defaultStage); // 2026-12-23 作業員W1（統括役の決め C・台帳 #1473 の続き）: 読み込み時の定数は表を見ず env／コードの既定だけ（プロンプトと番ごとの読みを揃える）
  const ctx = als.getStore();
  if (!ctx) { noteNoCtxRead(name); return stageOn(name, null, env, noCtxTable(env), defaultStage); }
  return stageOn(name, ctx.conversationId ?? null, env, ctx.overrides ?? [], defaultStage);
}

// 2026-12-08 作業員C（統括役「入れ物の外の点検」・竹内さん「完了して反映できていないのもあるのでは」）:
//   入れ物（ALS）の外で名簿の名前を読むと、表（rollout_overrides）の段は all も含めて効かない（overrides=[]＝env だけ）。
//   その読みを名前ごとに覚え、本番（Vercel）は1つの実体につき名前ごとに1回だけ [switch-stage:no-ctx] を出す（記録だけ・答えは変えない）。
//   table= は前に読めた表のその名前の段（表を一度も読んでいない実体は unknown）。名前ごとに1回なので止める口は置かない（env だけの新しい名前を増やさない・stage-coverage）
const noCtxSeen = new Set<string>();
function noteNoCtxRead(name: string): void {
  if (typeof window !== "undefined" || noCtxSeen.has(name) || !STAGED_SWITCHES.some((s) => s.name === name)) return;
  noCtxSeen.add(name);
  if (!process.env.VERCEL) return; // 本番（Vercel）だけ出す＝試験・台本の出力は汚さない
  const known = lastKnownOverrides();
  const row = known?.find((o) => o.switch_name === name);
  try { console.warn(`[switch-stage:no-ctx] ${name} table=${known === null ? "unknown" : row ? row.stage : "none"}`); } catch { /* 記録だけ */ }
}
// 2026-12-08 作業員C（統括役「入れ物の外の点検」(a)・根の直し）: 入れ物の外でも、前に読めた表（rollout_overrides・5分以内）で読む。
//   会話 id は無い＝効くのは表の all（と off）だけ。yuma・pct は今と同じく効かない（安全側）。表が冷えている時は今まで通り空＝env だけで、裏で1回読み始める。
//   SWITCH_NO_CTX_TABLE（既定 off）: env の =on か、表のその行が all の時だけ（表の行も同じ控えから読む）。自動返信の関所 AUTO_GATE_* は stageOn に空の表を渡す形なので変わらない
let noCtxWarmAt = 0;
/** SWITCH_NO_CTX_TABLE が今 on か（env の =on か、前に読めた表のこの行が all） */
function noCtxTableOnNow(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  if (typeof window !== "undefined") return false;
  return stageOn("SWITCH_NO_CTX_TABLE", null, env, lastKnownOverrides() ?? [], { kind: "off" });
}
/** 表の読みが時間切れ・失敗で倒れた回数（理由 timeout／error と、cache＝前に読めた表で読めた・empty＝表なし＝env だけ）。本番は1分に1回まで出す。
 *  読みの中の失敗（fetch failed など・前の行を返す／冷えて空）は rollout の [switch-stage:no-ctx] read-error に出る */
const fallbackCount = { cache: 0, empty: 0, timeout: 0, error: 0 };
let fallbackLoggedAt = 0;
function noteFallback(usedCache: boolean, why: "timeout" | "error" = "timeout"): void {
  if (usedCache) fallbackCount.cache++; else fallbackCount.empty++;
  fallbackCount[why]++;
  if (!process.env.VERCEL || Date.now() - fallbackLoggedAt < 60_000) return;
  fallbackLoggedAt = Date.now();
  try { console.warn(`[switch-stage:no-ctx] fallback timeout=${fallbackCount.timeout} error=${fallbackCount.error} cache=${fallbackCount.cache} empty=${fallbackCount.empty}`); } catch { /* 記録だけ */ }
}
/** 試験・点検用: 倒れた回数 */
export function fallbackCounts(): { cache: number; empty: number; timeout: number; error: number } { return { ...fallbackCount }; }
function noCtxTable(env: Env): RolloutOverride[] {
  if (typeof window !== "undefined") return [];
  const known = lastKnownOverrides();
  if (known === null && Date.now() - noCtxWarmAt > 60_000) { noCtxWarmAt = Date.now(); void loadRolloutOverrides().catch(() => undefined); }
  if (known) noteColdEmptyServed("noctx", known); // 2026-12-25 作業員W2（#1487 の続き・記録だけ）: 前に読めた表が2回とも落ちた後の空なら数える
  if (!stageOn("SWITCH_NO_CTX_TABLE", null, env, known ?? [], { kind: "off" })) return [];
  return known ?? [];
}
/** 試験用: 入れ物の外の表の読み（SWITCH_NO_CTX_TABLE の時だけ表の行・それ以外は空） */
export function __noCtxTableForTest(env: Env): RolloutOverride[] { return noCtxTable(env); }
/** 入れ物の外で読まれた名簿の名前（この実体で・試験と点検用） */
export function noCtxReads(): string[] { return [...noCtxSeen].sort(); }
/** 試験用 */
export function __resetNoCtxReadsForTest(): void { noCtxSeen.clear(); }
export const STAGE_ALL: Stage = { kind: "all" };
export const STAGE_OFF: Stage = { kind: "off" };

// 2026-11-29 作業員L: 画面の側からも読まれる表（company-facts 等）が、この部品を import せずに段階で読めるように（サーバーで読み込まれた時だけ置かれる）
(globalThis as { __switchStagedOn?: typeof stagedOn }).__switchStagedOn = stagedOn;

// ─── 2026-12-06 作業員A（竹内さんの決め「本番の会話で影の比べ」・BRAIN_SHADOW_COMPARE 既定 off）: 影の比べの入れ物の印 ───────────────
//   影の回し（brain-shadow-server）は同じ入れ物に shadow を付けて analyzeConversation を回す。
//   readOnly: その流れの DB の書き込みを止める（supabase-server の fetch の包みが globalThis.__brainShadowReadOnly を読む）
//   preflight: ブレインを呼ぶ前の材料の印だけ取って止める（brain-core の [preflight-marks] の所）
//   provider: "deepseek" の流れは、fetch の包み（llm-alt-provider）が Claude 宛ての呼び出しを全部 DeepSeek に回す（伏せてから・Claude には戻さない）。
//     ds は包みが数える: routed＝DeepSeek に回した数・usd＝その費用（混雑時は2倍・llm-price.altUsageUsd）・stops＝個人の値で止めた理由・errors＝DeepSeek の失敗
export type BrainShadowDsNote = { routed: number; usd: number; stops: string[]; errors: string[]; names?: string[] };
// 2027-01-01 作業員W1（台帳 #2185・BRAIN_SHADOW_OPENAI_STAGE_UP 既定 off）: provider "openai" の流れは振り分けを変えない（本番と同じ道・包みの DeepSeek の道は通らない）。
//   oa は使用量の記録の出口（llm-usage-recorder）が数える: usd＝この対の額（名札は ":bshadow"）・calls＝記録の数・claudeSkip＝Claude に出ようとした最初の名札（送らずに止めた＝この対は見送り）
export type BrainShadowOaNote = { usd: number; calls: number; claudeSkip: string | null };
export type BrainShadowCtx = { readOnly: boolean; preflight: boolean; marks?: string[]; provider?: "deepseek" | "openai" | null; ds?: BrainShadowDsNote; names?: string[]; oa?: BrainShadowOaNote };
export class BrainShadowPreflightStop extends Error { constructor(public readonly marks: string[]) { super("[brain-shadow] preflight stop"); } }
export function brainShadowNow(): BrainShadowCtx | null { return (als.getStore() as (SwitchStageCtx & { shadow?: BrainShadowCtx }) | undefined)?.shadow ?? null; }
/** brain-core の材料の印の所で1行: 影の下見の回しなら印を持って止める（本番・試験では何もしない） */
export function brainShadowPreflightStop(marks: Record<string, number>): void {
  const s = brainShadowNow();
  if (!s?.preflight) return;
  // 印は入れ物にも残す（途中で例外が握られて null が返っても、回す側が読める）
  s.marks = Object.keys(marks).filter((k) => (marks[k] ?? 0) > 0).sort();
  throw new BrainShadowPreflightStop(s.marks);
}
(globalThis as { __brainShadowReadOnly?: () => boolean }).__brainShadowReadOnly = () => !!brainShadowNow()?.readOnly;
/** 2026-12-24 作業員W1（SHADOW_STAGE_ON_NOW・既定 off・統括役の頼み「30本が0回の穴」の④）: 影の入れ物の中だけ、影が上書きした名（reason が brain-shadow で始まる行）を返す。
 *  rollout.stageOnNow は表を直に読み入れ物を見ない＝ACK_SOFT_NEXT（brain-core が stageOnNow で読む）は影で on にしても off のまま・印 ack_soft_next が出ず30日0回だった。
 *  stageOnNow が globalThis.__brainShadowOverrideOf でこれを読む。本番・試験（影の入れ物の外）・スイッチ off・影が触っていない名は null＝今と同じ */
export function brainShadowOverrideOf(name: string): RolloutOverride | null {
  if (!brainShadowNow()) return null;
  const r = als.getStore()?.overrides.find((o) => o.switch_name === name && /^brain-shadow/.test(String(o.reason ?? "")));
  return r && stagedOn("SHADOW_STAGE_ON_NOW") ? r : null;
}
(globalThis as { __brainShadowOverrideOf?: typeof brainShadowOverrideOf }).__brainShadowOverrideOf = brainShadowOverrideOf;
(globalThis as { __brainShadowPreflightStop?: typeof brainShadowPreflightStop }).__brainShadowPreflightStop = brainShadowPreflightStop;
/** 影の DeepSeek の流れか（fetch の包み・willRouteAlt が globalThis.__brainShadowDeepseek で読む）。本番・試験・Claude 片側の影は null */
export function brainShadowDeepseekNow(): BrainShadowDsNote | null {
  const s = brainShadowNow();
  if (!s || s.provider !== "deepseek") return null;
  return (s.ds ??= { routed: 0, usd: 0, stops: [], errors: [], names: s.names ?? [] });
}
(globalThis as { __brainShadowDeepseek?: typeof brainShadowDeepseekNow }).__brainShadowDeepseek = brainShadowDeepseekNow;
/** 2027-01-01 作業員W1（#2185）: 影の OpenAI の対の流れか（使用量の記録の出口・fetch の包みが globalThis.__brainShadowOpenai で読む）。本番・試験・DeepSeek の影は null */
export function brainShadowOpenaiNow(): BrainShadowOaNote | null {
  const s = brainShadowNow();
  if (!s || s.provider !== "openai") return null;
  return (s.oa ??= { usd: 0, calls: 0, claudeSkip: null });
}
(globalThis as { __brainShadowOpenai?: typeof brainShadowOpenaiNow }).__brainShadowOpenai = brainShadowOpenaiNow;
