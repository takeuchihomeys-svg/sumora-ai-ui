// scripts/lib/exam-time-shift-map.ts — 正解の時点のずれの「作る所の地図」（台帳 #2254 ②・純関数・データだけ）
//
// 2027-01-02 作業員W2（統括役 01/02 00時台「問題を作る所（組を作る台本ごと）のどこで弾けば全部の組にかかるかの地図を作る」）:
//   読んで分かった事: 試験の問題の組は全部 brain-exam-add.buildProblem を通って作られる（下の TIME_SHIFT_BUILDERS の8つ）。
//   ただし「切れ」と「正解の時点」の決め方が台本ごとに違う。buildProblem は正解の時点を知らない（staffText は切れの後の最初のこちらの通から作るだけ）ので、
//   正解を別の所から持つ台本（解き直し・取っておいた組）は buildProblem に goldAt を渡す＝1か所（buildProblem）で全部の組の「これから作る問題」にかかる。
//   もう作ってある問題（problems.json・thought-exam の写し）は作り直さないので、試験の問題選び（brain-exam.ts の filterGateExcluded・gate-excluded.json）で外すのが2か所目。
//   毎晩作り直す組（全部の記録の解き直し）は作る所だけで足りる。
// 地図が本当にコードと合うかは __tests__/exam-time-shift-map.test.ts が見る（台本に buildProblem の呼びと goldAt の渡しが実在するか）。

export type TimeShiftBuilder = {
  /** 台本（リポジトリの根からの道） */ script: string;
  /** 作る組（exam-time-shift.ts の組の名前と同じ字） */ sets: ReadonlyArray<string>;
  /** 切れ（問題の at）の決め方 */ cut: string;
  /** 正解（accept）の時点の決め方 */ gold: string;
  /** buildProblem に goldAt を渡すか（false＝buildProblem が切れの後の最初のこちらの通を正解の時点とみなす） */ goldAtPassed: boolean;
  /** その台本が自分で持っている外し（無ければ null） */ ownFilter: string | null;
  /** buildProblem を呼ぶか（false＝作らずに写すだけ） */ callsBuild: boolean;
  /** 起きうるずれの種類 */ risk: ReadonlyArray<"cust_after" | "after_other" | "followup">;
};

export const TIME_SHIFT_BUILDERS: ReadonlyArray<TimeShiftBuilder> = [
  { script: "scripts/brain-exam-add.ts", sets: ["problems"], cut: "spec の at（書いた人が決めたお客様の通の時刻）", gold: "spec の accept（書いた人が実送信から決めた道）・staffText は切れの後の最初のこちらの通から次のお客様の通まで",
    goldAtPassed: false, ownFilter: null, callsBuild: true, risk: ["cust_after"] },
  { script: "scripts/exam-pick-turns.ts", sets: ["problems"], cut: "選んだ番のお客様の通", gold: "brain-exam-add --add-batch と同じ（下見）", goldAtPassed: false, ownFilter: null, callsBuild: true, risk: ["cust_after"] },
  { script: "scripts/realmiss-table-build.ts", sets: ["problems", "rt"], cut: "見張りの行の customer_last_at（無ければ customer_turn_at）", gold: "見張りの行のスタッフの道（staff_texts・classifyTurn）",
    goldAtPassed: false, ownFilter: null, callsBuild: true, risk: ["cust_after"] },
  { script: "scripts/realmiss-add-watch.ts", sets: ["problems", "rt"], cut: "realmiss-table-build と同じ", gold: "realmiss-table-build と同じ", goldAtPassed: false, ownFilter: null, callsBuild: true, risk: ["cust_after"] },
  { script: "scripts/replay-yesterday-build.ts", sets: ["replay"], cut: "見張りの行の customer_turn_at（お客様の束の最初の通＝後の通が切れの後に残る）", gold: "見張りの行のスタッフの道",
    goldAtPassed: false, ownFilter: null, callsBuild: true, risk: ["cust_after"] },
  { script: "scripts/full-record-solve-build.ts", sets: ["frs"], cut: "竹内さんの番の送信より前のお客様の最後の通（custAtRead）", gold: "番の表（turns.jsonl）の竹内さんの番の送信（items の at）＝追客・他の人の後の番も入る",
    goldAtPassed: true, ownFilter: "#2247 の枝（w2-2247-both-0101）で --plan --both が no_burst の番を外す（main には未合流）", callsBuild: true, risk: ["after_other", "followup"] },
  { script: "scripts/st2-holdout-build.ts", sets: ["st2-holdout"], cut: "竹内さんの送信より前のお客様の最後の通", gold: "竹内さんの送信（sendId）",
    goldAtPassed: true, ownFilter: "お客様の通と送信の間にこちらの通があれば作らない（HOLDOUT_SKIP.staffBetween）", callsBuild: true, risk: [] },
  { script: "scripts/thought-exam.ts", sets: ["thought"], cut: "problems.json の写し（作らない）", gold: "problems.json の写し", goldAtPassed: false, ownFilter: null, callsBuild: false, risk: ["cust_after"] },
];

