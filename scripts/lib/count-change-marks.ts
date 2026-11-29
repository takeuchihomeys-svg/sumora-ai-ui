// scripts/lib/count-change-marks.ts — 数え方の変わり目の印（純関数・作業員L・2026-11-29）
//   記録・数えだけのスイッチを既定 on にした晩など、物差しの線に段差が出る日を1か所に残す。朝の1枚は 3日の内の印を1行に出す（前の日と比べる時の段差の注）
export type CountChangeMark = { day: string; what: string; switches: string[] };
export const COUNT_CHANGE_MARKS: ReadonlyArray<CountChangeMark> = [
  // 2026-11-29 統括役の決め（built_off の仕分け 1・竹内さんの決まり「記録だけは試験しない」）: 今夜の push で既定 on（印の日は push の後の朝）
  { day: "2026-11-30", what: "記録・数えだけのスイッチを既定 on（見張りの数え方・印・小分け）", switches: ["MATERIAL_ON_HAND", "LINK_WATCH_CHECK_FIRST", "LINK_WATCH_REACTION_STRICT", "LINK_HUB", "LINE_WATCH_GEN_NOTE", "EXAM_CLOUD", "EXAM_SEQ_SCORE", "AUTO_STAR_BULK_CHUNK"] },
  { day: "2026-11-30", what: "記録だけの2本を既定 on（見積の内訳の記録・材料の食い違いの見張り）", switches: ["ESTIMATE_RECORD_COST_ITEMS", "BRAIN_MATERIAL_CLASH"] },
  // 2026-11-29 竹内さん「全部推奨で」（確認の一覧 11/29）: スタッフの画面とグループに出る物も既定 on（最初の朝に出た行を数えて統括役へ）
  { day: "2026-11-30", what: "竹内さんの確認の答え（約束の取りこぼしをグループへ・古い約束を残す・カレンダーの閉じ方・AIX要対応の閉じ方・知識の片付けを印で）", switches: ["PROMISE_DROP_WATCH", "STAFF_TODO_OLD_PROMISES", "PROMISE_CALENDAR_CLOSE_WIDE", "AIX_ITEM_CLOSE_STRICT", "UPDATE_KNOWLEDGE_TIME_BUDGET", "UPDATE_KNOWLEDGE_UNUSED_MARK"] },
  { day: "2026-11-30", what: "「印が無い」の仕分けの記録だけの6本を既定 on（数え方・見張りの印・組の記録）", switches: ["AIX_FAMILY_ONE", "DEAL_CONDITION_HAND_ASK", "FC_BLUEPRINT_MARK", "ROUTE_SUBSTATE_ALSO_AT", "SEND_COMBO_TABLE", "WATCH_REOPEN_ON_NEW_CUSTOMER"] },
  // 2026-11-29 作業員L: スイッチの既定の読み取りが stageOnNow(…{ kind: "all" }) を数えるように＝CONDUCTOR_INTAKE を on と読む（連携の地図の on 待ち・つながり % が動く）
  { day: "2026-11-30", what: "連携の地図のスイッチの既定の読み取りを段階の all まで（CONDUCTOR_INTAKE を on と読む）", switches: ["CONDUCTOR_INTAKE"] },
];
/** 朝の1枚の1行（今日から days 日前までの印・無ければ null） */
export function countChangeMorningLine(today: string, marks: ReadonlyArray<CountChangeMark> = COUNT_CHANGE_MARKS, days = 3): string | null {
  const t = Date.parse(`${today}T00:00:00Z`);
  const hit = marks.filter((m) => { const d = Date.parse(`${m.day}T00:00:00Z`); return d <= t && t - d < days * 86_400_000; });
  if (!hit.length) return null;
  return `- 数え方の変わり目（前の日と比べる時は段差）: ${hit.map((m) => `${m.day.slice(5)} ${m.what}（${m.switches.join("・")}）`).join(" ／ ")}`;
}
