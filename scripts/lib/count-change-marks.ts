// scripts/lib/count-change-marks.ts — 数え方の変わり目の印（純関数・作業員L・2026-11-29）
//   記録・数えだけのスイッチを既定 on にした晩など、物差しの線に段差が出る日を1か所に残す。朝の1枚は 3日の内の印を1行に出す（前の日と比べる時の段差の注）
export type CountChangeMark = { day: string; what: string; switches: string[] };
export const COUNT_CHANGE_MARKS: ReadonlyArray<CountChangeMark> = [
  // 2026-11-29 統括役の決め（built_off の仕分け 1・竹内さんの決まり「記録だけは試験しない」）: 今夜の push で既定 on（印の日は push の後の朝）
  { day: "2026-11-30", what: "記録・数えだけのスイッチを既定 on（見張りの数え方・印・小分け）", switches: ["MATERIAL_ON_HAND", "LINK_WATCH_CHECK_FIRST", "LINK_WATCH_REACTION_STRICT", "LINK_HUB", "LINE_WATCH_GEN_NOTE", "EXAM_CLOUD", "EXAM_SEQ_SCORE", "AUTO_STAR_BULK_CHUNK"] },
  { day: "2026-11-30", what: "記録だけの2本を既定 on（見積の内訳の記録・材料の食い違いの見張り）", switches: ["ESTIMATE_RECORD_COST_ITEMS", "BRAIN_MATERIAL_CLASH"] },
  // 2026-11-29 竹内さん「全部推奨で」（確認の一覧 11/29）: スタッフの画面とグループに出る物も既定 on（最初の朝に出た行を数えて統括役へ）
  { day: "2026-11-30", what: "竹内さんの確認の答え（約束の取りこぼしをグループへ・古い約束を残す・カレンダーの閉じ方・AIX要対応の閉じ方・知識の片付けを印で）", switches: ["PROMISE_DROP_WATCH", "STAFF_TODO_OLD_PROMISES", "PROMISE_CALENDAR_CLOSE_WIDE", "AIX_ITEM_CLOSE_STRICT", "UPDATE_KNOWLEDGE_TIME_BUDGET", "UPDATE_KNOWLEDGE_UNUSED_MARK"] },
  { day: "2026-11-30", what: "「印が無い」の仕分けの記録だけの5本を既定 on（数え方・見張りの印・組の記録）", switches: ["AIX_FAMILY_ONE", "DEAL_CONDITION_HAND_ASK", "FC_BLUEPRINT_MARK", "SEND_COMBO_TABLE", "WATCH_REOPEN_ON_NEW_CUSTOMER"] },
  // 2026-11-29 作業員L: スイッチの既定の読み取りが stageOnNow(…{ kind: "all" }) を数えるように＝CONDUCTOR_INTAKE を on と読む（連携の地図の on 待ち・つながり % が動く）
  { day: "2026-11-30", what: "連携の地図のスイッチの既定の読み取りを段階の all まで（CONDUCTOR_INTAKE を on と読む）", switches: ["CONDUCTOR_INTAKE"] },
  // 2026-12-25 作業員W2（台帳 #992・統括役の決め 12/25「5→24 の分母の変わり目は朝の報告に出す」）: 見張りの読む元を last_brain_meta に（印の日は push の後の朝）。
  //   本番 12/25 9時の比べ: 3日の判断の記録 8→28 件・行の状態が変わったのは 4（ack_confirm・aix_desk が つながっている へ・aims_after・conductor.aims が 切れ→空が多い）。
  //   read.topic_state は確かめの印（topic_state_checked・brain-core の1行）が本番に出るまで 0 番＝切れている に見える（3日で埋まる）
  { day: "2026-12-26", what: "連携の地図の見張りが読む判断の記録を last_brain_meta に（3日の分母 5〜8→24〜28 件・分母 6 番未満の空は「数が少ない」・read.topic_state は確かめの印で数える）", switches: ["LINKAGE_META_FROM_LAST"] },
  // 2026-12-25 作業員W2（台帳 #1695 ③・重点の型の台帳）: 指摘の型の点検の数え方（印の日は push の後の朝）。スイッチではなく数の名前を並べる
  { day: "2026-12-26", what: "指摘の型の点検: 数える点検の無い型（連携が切れている ほか）の check_gaps を 0 でなく空に・物差しが無い の check_gaps_rows をスイッチの数に（1→約233）・重点の型の数 pointer_kind:* を毎朝", switches: ["check_gaps:link_broken", "check_gaps_rows:no_measure", "pointer_kind:*"] },
  // 2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台「分母が変わる事（連携の数 72/84 の母数が増える）は、変わり目の朝の1行に必ず書いてください」）:
  //   連携の地図に判断の前に網を読む道ごとの3行・見張りが段の表（rollout_overrides）を読む（read.promise_read は本番 all なのに on 待ちだった）。印の日は push の後の朝（合流が遅れたら日を直す）
  { day: "2026-12-31", what: "連携の地図に判断の前に網を読む道の3行（read.substate_chain・read.substate_fact・read.substate_near）と、見張りが段の表を読む直し（read.promise_read が on 待ち→測る行）＝core:linkage と core:on_wait の母数が変わる・近い番の行の分母は使う段で今の番に細かい状態があった番（持つの印 near_map_sub・#1890）", switches: ["CHAIN_INSIGHT_LINE", "SUBSTATE_FACT_LINE", "NEAR_MAP_KEY", "PROMISE_READ_UNIFIED"] },
  // 2026-12-31 統括役（台帳 #907・型 T5＝分母の食い違い）: 決めた事の欄が下書きに入った割合の数え方が3つ変わる（印の日は夕方の束の push の後の朝・合流が遅れたら日を直す。
  //   事実の出所の直し 29ce81bb5 は 12/31 09:00 の main で入ったが、その後の最初の朝の1枚も 1/1）
  { day: "2027-01-01", what: "決めた事の欄が下書きに入った割合の数え方（事実の出所は答えの中身で読む 29ce81bb5・focus_sub は正本の札で読み near は数えない 891a16831・分母は値のある番でなく下書きで数えた番 inDraftN #907 ②）＝率の段差・連携の点検の「届いたのに下書きに入らない」から near が消える", switches: ["growth:writer_link:in_draft", "writer_link:field:*:in_draft"] },
];
/** 朝の1枚の1行（今日から days 日前までの印・無ければ null） */
export function countChangeMorningLine(today: string, marks: ReadonlyArray<CountChangeMark> = COUNT_CHANGE_MARKS, days = 3): string | null {
  const t = Date.parse(`${today}T00:00:00Z`);
  const hit = marks.filter((m) => { const d = Date.parse(`${m.day}T00:00:00Z`); return d <= t && t - d < days * 86_400_000; });
  if (!hit.length) return null;
  return `- 数え方の変わり目（前の日と比べる時は段差）: ${hit.map((m) => `${m.day.slice(5)} ${m.what}（${m.switches.join("・")}）`).join(" ／ ")}`;
}