/** 1か所目: これから作る問題（全部の組）。EXAM_TIME_SHIFT_DROP=on の時だけ作らない（既定 off） */
export const TIME_SHIFT_CHOKE = { file: "scripts/brain-exam-add.ts", fn: "buildProblem", guard: "timeShiftBuildWhy", env: "EXAM_TIME_SHIFT_DROP" } as const;
/** 2か所目（まだ作っていない・on にする時に足す）: もう作った問題を試験の問題選びで外す（申込の門の外しと同じ置き場） */
export const TIME_SHIFT_EXISTING = { file: "scripts/brain-exam.ts", fn: "filterGateExcluded", store: "scripts/brain-exam/gate-excluded.json", writer: "brain-exam-add.ts --gate-check" } as const;
/**
 * 1か所目を通らない道（2か所目でしか止まらない）: 本物の外れの表は、同じ会話で10分以内の今ある問題を使い回す（spec を書き換えない＝buildProblem を呼ばない）。
 *   今ある問題の切れが束の最初の通（customer_turn_at）に近いと、表の切れ（customer_last_at）より前で切れたまま表に入る。01/02 の数えで本物の外れの表のずれ 3問は3問とも使い回し（reused）だった
 *   2027-01-02 作業員W1（#2256 の子・統括役の決め #2254）: 使い回す前に切れの一致（timeShiftOf）と資料の読みを見る関所を足した（guard・scripts/realmiss-table-build.ts が refuse で渡す）。
 *     合わない他の作りの問題は使い回さずに新しく作る（buildProblem＝1か所目を通る）。自分の問題は数えるだけ。戻す REALMISS_REUSE_CHECK=off
 */
export const TIME_SHIFT_BYPASS = [
  { file: "scripts/lib/realmiss-table.ts", fn: "assignExisting", why: "10分以内の今ある問題を使い回す（2027-01-02 から切れの一致と資料の読みを見てから・合わない他の作りの問題は新しく作る）", windowMs: 10 * 60_000,
    guard: { file: "scripts/lib/realmiss-reuse-check.ts", fn: "reuseCutCheckOf", caller: "scripts/realmiss-table-build.ts", env: "REALMISS_REUSE_CHECK" } },
] as const;

/** 地図の1行（画面・報告に出す形） */
export function timeShiftMapLines(bs: ReadonlyArray<TimeShiftBuilder> = TIME_SHIFT_BUILDERS): string[] {
  return bs.map((b) => `${b.script}｜組 ${b.sets.join("・")}｜切れ ${b.cut}｜正解 ${b.gold}｜goldAt ${b.goldAtPassed ? "渡す" : "渡さない"}｜自前の外し ${b.ownFilter ?? "なし"}｜起きうる ${b.risk.length ? b.risk.join("・") : "なし"}`);
}
