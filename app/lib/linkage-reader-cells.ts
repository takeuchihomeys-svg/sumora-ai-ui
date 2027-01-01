// app/lib/linkage-reader-cells.ts — 正本ごとの読み手の表の「新しい7つの読み手」の升と、正本の印の名前（台帳 #1695 ①・純関数のデータだけ・DB/LLM なし）
// 2026-12-25 作業員W2（統括役 12/25 02:06「#1695 の受け取る側の名前（13個・linkage-gap-matrix の Sink を広げる）… これで #1695 ①（正本ごとの読み手の表）を始めてください」・
//   竹内さん 12/25「連携・連鎖の足りない所があったら新しく作って強化する仕組みで、ずっと強化」・KB f85dd958）。
//   形は linkage-gap-reply-rows.ts と同じ（linkage-gap-matrix が import して LINKAGE_GAP_SOURCES の升に重ねる・ぶつからないよう別ファイル）。
//   升の決め方（12/25 にコードを読んで決めた・印は SOURCE_MARKS）:
//     on/off … 読み手のコード（注釈を除いた行）に正本の印がある。via＝その行のファイル・viaMark＝当たった印（試験 linkage-readers.test.ts が実在を確かめる）。
//               off は読むコードはあるが既定 off のスイッチの奥／作戦の表は「読み手とつなぎ」より後ろの割り当て（段2〜3 でつなぐ・#1681）
//     none  … 読み手のファイルのどこにも正本の印が無い（試験が毎回読み直し、印が出たら「表が古い」で止める）
//     unknown … 正本に印の名前が無い（文の決まり・締め・信頼の一文＝語の網だけ）
//   測る側（shadow・exam）は「読む」でなく「測っている（測れる）か」: exam＝試験の台帳の写し（brain-exam の LEDGER_ORDER）か届いたかの印（exam-snapshot-need の SWITCH_TARGET_MARK）がある、
//     shadow＝DB の shadow_targets にその正本のスイッチの行がある（12/25 の読み・毎晩の読み直しは ② の点検）
import type { GapCell, GapSource, Sink } from "./linkage-gap-matrix";

/** 12/25 に足した読み手（統括役の名前）。今までの7つ（intake・brain・compose・writer・aix2・final・combo）は linkage-gap-matrix の LEGACY_SINKS */
export const NEW_SINKS = ["aix_button", "aix_picker", "handoff", "shadow", "exam", "second_takeuchi", "strategy"] as const;
export type NewSink = (typeof NEW_SINKS)[number];

