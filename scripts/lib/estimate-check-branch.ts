// scripts/lib/estimate-check-branch.ts — 見積の依頼の番を、竹内さんの決めの分かれ道（a092eb66・3504ca83・72696e93）に当てて分ける（純関数・DB/LLM なし・本文を返さない）
//
// 2026-12-25 作業員W1（台帳 #1729 A・統括役 12/25「25番を物件の出どころと送った日で分ける読み・記録だけ」
//   「interested 駅に混ざっている印（確認が済んだ／送った物件に触れただけ）を、決めの分かれ道 72696e93・a092eb66・3504ca83 で分ける」）:
//   読む台本は scripts/audit-estimate-check-branch.ts（夜だけ・記録だけ）。判断は変えない（本番の決まりは app/lib/estimate-check-first.ts・既定 off）。
//
// ■ 分かれ道（上から先に当たった物・①形＝分かれ道。どれも「見積の依頼の番」の場合分けで、順に行う手ではない）
//   ① 確認＋見積の約束の後（a092eb66 ①）                         → 物件確認した が先
//   ② 見積る部屋が分からない（主のお部屋も一番新しく送った1部屋も無い） → 分からない（数えるだけ・決めに当てない）
//   ③ こちらの新しさ（送った・確かめた）が1つも無い（持ち込み・自分で見つけた部屋） → 物件確認した が先（estimate-check-first の focused と同じ・
//      7b18f795 持ち込みの見積は確認の約束の返信が先→確かめた後に AIX・a95995dd オススメの後に自分で見つけた部屋は物件確認した が先）
//      こちらが送った印（sentByUs）なのに日付のある出来事が無い時は ours_undated（同じく確認が先・数えて分ける）
//   ※ aa2c50ef（12/02「こちらが送った物件の資料をお客様がそのまま送り返してきた番は…送った物件なので募集状況の確認はしない」）と
//     72696e93（12/24「部屋を送ってから7日以上たった物件の見積の依頼は、先に最新の募集状況の確認」）は、送ってから7日以上の資料の送り返しで向きが違う。
//     ここでは決めない（規則6・竹内さんの言葉のまま統括役へ）。台本は「お客様が7日以内に出し直した部屋」の表で数を出す
//   ④ こちらの新しさから7日以上（3504ca83・72696e93＝見積だけの約束の後でも）     → 物件確認した が先
//   ⑤ 7日より新しい（a092eb66 ②・見積だけの約束／約束なし）                  → 見積書が先
//
// ■ 新しさの数え方が本番に3つある（どれが竹内さんの手に合うかを数える・同じ型の食い違い）
//   ecf       = app/lib/estimate-check-first.ts の OUR_FRESH_KINDS（送った・確かめて空き・退去予定。お客様の共有は数えない）
//   two_stage = brain-core の focusedEstimateAgeDays → two-stage の estimate_stale（上＋お客様の共有 customer_shared）
//   note      = app/lib/stale-material.ts の FRESH_KINDS（上＋内覧が決まった。customer-state の出来事の名では viewing_scheduled）
//   どれも customer-state の部屋の出来事（RoomEvent.kind）の名で持つ。本番の側が変わったら試験（estimate-check-branch.test.ts）が止める

export type BranchRoom = { sentByUs: boolean; events: ReadonlyArray<{ kind: string; at: string }> };
export type FreshVariant = "ecf" | "two_stage" | "note";
export const FRESH_VARIANTS: readonly FreshVariant[] = ["ecf", "two_stage", "note"];
export const FRESH_VARIANT_KINDS: Readonly<Record<FreshVariant, readonly string[]>> = {
  ecf: ["sent", "check_available", "check_vacating"],
  two_stage: ["sent", "customer_shared", "check_available", "check_vacating"],
  note: ["sent", "check_available", "check_vacating", "viewing_scheduled"],
};
/** 7日（estimate-check-first の ESTIMATE_FRESH_DAYS・3504ca83・72696e93 と同じ線） */
export const BRANCH_FRESH_DAYS = 7;

