// app/lib/auto-reply-map.ts — 自動返信の地図（返信の場面ごとに「今どの駅にいて、次に何をすれば自動にできるか」・純関数・DB/LLM なし・記録だけ）
//
// 2026-11-29 作業員A（竹内さん 11/29「つくってよい」・統括役の頼み）:
//   申込までの地図と同じ形（駅・細かい状態・分かれ道・次の一手・ゴール）。
//   ゴール＝AIX 以外の番（申込以降を除く）の場面が全部「全部で自動」の駅に着く
//   （P0 a ca55d42b「返信は AI が知り得る材料だけで書ける番・目標100%」）。
//   ⚠ 地図は記録だけ。送る・送らないは変えない（自動送信は off の決まりのまま）。自動の駅へ進めるのは竹内さんの決め。
//   駅の名前は作業員L の「道具の道筋の地図」（tool:）とそろえる: key は `auto:<駅>`、細かい状態は `<駅の key>.<状態>`、
//   毎朝の数は automap:station:<駅>:n と automap:move_days:<駅>（scope all）。場面は任せられる度（deleg:*:<場面>）と同じ値と「全体」。
//
// 元にする数（新しく数えない・今ある物をつなぐ）:
//   ① 任せられる度（#811・app/lib/delegation-index.ts の DelegCell＝quality_daily の deleg:*）:
//      そのまま送れた（as_is）・危ない間違い（danger＝値の間違い＋約束の言い過ぎ）・AIX の番を返信にした（aix_as_reply）
//   ② 影の自動返信（#812・app/lib/shadow-auto-reply.ts の SceneReadiness）: 関所を通る番で、見張りの「同じ」の下限
//      （場面のキーが deleg と違う時は、呼ぶ側が deleg の場面にそろえてから渡す）
//   ③ 自動の許し（AUTO_GATE_SCENE_ALLOW_LIST の場面・自動に切り替えた会話があるか）。今は off＝全部の場面が③の手前
//
// 外れの原因は P0 の3つ（材料が届かない／場面・決まりの読み違い／AIX と返信の取り違え）で持つ。
//   ③の取り違えは deleg の aix_as_reply から来る。①②は今は場面ごとの数の出所が無い＝null（「数なし」）。埋める口だけ置く。

export type AutoStationKey = "draft_only" | "shadow" | "match_enough" | "partial" | "all";
export type AutoStation = { key: `auto:${AutoStationKey}`; name: string; no: 1 | 2 | 3 | 4 | 5 };
export const AUTO_STATIONS: readonly AutoStation[] = [
  { key: "auto:draft_only", name: "下書きだけ", no: 1 },
  { key: "auto:shadow", name: "影で数えている", no: 2 },
  { key: "auto:match_enough", name: "一致が十分", no: 3 },
  { key: "auto:partial", name: "一部の会話で自動", no: 4 },
  { key: "auto:all", name: "全部で自動", no: 5 },
];
const stationByKey = (k: AutoStationKey) => AUTO_STATIONS.find((s) => s.key === `auto:${k}`)!;

/** 線（shadow-auto-reply.sceneReadiness と同じ: 判定 n≥20・同じの下限≥95%・AIX の番 0・危ない間違い 0） */
export const AUTO_MAP_MIN_N = 20;
export const AUTO_MAP_LOWER_MIN = 0.95;
/** 同じ意味の率がそのまま送れた率よりこれ以上高い時、言い回しの直しが多いと読む（pt） */
export const STYLE_GAP_PT = 20;