/** 正本の印の名前（コードの中でその正本を指す名前: スイッチ・表の名前（"" 付き）・モジュールの名前・meta の欄）。名前の前後が英数字・_・- の時は当たりにしない */
export const SOURCE_MARKS: Readonly<Record<string, readonly string[]>> = {
  f_check_order: ["CHECK_ORDER_TABLE", "check-order", "check_order"],
  f_mindset: ["CUSTOMER_MINDSET", "customer-mindset", "customer_mindset", "ROUTE_MINDSET_LINE"],
  f_station: ["ROUTE_DIGEST", "apply-route-map"],
  f_next_stone: ["ROUTE_NEXT_STONE_LINE", "route-next-stone"],
  f_backplan: ["APPLY_ROUTE_BACKPLAN", "route-backplan"],
  f_promise_flow: ["BRAIN_CHECK_PROMISE_FLOW"],
  f_card: ["AIX_STATE_CARD", "aix-state-card", "aix_state_card"],
  f_aims_after: ["TURN_AIMS_AFTER", "turn-aims-after", "turn_aims_after"],
  f_focus: ["CONDUCTOR_FOCUS", "conductor-focus", "conductor_focus"],
  brain_combo: ["CHAIN_INSIGHT_LINE", "chain-patterns", "chain_insight"],
  reply_exemplar: ["TAKEUCHI_EXEMPLAR", "takeuchi_exemplars", "takeuchi-exemplar"],
  reply_knowledge: ["ai_reply_knowledge", "match_reply_knowledge", "AIX_SECOND_KNOWLEDGE"],
  reply_rules: [],
  reply_form_slots: ["COMPOSE_FORM_SLOTS", "COMPOSE_PHRASE_CATALOG"],
  reply_tsunagi: ["TSUNAGI_ONE_PLACE"],
  reply_closing: [],
  reply_trust: [],
  reply_timeline: ["BRAIN_SITUATION_TIMELINE", "situation-timeline", "SITUATION_WRITER_TIMELINE_PROMISES"],
  pickup_select: ["PICKUP_WHY_TO_BRAIN", "PICKUP_WHY_PENDING_MATCH", "pickup_why", "pickup-why"],
  aix_state_card: ["AIX_STATE_CARD", "aix-state-card", "aix_state_card"],
  brain_decided: ["AIX_BRAIN_READ_CARD", "AIMS_AFTER_AIX_TOO", "turnAimsForAixCard"],
  brain_decided_our_side: ["OUR_SIDE_TO_COMPOSE", "AIX_SECOND_DECIDED", "our_side_note", "conductor-our-side"],
  route_backplan_out: ["APPLY_ROUTE_BACKPLAN", "BACKPLAN_TO_WRITER", "BACKPLAN_NEXT_STONE", "route-backplan"],
  estimate_tool: ["\"estimate_records\"", "BRAIN_ESTIMATE_RECORDS", "CONDUCTOR_INTAKE_ESTIMATE"],
  reaction_predict: ["BRAIN_REACTION_PREDICT", "reaction-predict"],
  quote_interest: ["customer_interest_points"],
  property_check: ["now_fulfillable", "TASK_RESULT_FROM_AIX", "\"line_tasks\""],
  viewing_calendar: ["\"viewings\"", "\"viewing_history\"", "\"calendar_events\""],
  image_read: ["SIP_JUDGE", "SIP_WHY_TO_BRAIN", "\"image_details\"", "\"sent_image_properties\""],
  doc_read: ["SENT_IMAGE_FACTS_TO_BRAIN", "sent-props-text"],
  promise_ledger: ["promise-calendar", "promise-tracker", "promise-reminders", "CONDUCTOR_OVERDUE_PROMISES", "\"sent_facts\"", "check_tag"],
  customer_memo: ["\"customer_memos\"", "customer-memo"],
  deal_data: ["CONDUCTOR_DEAL_FLOW_LINE", "DEAL_FLOW_PRE_APPLY_LINE", "deal_flow", "applying_pattern"],
  lessons: ["CONDUCTOR_LESSONS", "conductor-lessons", "conductor_lessons"],
  kb_rules: ["\"system_design_thinking\"", "kb: [\""],
};

const NONE: GapCell = { state: "none" };
const UNK: GapCell = { state: "unknown", note: "正本に印の名前が無い（語の網だけ）＝印を決めてから数える" };
const ST = 1681; // 作戦の表の割り当て（W1 の #1681 段2〜3 でつなぐ）
const planned = (viaMark: string, note: string, sw?: string): GapCell => ({ state: "off", item: ST, via: "app/lib/strategy-table.ts", viaMark, ...(sw ? { switch: sw } : {}), note: `作戦の表に割り当て（${note}・段2〜3 でつなぐ・#1681）` });
const exam = (viaMark: string, note: string, file = "scripts/lib/exam-snapshot-need.ts"): GapCell => ({ state: "on", via: file, viaMark, note });
const SHADOW_DB = "db:shadow_targets（12/25 の読み・毎晩の読み直しは #1695 ②）";
/** 何も当たらない正本の7つ（none）。印の無い正本は unknown */
const blank = (unknown = false): Record<NewSink, GapCell> => Object.fromEntries(NEW_SINKS.map((s) => [s, unknown ? UNK : NONE])) as Record<NewSink, GapCell>;
const cellsOf = (over: Partial<Record<NewSink, GapCell>>, unknown = false): Partial<Record<NewSink, GapCell>> => ({ ...blank(unknown), ...over });