export type EstimateBranch = "check_promise" | "no_room" | "brought" | "ours_undated" | "stale" | "fresh";
export const ESTIMATE_BRANCHES: readonly EstimateBranch[] = ["check_promise", "no_room", "brought", "ours_undated", "stale", "fresh"];
/** 決めが言う先の手（true＝物件確認した が先・false＝見積書が先・null＝決めに当てない） */
export const BRANCH_CHECK_FIRST: Readonly<Record<EstimateBranch, boolean | null>> = {
  check_promise: true, no_room: null, brought: true, ours_undated: true, stale: true, fresh: false,
};
export const BRANCH_NOTE: Readonly<Record<EstimateBranch, string>> = {
  check_promise: "① 確認＋見積の約束の後（a092eb66 ①）→確認が先",
  no_room: "② 見積る部屋が分からない",
  brought: "③ 持ち込み（こちらの新しさ無し・7b18f795・a95995dd）→確認が先",
  ours_undated: "③' 送った印だけ（日付の出来事無し）→確認が先",
  stale: "④ こちらの新しさから7日以上（3504ca83・72696e93）→確認が先",
  fresh: "⑤ 7日より新しい（a092eb66 ②）→見積書が先",
};

const DAY = 86_400_000;
const ageOf = (room: BranchRoom | null, nowMs: number, kinds: ReadonlySet<string>): number | null => {
  if (!room) return null;
  const ts = room.events.filter((e) => kinds.has(e.kind)).map((e) => Date.parse(e.at)).filter((x) => Number.isFinite(x) && x <= nowMs);
  return ts.length ? (nowMs - Math.max(...ts)) / DAY : null;
};

/** こちらの新しさ（数え方 variant）からの日数。部屋が無い・出来事が無い時は null。その時より後の出来事は数えない */
export function freshAgeDays(room: BranchRoom | null, nowMs: number, variant: FreshVariant = "ecf"): number | null {
  return ageOf(room, nowMs, new Set(FRESH_VARIANT_KINDS[variant]));
}

/** 見積の依頼の番 → 分かれ道。sentAgeDays は「送った日」（送った sent の一番新しい物）からの日数だけ（確かめた日は入れない） */
export function estimateBranchOf(o: { room: BranchRoom | null; nowMs: number; checkAndEstimatePromise: boolean; days?: number; variant?: FreshVariant }): { branch: EstimateBranch; ageDays: number | null; sentAgeDays: number | null; checkFirst: boolean | null } {
  const days = o.days ?? BRANCH_FRESH_DAYS;
  const ageDays = freshAgeDays(o.room, o.nowMs, o.variant ?? "ecf");
  const sentAgeDays = ageOf(o.room, o.nowMs, new Set(["sent"]));
  const branch: EstimateBranch = o.checkAndEstimatePromise ? "check_promise"
    : !o.room ? "no_room"
    : ageDays === null ? (o.room.sentByUs ? "ours_undated" : "brought")
    : ageDays < days ? "fresh" : "stale";
  return { branch, ageDays, sentAgeDays, checkFirst: BRANCH_CHECK_FIRST[branch] };
}

type MsgLite = { sender: string; text?: string | null };
const isMedia = (t: string) => /^\[(?:画像|動画|スタンプ|ファイル)\]/.test(t.trim());
/** 最後のこちらの文（媒体を除く・空を除く）。estimate-check-first の promiseEstimateCheckFirst と同じ選び方（本文は呼ぶ側の中だけで使い、出さない） */
export function lastStaffTextOf(messagesOldestFirst: ReadonlyArray<MsgLite>): string | null {
  const m = [...messagesOldestFirst].reverse().find((x) => x.sender === "staff" && !isMedia(String(x.text ?? "")) && String(x.text ?? "").trim());
  return m ? String(m.text) : null;
}