/** Wilson の下限（95%）。shadow-auto-reply.wilsonLower と同じ式（ここは import の無い純関数にする） */
export function wilsonLower(k: number, n: number, z = 1.96): number | null {
  if (!n) return null;
  const p = k / n, d = 1 + (z * z) / n;
  return Math.round(((p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d) * 1000) / 1000;
}

export type MissCauses = {
  /** 材料が AI に届いていない（null＝数の出所が無い） */ material: number | null;
  /** 場面や決まりの読み違い（null＝数の出所が無い） */ misread: number | null;
  /** AIX の番を返信にした（deleg の aix_as_reply） */ aixMixup: number | null;
  /** 2026-11-29: スタッフだけが持っていた事実（材料が届かないか、スタッフだけが知る事＝AIX の番か・本文で分ける）。null＝数の出所が無い */ staffOnly?: number | null;
  /** 2026-11-29: 言い回しだけ遠い（P0 の3つではない・文の書き方） */ style?: number | null;
  /** 2026-11-29（統括役の決め③）: 見張りで AIX の番だった番（スタッフが AIX を押した・スタッフだけが知る事）＝自動にしない番の数 */ notAuto?: number | null;
  /** 届いていない材料の種類ごと */ materialKinds?: Record<string, number> | null;
};

/**
 * 2026-11-29 作業員A（#880 ②・統括役の頼み）: 見張りの判定の中身（line_watch_turns.verdict_detail）から外れの原因を P0 の3つに当てる（純関数・決まった計算）。
 *   本文で確かめた当て方（30日の返信の番・理由ごとに2番ずつ読んだ）:
 *     text_but_aix・text_but_staff_fact … スタッフは AIX／スタッフだけの事実＝返信か AIX かの取り違え（aix）
 *     fact_conflict … 下書きの事実がスタッフと食い違う（ad97cd40 店舗の仲介をしない事実が無い・fd241181 部屋の違いを資料と違えて書いた）＝材料が届かない（material）
 *     facts.staffOnly がある番（acts_extra・acts_missing・fact_one_side）… スタッフだけが持つ事実（ceaae459 探した結果・2cb0feb7 交渉の結果・7ec16043 資料にある駐車場）
 *       ＝材料が届かない時と、スタッフだけが知る事（AIX の番）の時が混ざる＝決まった計算では分けず staff_only に置く（本文で分ける）
 *     acts_extra・acts_missing・acts_conflict・ask_diff・no_reply_needed_but_sent・fact_one_side（staffOnly なし）… 約束の足し過ぎ・抜け・問いの取り違え
 *       （58ae93f3 ピックアップの約束の抜け・82c4d3e8 家賃の超えを言い足した）＝場面や決まりの読み違い（misread）
 *     wording_far … 言い回しだけ（5760594f・2cb0feb7）＝P0 の3つではない（style）
 */
export type MissCause = "material" | "misread" | "aix" | "staff_only" | "style";
export function missCauseOf(detail: unknown): MissCause | null {
  const d = (detail && typeof detail === "object" ? detail : {}) as { reason?: unknown; facts?: { staffOnly?: unknown; conflict?: unknown } };
  const reason = String(d.reason ?? "");
  const staffOnly = Array.isArray(d.facts?.staffOnly) && d.facts!.staffOnly.length > 0;
  if (reason === "text_but_aix" || reason === "text_but_staff_fact") return "aix";
  if (reason === "fact_conflict") return "material";
  if (reason === "wording_far") return "style";
  if (["acts_extra", "acts_missing", "acts_conflict", "ask_diff", "no_reply_needed_but_sent", "fact_one_side"].includes(reason)) return staffOnly ? "staff_only" : "misread";
  return null;
}
/** 場面ごとの原因の数（呼ぶ側が場面をそろえてから渡す） */
export type CauseCount = { material: number; misread: number; aix: number; staff_only: number; style: number; /** 届いていない材料の種類ごと（手の印から） */ materialKinds?: Record<string, number> };
export function addCause(m: Map<string, CauseCount>, scene: string, c: MissCause | null, materialKind?: string | null): void {
  if (!c) return;
  const x = m.get(scene) ?? { material: 0, misread: 0, aix: 0, staff_only: 0, style: 0 };
  x[c]++;
  if (c === "material" && materialKind) { x.materialKinds = { ...(x.materialKinds ?? {}), [materialKind]: (x.materialKinds?.[materialKind] ?? 0) + 1 }; }
  m.set(scene, x);
}

/**
 * 2026-11-29 作業員A（#880・統括役の決め③）: 本文で読み分けた手の印（scripts/lib/automap-hand-labels.json）を staff_only の番に当てる（純関数）。
 *   鍵は <会話の先頭8字>|<customer_turn_at の ISO>。値は aix（スタッフだけが知る事＝AIX の番＝自動にしない番）／material:<届いていない材料>／misread。
 *   手の印は staff_only の箱の番だけに当てる（決まった計算で決まった原因は変えない）
 */
export function handLabelKey(conversationId: string, turnAt: string): string {
  const t = Date.parse(turnAt);
  return `${String(conversationId).slice(0, 8)}|${Number.isFinite(t) ? new Date(t).toISOString() : turnAt}`;
}
export function causeWithHandLabel(c: MissCause | null, label: string | null | undefined): { cause: MissCause | null; materialKind: string | null } {
  if (c !== "staff_only" || !label) return { cause: c, materialKind: null };
  if (label === "aix") return { cause: "aix", materialKind: null };
  if (label === "misread") return { cause: "misread", materialKind: null };
  if (label.startsWith("material")) return { cause: "material", materialKind: label.slice("material:".length) || null };
  return { cause: c, materialKind: null };
}
export type AutoSceneInput = {
  scene: string;
  /** 一致を数えた番（返信の番で下書きと送った文がある・任せられる度の as_is の分母） */ n: number;
  /** そのまま送れた番（as_is）。自動の駅に進めるのはこの列（統括役の決め 11/29） */ match: number;
  /** 数えた元（as_is＝任せられる度） */ matchSource: "as_is" | null;
  /** 2026-11-29 統括役の決め: 見張りの同じ意味（same・same_meaning）も並べて数える＝直す所の見つけ方（駅は決めない）。null＝数の出所が無い */
  sameMeaning?: { k: number; n: number } | null;
  /** 危ない間違い（値の間違い＋約束の言い過ぎ） */ danger: number;
  /** AIX の番の数（その場面でスタッフがすぐ AIX を押した番） */ aixTurns: number;
  /** 外れの原因 */ causes: MissCauses;
  /** 自動の許しの一覧に場面があるか（AUTO_GATE_SCENE_ALLOW_LIST） */ allowed?: boolean;
  /** 許しの下で自動に切り替えた会話があるか／全部か（今は無い） */ autoConversations?: "none" | "some" | "all";
  /** 申込以降の場面（地図の外） */ postApply?: boolean;
};
export type AutoBranch = "danger_back" | "danger_fix" | "aix_fix" | "wait_n" | null;
export type AutoCell = {
  scene: string; station: AutoStation; state: string; branch: AutoBranch; next: string;
  n: number; match: number; matchRate: number | null; lower: number | null; danger: number; aixMixup: number | null; matchSource: AutoSceneInput["matchSource"];
  /** 同じ意味の列（駅は決めない） */ smRate: number | null; smN: number | null;
  /** 同じ意味の率 − そのまま送れた率（pt）＝言い回しだけの直しの多さ */ styleGap: number | null;
  why: string;
  /** 外れの原因の数（材料・読み違い・スタッフだけ・言い回し・AIX の取り違え） */ causes: MissCauses;
};

/**
 * 場面の駅を決める（純関数）。上の駅から順に満たすかを見る。
 *   全部で自動 … 許しがあり、全部の会話で自動（今は無い）
 *   一部で自動 … 許しがあり、一部の会話で自動
 *   一致が十分 … 判定 n≥20・一致の下限≥95%・危ない間違い 0・AIX の取り違え 0
 *   影で数えている … 数えた番が1以上
 *   下書きだけ … 数えた番が無い
 * 分かれ道（駅を決めた後に当てる）:
 *   危ない間違いが出た（danger>0）＝一致が十分より上の駅に居られない＝1段戻る（danger_back）
 *   AIX の番を返信にした（aixMixup>0）＝判断の直しへ（aix_fix・一致が十分には上がらない）
 *   番が足りない（n<20）＝数を待つ（wait_n）
 */
export function autoCellOf(i: AutoSceneInput, o: { minN?: number; lowerMin?: number } = {}): AutoCell {
  const minN = o.minN ?? AUTO_MAP_MIN_N, lowerMin = o.lowerMin ?? AUTO_MAP_LOWER_MIN;
  const lower = wilsonLower(i.match, i.n);
  const matchRate = i.n ? Math.round((i.match / i.n) * 1000) / 10 : null;
  const aix = i.causes.aixMixup;
  const sm = i.sameMeaning && i.sameMeaning.n > 0 ? i.sameMeaning : null;
  const smRate = sm ? Math.round((sm.k / sm.n) * 1000) / 10 : null;
  const styleGap = smRate != null && matchRate != null ? Math.round((smRate - matchRate) * 10) / 10 : null;
  const base = { scene: i.scene, n: i.n, match: i.match, matchRate, lower, danger: i.danger, aixMixup: aix, matchSource: i.matchSource, smRate, smN: sm ? sm.n : null, styleGap, causes: i.causes };
  const enough = i.n >= minN && lower != null && lower >= lowerMin && i.danger === 0 && !aix;
  // 上から: 許しと自動の会話（今は無い）
  let st: AutoStationKey = i.n > 0 ? "shadow" : "draft_only";
  if (enough) st = "match_enough";
  if (i.allowed && i.autoConversations === "some") st = "partial";
  if (i.allowed && i.autoConversations === "all") st = "all";
  // 分かれ道: 危ない間違いは一致が十分以上に居させない（1段戻る）
  let branch: AutoBranch = null;
  //   （一致が十分は danger 0 が条件なので、ここで戻るのは自動の駅＝全部→一部・一部→一致が十分）
  const DOWN: Partial<Record<AutoStationKey, AutoStationKey>> = { all: "partial", partial: "match_enough", match_enough: "shadow" };
  if (i.danger > 0 && DOWN[st]) { st = DOWN[st]!; branch = "danger_back"; }
  const station = stationByKey(st);
  // 細かい状態と次の一手（何を直せば次の駅か）
  const reasons: string[] = [];
  if (i.n < minN) reasons.push(`判定 ${i.n}（${minN} から）`);
  if (lower != null && lower < lowerMin) reasons.push(`一致の下限 ${Math.round(lower * 1000) / 10}%（${lowerMin * 100}% から）`);
  if (i.danger > 0) reasons.push(`危ない間違い ${i.danger}`);
  if (aix) reasons.push(`AIX の番を返信に ${aix}`);
  let state: string, next: string;
  if (branch === "danger_back" && st !== "shadow") { state = "danger_back"; next = "危ない間違いが出たので1段戻した。間違いを0にしてから竹内さんの決めで戻す"; }
  else if (st === "draft_only") { state = "not_counted"; next = "影で数え始める（任せられる度・影の自動返信の数にこの場面を入れる）"; }
  else if (st === "shadow") {
    if (aix) { state = "aix_mixup"; branch = branch ?? "aix_fix"; next = "返信か AIX かの判断を直す（AIX の番を返信にしない・P0 の3つ目）"; }
    else if (i.danger > 0) { state = "danger"; branch = branch ?? "danger_fix"; next = "危ない間違い（値の間違い・約束の言い過ぎ）を0にする（材料の届きと出口の決まった計算）"; }
    else if (i.n < minN) { state = "counting"; branch = "wait_n"; next = `数を待つ（あと ${minN - i.n} 番）`; }
    // 同じ意味の列で直す所を分ける: 同じ意味が高いのにそのまま送れない＝言い回しの直しが多い（文の書き方）／両方低い＝中身の外れ（材料・読み違い）
    else if (styleGap != null && styleGap >= STYLE_GAP_PT) { state = "low_match_style"; next = `言い回しだけの直しが多い（同じ意味 ${smRate}%・そのまま ${matchRate}%）＝文の書き方（竹内さんの書き方）を直す`; }
    else {
      state = "low_match";
      // 中身の外れの一番多い原因から直す（材料が届かない／場面の読み違い／スタッフだけの事実＝本文で分ける）
      const cs: Array<[string, number | null | undefined]> = [["材料が届かない（会社の事実・物件の資料をつなぐ）", i.causes.material], ["場面や決まりの読み違い（約束の足し過ぎ・抜け）", i.causes.misread], ["スタッフだけの事実（材料か AIX の番かを本文で分ける）", i.causes.staffOnly]];
      const top = cs.filter((x) => (x[1] ?? 0) > 0).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))[0];
      next = top ? `中身の外れを直す: 一番多いのは ${top[0]} ${top[1]}番` : "中身の外れを型に分け、多い型から直す（材料が届かない／場面の読み違い）";
    }
  } else if (st === "match_enough") { state = "ready"; next = "竹内さんの決めを待つ（自動の許しの一覧に入れるか・一部の会話で試すか）"; }
  else if (st === "partial") { state = "partial"; next = "一部の会話で一致と危ない間違いを見張り、竹内さんの決めで全部へ"; }
  else { state = "auto"; next = "見張りを続ける（危ない間違いが出たら1段戻る）"; }
  return { ...base, station, state: `${station.key}.${state}`, branch, next, why: reasons.join("・") || "線を満たす" };
}