/** 正本 id → 新しい7つの読み手の升（全部の正本×7つを書く＝空けない。空けると試験が止める） */
export const READER_CELLS: Readonly<Record<string, Partial<Record<NewSink, GapCell>>>> = {
  f_check_order: cellsOf({ strategy: planned("check-order", "統括の読み手 conductor の where") }),
  f_mindset: cellsOf({ strategy: planned("ROUTE_MINDSET_LINE", "気持ち×駅→一手の固定表を畳む", "ROUTE_MINDSET_LINE") }),
  f_station: cellsOf({
    handoff: { state: "on", via: "app/lib/staff-todo-list.ts", viaMark: "apply-route-map", note: "やることリストの並び（申込までの地図の近さ）" },
    strategy: { state: "on", via: "app/lib/strategy-table.ts", viaMark: "apply-route-map", note: "葉の駅（RouteNodeId）" },
  }),
  f_next_stone: cellsOf({ strategy: planned("route-next-stone", "次の石＝その駅の進める葉の次の手の駅") }),
  f_backplan: cellsOf({
    exam: exam("APPLY_ROUTE_BACKPLAN", "on の回に届いたかの印 route_backplan"),
    shadow: { state: "on", via: SHADOW_DB, switch: "APPLY_ROUTE_BACKPLAN", note: "影の比べの的（stage on・印 route_backplan）" },
    strategy: planned("APPLY_ROUTE_BACKPLAN", "逆算＝葉の next をたどって合流まで", "APPLY_ROUTE_BACKPLAN"),
  }),
  f_promise_flow: cellsOf({ exam: exam("BRAIN_CHECK_PROMISE_FLOW", "写しに要る行と印 check_promise_flow") }),
  f_card: cellsOf({ exam: exam("AIX_STATE_CARD", "写しに要る行と印 aix_state_card") }),
  f_aims_after: cellsOf({ strategy: planned("turn-aims-after", "判断の後の目的・中期を選んだ葉から作る") }),
  f_focus: cellsOf({}),
  brain_combo: cellsOf({ exam: exam("CHAIN_INSIGHT_LINE", "印 chain_insight") }),
  reply_exemplar: cellsOf({ second_takeuchi: { state: "on", via: "app/lib/second-takeuchi-records.ts", viaMark: "takeuchi_exemplars", note: "竹内さんの記録に手本の行を重ねる（exemplarMerge）" } }),
  reply_knowledge: cellsOf({}),
  reply_rules: cellsOf({}, true),
  reply_form_slots: cellsOf({}),
  reply_tsunagi: cellsOf({}),
  reply_closing: cellsOf({}, true),
  reply_trust: cellsOf({}, true),
  reply_timeline: cellsOf({}),
  pickup_select: cellsOf({
    exam: exam("PICKUP_WHY_TO_BRAIN", "写しに要る行（送った物件）と印 pickup_why"),
    shadow: { state: "on", via: SHADOW_DB, switch: "PICKUP_WHY_PENDING_MATCH", note: "影の比べは済み（stage done）" },
  }),
  aix_state_card: cellsOf({ exam: exam("AIX_STATE_CARD", "写しに要る行と印 aix_state_card") }),
  brain_decided: cellsOf({
    exam: exam("AIMS_AFTER_AIX_TOO", "AIX の番の狙いの印 aims_after_aix"),
    strategy: planned("AIX_BRAIN_READ_CARD", "AIX の文へブレインの読み＝葉の label・push・次の手（#827）", "AIX_BRAIN_READ_CARD"),
  }),
  brain_decided_our_side: cellsOf({}),
  route_backplan_out: cellsOf({
    exam: exam("APPLY_ROUTE_BACKPLAN", "on の回に届いたかの印 route_backplan"),
    shadow: { state: "on", via: SHADOW_DB, switch: "APPLY_ROUTE_BACKPLAN", note: "影の比べの的（stage on）" },
    strategy: planned("APPLY_ROUTE_BACKPLAN", "逆算の計画を表から作る", "APPLY_ROUTE_BACKPLAN"),
  }),
  estimate_tool: cellsOf({
    aix_button: { state: "none", note: "AIX の統括に渡す事実の帳面の種類（conductor-meta の ROLE_FACT_KINDS.aix_desk＝物件・約束・済み・内覧）に見積が無い" },
    handoff: { state: "on", via: "app/lib/estimate-handoff-server.ts", viaMark: "\"estimate_records\"", note: "見積書の引き継ぎ（割引の前例）" },
    exam: exam("\"estimate_records\"", "台帳の写し（LEDGER_ORDER）", "scripts/brain-exam.ts"),
  }),
  reaction_predict: cellsOf({}),
  quote_interest: cellsOf({}),
  property_check: cellsOf({ exam: exam("\"line_tasks\"", "空室確認のタスクの写し（EXAM_LEDGER_CHECK_TASKS の時）", "scripts/brain-exam.ts") }),
  viewing_calendar: cellsOf({
    aix_button: { state: "on", via: "app/lib/conductor-meta.ts", viaMark: "\"viewing\"", note: "事実の帳面の内覧（ROLE_FACT_KINDS.aix_desk・CUSTOMER_FACT_LEDGER_FEED 既定 all）" },
    handoff: { state: "on", via: "app/lib/staff-todo-list-server.ts", viaMark: "\"calendar_events\"", note: "やることリストのカレンダー" },
    exam: exam("\"viewings\"", "台帳の写し（LEDGER_ORDER）", "scripts/brain-exam.ts"),
  }),
  image_read: cellsOf({ exam: exam("\"sent_image_properties\"", "送った画像の写し", "scripts/brain-exam.ts") }),
  doc_read: cellsOf({}),
  promise_ledger: cellsOf({
    aix_button: { state: "on", via: "app/lib/conductor-meta.ts", viaMark: "\"promise\"", note: "事実の帳面の約束（ROLE_FACT_KINDS.aix_desk・CUSTOMER_FACT_LEDGER_FEED 既定 all）" },
    aix_picker: { state: "on", via: "app/lib/picker-suggest.ts", viaMark: "check_tag", note: "開いている確認の約束の札（check_tag.o）だけ" },
    handoff: { state: "on", via: "app/lib/staff-todo-list.ts", viaMark: "promise-calendar", note: "やることリストの約束の期日" },
    exam: exam("\"sent_facts\"", "台帳の写し（LEDGER_ORDER）", "scripts/brain-exam.ts"),
  }),
  customer_memo: cellsOf({}),
  deal_data: cellsOf({ exam: exam("CONDUCTOR_DEAL_FLOW_LINE", "印 deal_flow_intake・deal_flow_pre_apply") }),
  lessons: cellsOf({}),
  kb_rules: cellsOf({
    second_takeuchi: { state: "on", via: "app/lib/second-takeuchi-records.ts", viaMark: "\"system_design_thinking\"", note: "竹内さんの言葉（設計知見の引用）を記録へ" },
    strategy: { state: "on", via: "app/lib/strategy-table.ts", viaMark: "kb: [\"", note: "葉ごとの決まり（kb）" },
  }),
};