/** 日数の箱（送った日・新しさの日数の表） */
export function ageBucketOf(d: number | null): string {
  if (d === null) return "無し";
  return d < 1 ? "1日まで" : d < 3 ? "1〜3日" : d < 7 ? "3〜7日" : d < 14 ? "7〜14日" : d < 30 ? "14〜30日" : "30日〜";
}
export const AGE_BUCKETS: readonly string[] = ["1日まで", "1〜3日", "3〜7日", "7〜14日", "14〜30日", "30日〜", "無し"];

/** 1番の見本（skip＝ブレイン 見積書→実際は 物件確認した が先・same＝ブレイン 見積書＝実際も 見積書） */
export type BranchSample = { set: "skip" | "same"; writer: string; room: BranchRoom | null; nowMs: number; checkAndEstimatePromise: boolean };
export type SweepRow = { variant: FreshVariant; days: number; skipN: number; skipCaught: number; sameN: number; sameFlipped: number; noRoom: number };

/**
 * 線の日数×新しさの数え方ごとに、決めが「確認が先」と言う番を数える（誤って変える数が0になる線を探す・CLAUDE.md「誤削除0になる線」）。
 *   skipCaught＝skip の番のうち確認が先（決めで説明できる）・sameFlipped＝same の番のうち確認が先（その線で決めを当てると竹内さん／スタッフの見積書を変えてしまう）。
 *   部屋が分からない番（no_room）はどちらにも数えず noRoom に出す
 */
export function branchSweep(samples: ReadonlyArray<BranchSample>, days: readonly number[], variants: readonly FreshVariant[] = FRESH_VARIANTS): SweepRow[] {
  const out: SweepRow[] = [];
  for (const variant of variants) for (const d of days) {
    const r: SweepRow = { variant, days: d, skipN: 0, skipCaught: 0, sameN: 0, sameFlipped: 0, noRoom: 0 };
    for (const s of samples) {
      const b = estimateBranchOf({ room: s.room, nowMs: s.nowMs, checkAndEstimatePromise: s.checkAndEstimatePromise, days: d, variant });
      if (s.set === "skip") { r.skipN++; if (b.checkFirst === true) r.skipCaught++; } else { r.sameN++; if (b.checkFirst === true) r.sameFlipped++; }
      if (b.branch === "no_room") r.noRoom++;
    }
    out.push(r);
  }
  return out;
}

// ── 竹内さんの全部の記録（W2 の exam-cache/full-record・7/11〜・竹内さん本人の番）で同じ分かれ道を当てる（統括役 12/24「質の物差しは全部の記録で」feedback_all_history_not_window）
//   見張り（line_watch_turns）の直近の外れはほとんど従業員の番＝竹内さんの決めの物差しには竹内さん本人の番を使う。
//   番の手（act）と72時間の後の手（turn-outcomes の near72.next）から「見積書と物件確認したのどちらを先に押したか」を読む（返信の約束はその前に挟まってよい・7b18f795・ce45f2ac）

/** 費用の番（W2 の全部の記録の印: 合図に「費用を気にする」か場面が cost） */
export function isCostTurn(r: { signal?: unknown; scene?: unknown }): boolean {
  return (Array.isArray(r.signal) && r.signal.includes("費用を気にする")) || r.scene === "cost";
}
export type NearAct = { act: string; h: number };
/** その番の手（h=0）と72時間の後の手のうち、最初の 見積書／物件確認した（どちらも無ければ null）。返信や別の AIX は飛ばす */
export function firstEstimateCheckOf(act: string, next: ReadonlyArray<NearAct> | null | undefined, withinH = 72): { aix: "estimate_sheet" | "property_check_result"; h: number } | null {
  const seq: NearAct[] = [{ act, h: 0 }, ...[...(next ?? [])].filter((x) => Number.isFinite(x.h) && x.h >= 0 && x.h <= withinH).sort((a, b) => a.h - b.h)];
  for (const x of seq) {
    if (x.act === "aix:estimate_sheet") return { aix: "estimate_sheet", h: x.h };
    if (x.act === "aix:property_check_result") return { aix: "property_check_result", h: x.h };
  }
  return null;
}