/** 地図全体（場面ごと＋駅ごとの数＋ゴールまで）。申込以降の場面は外す */
export type AutoMap = { cells: AutoCell[]; byStation: Record<string, number>; goal: { scenes: number; atAll: number; done: boolean } };
export function autoReplyMap(inputs: readonly AutoSceneInput[], o?: { minN?: number; lowerMin?: number }): AutoMap {
  const cells = inputs.filter((x) => !x.postApply && x.scene !== "全体").map((x) => autoCellOf(x, o)).sort((a, b) => b.station.no - a.station.no || b.n - a.n);
  const byStation: Record<string, number> = Object.fromEntries(AUTO_STATIONS.map((s) => [s.key, 0]));
  for (const c of cells) byStation[c.station.key]++;
  const atAll = byStation["auto:all"];
  return { cells, byStation, goal: { scenes: cells.length, atAll, done: cells.length > 0 && atAll === cells.length } };
}

/** 任せられる度（#811）の場面の数を地図の入力にそろえる（quality_daily の deleg:* の1日分から）。shadow の数は無ければ as_is で数える */
export type DelegDayRow = { metric: string; value: number | string | null; n: number | null; detail?: unknown };
export function inputsFromDeleg(rows: readonly DelegDayRow[], sameMeaning?: ReadonlyMap<string, { judged: number; same: number }>, causes?: ReadonlyMap<string, CauseCount>): AutoSceneInput[] {
  const by = new Map<string, Partial<Record<string, DelegDayRow>>>();
  for (const r of rows) {
    const m = /^deleg:([a-z_]+):(.+)$/.exec(r.metric); if (!m) continue;
    const [, kind, scene] = m;
    by.set(scene, { ...(by.get(scene) ?? {}), [kind]: r });
  }
  const out: AutoSceneInput[] = [];
  for (const [scene, k] of by) {
    const asIs = k.as_is; const det = (asIs?.detail ?? {}) as { asIs?: number };
    const sh = sameMeaning?.get(scene);
    out.push({
      scene, n: Number(asIs?.n ?? 0), match: Number(det.asIs ?? 0), matchSource: asIs ? "as_is" : null,
      sameMeaning: sh ? { k: sh.same, n: sh.judged } : null,
      danger: Number(k.danger?.value ?? 0),
      aixTurns: Number(k.aix_as_reply?.n ?? 0),
      // 駅を決める AIX の取り違えは任せられる度（deleg）の数のまま。材料・読み違い・スタッフだけ・言い回しは見張りの判定の中身から（無ければ null＝数なし）
      causes: { material: causes?.get(scene)?.material ?? null, misread: causes?.get(scene)?.misread ?? null, aixMixup: k.aix_as_reply ? Number(k.aix_as_reply.value ?? 0) : null, staffOnly: causes?.get(scene)?.staff_only ?? null, style: causes?.get(scene)?.style ?? null, notAuto: causes?.get(scene)?.aix ?? null, materialKinds: causes?.get(scene)?.materialKinds ?? null },
    });
  }
  return out;
}