/** 12/25 に足した正本: 設計知見の決まり（作戦の表の葉が受け取る決め・統括役 12/25「strategy（作戦の表の葉が KB・地図・駅の決めを受け取っているか）」） */
export const KB_RULES_SOURCE: GapSource = {
  id: "kb_rules", name: "設計知見の決まり（竹内さんの決め P0〜P1・system_design_thinking）", owner: "作業員W2", value: null,
  valueBase: "値打ちはまだ（決まりの守り率は #1695 ②・葉の決まりの数は #1681 ④）",
  cells: {
    brain: { state: "on", via: "app/lib/brain-priority-server.ts", viaMark: "\"system_design_thinking\"", switch: "BRAIN_PRIORITY_RETRIEVAL", note: "場面の決定を上位 k で引く（STEP・RETRIEVAL とも既定 on）" },
    writer: { state: "unknown", note: "scene-skills-server・owner-thinking-book-server が読む（どの段で効くかは ② で）" },
  },
};

/** 新しい読み手の升を正本に重ねる（今までの7つの升は触らない） */
export function withReaderCells(s: GapSource): GapSource {
  const add = READER_CELLS[s.id];
  return add ? { ...s, cells: { ...s.cells, ...add } as Partial<Record<Sink, GapCell>> } : s;
}
