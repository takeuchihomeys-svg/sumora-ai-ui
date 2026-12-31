// app/lib/switch-mark-places.ts — スイッチごとの「印の置き場」の表（段が pct/all なのに印が2日続けて0なら赤・台帳 #1677 ③）
//
// 2026-12-25 作業員W1（統括役 12/25 19時台の答え 7「印の置き場の表を1つ（スイッチの名簿 switch-stage の隣）。名前 → 表と列（か llm_usage_logs の
//   名札）→ 数え方。PROVIDER_SHADOW から。段が pct/all で印が2日続けて0なら赤。表に無いスイッチは赤にせず『印の置き場が無い』と数える」）。
//   きっかけ（#1677 ①②）: PROVIDER_SHADOW は 12/10 から段 all（rollout_overrides）で1日約70回動いたのに、費用の印（provider_shadow_logs.usd・
//   llm_usage_logs の action「…:shadow」の行）は 12/25 09:01（a33128efd）まで 0＝1日の上限（daily_cap）が一度も効かず、区切りの OpenAI の数えに
//   影が入っていなかった。ブレインの材料の印（brain-reach・audit-switch-marks の coveredSwitches）は材料に入るスイッチだけを見る＝材料でない
//   スイッチの印は誰も見ていなかった（なぜ今まで見つからなかったか）。
//   ここは表と判定だけ（DB・node: を読まない・画面の束にも入れてよい形）。数えるのは scripts/audit-switch-mark-places.ts（夜・読むだけ）。
// テスト: app/lib/__tests__/switch-mark-places.test.ts
//
// 2026-12-31 統括役（#1677 ③ の続き・KB 9e0ef8e5）: 前提の置き場（SWITCH_MARK_PREMISES）。12/27 10:15 に BRAIN_PROVIDER_OPENAI が all になってから、
//   影の道（brain_full・brain_fresh・reply_generate・reply_generate_claude）は OpenAI に行き、影は Claude に行く呼び出しにだけ付く作り（llm-alt-provider の shadowToOpenAI）
//   ＝12/28〜12/30 は前提の呼び出しが3日とも0で、影の印0は作りどおり（本番の止まりではない）なのに、流れの点検 switch_mark_place が赤を出し続けた。
//   前提の2日の合計が下限より少ない時は「休み」（印が0でも赤にしない・行と detail に名を出す）。前提が下限以上なのに印が0なら今まで通り赤。
//   前提の日が足りない時と、前提の表の無いスイッチは今まで通り（赤の側）。段は all のまま（本番を Claude に戻した時に影が戻る＝off にしない）。

/** 印の置き場の絞り（数える台本が supabase-js の eq／like／gt／in に当てる） */
export type MarkWhere = { col: string; op: "eq" | "like" | "gt" | "in"; v: string | number | ReadonlyArray<string> };
export type MarkPlace = {
  /** 置き場の名（行に出す） */
  id: string;
  /** 表 */
  table: string;
  /** JST の日に分ける時刻の列 */
  dayColumn: string;
  /** 行の絞り（無ければ表の行を全部数える） */
  where: ReadonlyArray<MarkWhere>;
  /** 数え方（今は行の数だけ） */
  count: "rows";
  /** 何の印か */
  what: string;
};

/** 印の置き場の表（スイッチの名 → 置き場）。足す時は、そのスイッチが動いた時に必ず増える行だけを書く（動かない日に0になる物は書かない） */
export const SWITCH_MARK_PLACES: Readonly<Record<string, ReadonlyArray<MarkPlace>>> = {
  PROVIDER_SHADOW: [
    { id: "影の回", table: "provider_shadow_logs", dayColumn: "created_at", where: [], count: "rows", what: "影（OpenAI の裏の比べ）の1回ごとに1行（provider-shadow の記録）" },
    { id: "影の費用", table: "provider_shadow_logs", dayColumn: "created_at", where: [{ col: "usd", op: "gt", v: 0 }], count: "rows", what: "usd の付いた影の行（1日の上限 daily_cap が足す・a33128efd の後）" },
    { id: "影の名札", table: "llm_usage_logs", dayColumn: "created_at", where: [{ col: "action", op: "like", v: "%:shadow" }], count: "rows", what: "llm_usage_logs の action が「…:shadow」の行（区切りの OpenAI の数えが読む・shadowActionOf）" },
  ],
};

/** 前提の置き場（そのスイッチが動く前提になる呼び出し・行）。前提の新しい MARK_ZERO_DAYS 日の合計が min より少なければ、印が0でも休み（赤にしない） */
export type MarkPremise = { place: MarkPlace; min: number; why: string };

/** 前提の置き場の表（スイッチの名 → 前提）。足す時は、前提の行が無い日にそのスイッチが動かないことを作りで確かめてから書く */
export const SWITCH_MARK_PREMISES: Readonly<Record<string, MarkPremise>> = {
  PROVIDER_SHADOW: {
    place: {
      id: "前提: Claude の影の道", table: "llm_usage_logs", dayColumn: "created_at",
      where: [{ col: "env", op: "eq", v: "production" }, { col: "model", op: "like", v: "claude%" }, { col: "action", op: "in", v: ["brain_full", "brain_fresh", "reply_generate", "reply_generate_claude"] }],
      count: "rows", what: "本番で Claude に行った影の道（app/lib/provider-shadow.ts の SHADOW_ROUTES）の呼び出し。影はこの呼び出しにだけ付く（試験の呼び出しは env が production でない）",
    },
    min: 10,
    why: "影は会話5つに1つ（PROVIDER_SHADOW_EVERY 既定5）＝2日で10回より少ないと影が偶然0でもおかしくない（0.8^10≈11%）",
  },
};