/** 毎朝の数の行（quality_daily）: automap:station:<駅>:n（駅ごとの場面の数）・automap:goal:at_all・場面ごとの駅 automap:scene:<場面>（値＝駅の番号） */
export function autoMapMetricRows(map: AutoMap): Array<{ metric: string; value: number; n: number; detail: Record<string, unknown> }> {
  const total = map.cells.length;
  return [
    ...AUTO_STATIONS.map((s) => ({ metric: `automap:station:${s.key.slice(5)}:n`, value: map.byStation[s.key], n: total, detail: { name: s.name } })),
    { metric: "automap:goal:at_all", value: map.goal.atAll, n: total, detail: {} },
    ...map.cells.map((c) => ({ metric: `automap:scene:${c.scene}`, value: c.station.no, n: c.n, detail: { state: c.state, branch: c.branch, why: c.why, lower: c.lower, danger: c.danger, aix: c.aixMixup, as_is: c.matchRate, same_meaning: c.smRate, sm_n: c.smN, style_gap: c.styleGap, causes: c.causes } })),
  ];
}

/** その駅にいる日数（場面ごとの毎朝の駅の並び＝古い順 から・今の駅に連続で居る日数） */
export function moveDaysOf(history: ReadonlyArray<{ day: string; stationNo: number }>): number {
  if (!history.length) return 0;
  const xs = [...history].sort((a, b) => a.day.localeCompare(b.day));
  const last = xs[xs.length - 1].stationNo; let d = 0;
  for (let k = xs.length - 1; k >= 0 && xs[k].stationNo === last; k--) d++;
  return d;
}

/** 朝の1枚の行 */
export function autoMapLines(map: AutoMap): string[] {
  const s = AUTO_STATIONS.map((x) => `${x.name} ${map.byStation[x.key]}`).join("・");
  return [
    `### 自動返信の地図（記録だけ・自動送信は off のまま）: ${s}（ゴール: 全部で自動 ${map.goal.atAll}/${map.goal.scenes}）`,
    ...map.cells.slice(0, 10).map((c) => `- ${c.scene}: ${c.station.name}（${c.state}）・そのまま ${c.match}/${c.n}（下限 ${c.lower != null ? Math.round(c.lower * 1000) / 10 : "—"}%）・同じ意味 ${c.smRate ?? "—"}%（${c.smN ?? 0}番）・危ない ${c.danger}・AIX の取り違え ${c.aixMixup ?? "—"}・自動にしない番 ${c.causes.notAuto ?? "—"} → ${c.next}`),
  ];
}