/** 何日続けて0なら赤か（統括役の答え 7） */
export const MARK_ZERO_DAYS = 2;
/** 段が on（pct/all）か。stageText の形（off・yuma・pct:N・all）。pct:0 は off と同じ */
export function stageCountsOn(stage: string): boolean {
  const s = stage.trim().toLowerCase();
  if (s === "all") return true;
  const m = /^pct:(\d+)$/.exec(s);
  return !!m && Number(m[1]) > 0;
}

export type MarkDay = { day: string; n: number };
/** rest＝段が on で印が0の置き場があるが、前提が下限より少ないので赤にしなかった（休み）・premiseN＝前提の新しい MARK_ZERO_DAYS 日の合計（前提の表が無い・日が足りなければ null） */
export type MarkVerdict = { name: string; stage: string; on: boolean; red: boolean; zero: string[]; short: string[]; line: string; rest: boolean; premiseN: number | null };
/**
 * 1つのスイッチの判定。days は置き場ごとの JST の日の数（終わった日だけ・古い→新しい）。
 *   赤 = 段が on で、どれかの置き場の新しい MARK_ZERO_DAYS 日が全部0。日の数が MARK_ZERO_DAYS に足りない置き場は short（赤にしない・行に出す）
 *   premise（前提の置き場の日の数と下限）がある時: 前提の新しい MARK_ZERO_DAYS 日の合計が下限より少なければ休み（赤にしない）。前提の日が足りなければ今まで通り
 */
export function markPlaceVerdict(name: string, stage: string, places: ReadonlyArray<{ id: string; days: ReadonlyArray<MarkDay> }>, premise?: { id: string; days: ReadonlyArray<MarkDay>; min: number } | null): MarkVerdict {
  const on = stageCountsOn(stage);
  const short = places.filter((p) => p.days.length < MARK_ZERO_DAYS).map((p) => p.id);
  const zero = places.filter((p) => p.days.length >= MARK_ZERO_DAYS && p.days.slice(-MARK_ZERO_DAYS).every((d) => d.n === 0)).map((p) => p.id);
  const premiseN = premise && premise.days.length >= MARK_ZERO_DAYS ? premise.days.slice(-MARK_ZERO_DAYS).reduce((a, d) => a + d.n, 0) : null;
  const rest = on && zero.length > 0 && premise != null && premiseN != null && premiseN < premise.min;
  const red = on && zero.length > 0 && !rest;
  const per = places.map((p) => `${p.id} ${p.days.slice(-MARK_ZERO_DAYS).map((d) => d.n).join("・") || "—"}`).join("／");
  const pre = premise ? `／${premise.id} ${premise.days.slice(-MARK_ZERO_DAYS).map((d) => d.n).join("・") || "—"}` : "";
  const restNote = rest ? `＝休み（前提 ${premiseN}回 < ${premise!.min}・印が0でも赤にしない）` : "";
  const preShort = premise && premiseN == null ? `（前提の日が足りない: ${premise.id}）` : "";
  const line = `${red ? "🔴" : rest ? "⏸" : on ? "🟢" : "⚪"} ${name}（段 ${stage}）: ${per}${pre}${red ? `＝${zero.join("・")} が${MARK_ZERO_DAYS}日続けて0` : ""}${restNote}${short.length ? `（日が足りない: ${short.join("・")}）` : ""}${preShort}`;
  return { name, stage, on, red, zero, short, line, rest, premiseN };
}

export type NoPlaceSplit = { material: string[]; exempt: string[]; none: string[] };
/**
 * 段が on なのに表に無いスイッチ（赤にしない・「印の置き場が無い」と数える）を3つに分ける:
 *   material＝ブレインの材料の印がある（brain-reach・audit-switch-marks が見る）／exempt＝材料でないと理由を書いた物（MARK_EXEMPT・印の置き場を名指す候補）／none＝どちらも無い
 */
export function splitNoPlace(onNames: ReadonlyArray<string>, o: { material: ReadonlySet<string>; exempt: ReadonlySet<string> }): NoPlaceSplit {
  const out: NoPlaceSplit = { material: [], exempt: [], none: [] };
  for (const n of [...new Set(onNames)].filter((x) => !(x in SWITCH_MARK_PLACES)).sort()) (o.exempt.has(n) ? out.exempt : o.material.has(n) ? out.material : out.none).push(n);
  return out;
}
/** 朝の1行（流れの点検・朝の1枚に出すのは統括役＝ここは行を作るだけ） */
export function markPlacesLine(vs: ReadonlyArray<MarkVerdict>, np: NoPlaceSplit, cap = 8): { key: "switch_mark_place"; red: number; line: string } {
  const red = vs.filter((v) => v.red);
  const rest = vs.filter((v) => v.rest);
  const n = np.material.length + np.exempt.length + np.none.length;
  const head = (xs: string[]) => (xs.length ? `（${xs.slice(0, cap).join("・")}${xs.length > cap ? ` ほか ${xs.length - cap}` : ""}）` : "");
  const restText = rest.length ? `・休み ${rest.length}: ${rest.map((v) => `${v.name}（前提 ${v.premiseN}回）`).join(" ")}` : "";
  const line = `印の置き場（#1677 ③・段が pct/all で印が${MARK_ZERO_DAYS}日続けて0なら赤）: 表のスイッチ ${vs.length}（赤 ${red.length}${red.length ? `: ${red.map((v) => `${v.name} の ${v.zero.join("・")}`).join(" ")}` : ""}${restText}）`
    + `・段が on なのに表に無い ${n}（材料の印あり ${np.material.length}・材料でない ${np.exempt.length}${head(np.exempt)}・どちらも無い ${np.none.length}${head(np.none)}）`;
  return { key: "switch_mark_place", red: red.length, line };
}
