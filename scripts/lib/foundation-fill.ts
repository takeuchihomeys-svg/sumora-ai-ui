// scripts/lib/foundation-fill.ts — 土台の埋まりの表（純関数・作業員N・2026-11-21・台帳の priority 0「土台の統括」）
//
// 竹内さん 11/21「土台足りていない部分あればちゃんといれていき、細部までもととのえていくようにする」「そこもちゃんと細かくととのえていくようにする」。
//   check-foundation の土台の帳面（決まり・物差し・本番の数字・担当の部品の4列）と、foundation-scene-grid の土台×場面の表（場面の決まり・物差しが場面で分かれるか）を1つの表にする。
//   欄ごとに ①埋まっているか ②中身が正しいか ③持ち主 ④次の一手 を持つ。土台ごとに「細かさの段」と「正しさの割合」を出す。
//   正しさ（推測で埋めない・測れない物は null＝未測定）:
//     決まり … 竹内さんの実送信の何%が守っているか（守り率の台本がまだ無い＝未測定）
//     物差し … 本番の数が7日に出ているか（quality_daily）
//     本番の数字 … 7日に入っているか（埋まり＝正しさ）
//     部品 … コードの既定が on か（LINKAGE_SWITCH_DEFAULTS・地図に無いスイッチは未測定）
//   細かさの段: 無い → 一部の場面 → 場面まで → 状況まで（状況で分ける所は竹内さんの実送信で形が割れると確かめた所だけ・SITUATION_CANDIDATES は未確認の候補）
// テスト: scripts/lib/__tests__/foundation-fill.test.ts
import type { FoundationRow, FoundationGap } from "./foundation-table";

export type FillCol = "rules" | "measures" | "metric" | "parts" | "scene_rules" | "scene_measure";
export const FILL_COL_JA: Record<FillCol, string> = { rules: "決まり", measures: "物差し", metric: "本番の数字", parts: "担当の部品", scene_rules: "場面の決まり", scene_measure: "物差しが場面で分かれる" };
export type FillCell = { col: FillCol; filled: boolean; correct: boolean | null; owner: string; next: string | null; detail: string };
export type FillRow = { id: string; name: string; owner: string; cells: FillCell[]; depth: "無い" | "一部の場面" | "場面まで" | "状況まで" | "—"; correctOk: number; correctMeasured: number; emptyScenes: string[] };
export type SceneGridLike = { scenes: string[]; grid: Array<{ id: string; measure: "場面ごと" | "全体だけ" | "無い"; cells: Record<string, number>; all: number }> };

/** 状況で分ける候補（統括役 11/21 の例）。竹内さんの実送信で形が割れると確かめるまでは段に数えない */
export const SITUATION_CANDIDATES: Record<string, string[]> = {
  conditions: ["初回", "言い直し", "広げる"],
  property_share: ["1件", "複数", "URLだけ"],
};
/** 実送信で形が割れると確かめた場面→状況（確かめた物だけ足す・今は無い） */
export const SITUATION_CONFIRMED: Record<string, Record<string, string[]>> = {};

/** 土台の表の持ち主が作業員の名前でない時の付け替え（統括役 11/21: 「物件出し」は作業員K2） */
export const OWNER_ALIAS: Record<string, string> = { "物件出し": "作業員K2" };
const first = (owner: string) => { const o = owner.split("・")[0] || "統括役"; return OWNER_ALIAS[o] ?? o; };

export function foundationFillOf(
  rows: ReadonlyArray<FoundationRow>,
  gaps: ReadonlyArray<FoundationGap>,
  grid: SceneGridLike | null,
  o: { metricSeen: (m: string) => boolean; switchDefault: (s: string) => string | null },
): FillRow[] {
  const gapOf = new Map(gaps.map((g) => [g.id, g]));
  return rows.map((r) => {
    const g = gapOf.get(r.id);
    const miss = new Set(g?.missing ?? []);
    const own = first(r.owner);
    const cells: FillCell[] = [];
    cells.push({ col: "rules", filled: !miss.has("rules"), correct: null, owner: own,
      next: miss.has("rules") ? "竹内さんの実送信で過半数の形を数える → KB 案（P2）／割れたら推奨つきの確認案" : "守り率（竹内さんの実送信の何%が守っているか）を数える台本を作る",
      detail: r.rules.length ? `KB ${r.rules.join(",")}` : "決まり（KB）が無い" });
    const seenAny = [r.metric, ...(r.metricAlt ?? [])].some((m) => !!m && o.metricSeen(m));
    cells.push({ col: "measures", filled: !miss.has("measures"), correct: miss.has("measures") ? false : seenAny, owner: own,
      next: miss.has("measures") ? "物差しの台本を作る（読むだけ・費用0）" : (seenAny ? null : "台本の数を本番で毎日出す"),
      detail: r.measures.join("・") || "台本が無い" });
    cells.push({ col: "metric", filled: !miss.has("metric"), correct: !miss.has("metric"), owner: own,
      next: miss.has("metric") ? (miss.has("measures") ? "物差しの後に quality_daily へ" : "台本の数を quality_daily に毎日書く（毎朝の1枚から呼ぶ）") : null,
      detail: r.metric ?? "毎日の数が無い" });
    const sw = r.parts.map((p) => ({ p, d: o.switchDefault(p) }));
    const known = sw.filter((x) => x.d !== null);
    const partsCorrect = miss.has("parts") ? false : known.length ? known.some((x) => x.d === "on") : null;
    cells.push({ col: "parts", filled: !miss.has("parts"), correct: partsCorrect, owner: own,
      next: miss.has("parts") ? "担当の部品（スイッチ）を決めて既定 off で作る" : partsCorrect === false ? "既定 on の部品が無い＝試験で悪化0を確かめて on" : partsCorrect === null ? "スイッチを連携の地図に載せて既定を読めるようにする" : null,
      detail: sw.map((x) => `${x.p}=${x.d ?? "?"}`).join("・") || "部品が無い" });
    const gr = grid?.grid.find((x) => x.id === r.id);
    let emptyScenes: string[] = [];
    let depth: FillRow["depth"] = "—";
    if (gr && grid) {
      emptyScenes = grid.scenes.filter((s) => !gr.cells[s]);
      // 全場面（P0/P1）の決まりがあっても、場面ごとの決まりが無い場面は空き（統括役 11/21: 場面の決まりの空き 22 を埋める）
      cells.push({ col: "scene_rules", filled: emptyScenes.length === 0, correct: null, owner: own,
        next: emptyScenes.length ? `場面ごとに竹内さんの実送信の過半数→KB 案（P2）／割れたら確認案（${emptyScenes.join("・")}）` : "状況で分けるかを実送信で確かめる",
        detail: `場面の決まりの無い場面 ${emptyScenes.length}/${grid.scenes.length}${gr.all ? `・全場面の決まり ${gr.all}` : ""}` });
      cells.push({ col: "scene_measure", filled: gr.measure === "場面ごと", correct: null, owner: own,
        next: gr.measure === "場面ごと" ? null : gr.measure === "無い" ? "物差しの台本を作る（場面で分けて数える）" : "台本を場面で分けて数える",
        detail: gr.measure });
      const confirmed = Object.keys(SITUATION_CONFIRMED[r.id] ?? {}).length;
      depth = emptyScenes.length === grid.scenes.length && !gr.all ? "無い" : emptyScenes.length ? "一部の場面" : confirmed ? "状況まで" : "場面まで";
    }
    const measured = cells.filter((c) => c.correct !== null);
    return { id: r.id, name: r.name, owner: r.owner, cells, depth, correctOk: measured.filter((c) => c.correct).length, correctMeasured: measured.length, emptyScenes };
  });
}

/** 毎朝の数（quality_daily）: 欄が全部そろった土台・場面の決まりの空き（全場面の決まりも無い欄）・物差しの無い土台 */
export function fillTotalsOf(fill: ReadonlyArray<FillRow>, grid: SceneGridLike | null) {
  const full = fill.filter((r) => r.cells.every((c) => c.filled)).length;
  let sceneStrict = 0, sceneCells = 0;
  for (const g of grid?.grid ?? []) for (const s of grid!.scenes) { sceneCells++; if (!g.cells[s] && !g.all) sceneStrict++; }
  // 場面の決まりの空き＝場面ごとの決まりの無い欄（全場面の決まりがあっても数える）。sceneStrict は全場面の決まりも無い欄
  const sceneGap = (grid?.grid ?? []).reduce((a, g) => a + grid!.scenes.filter((s) => !g.cells[s]).length, 0);
  const noMeasure = fill.filter((r) => r.cells.some((c) => c.col === "measures" && !c.filled));
  const ok = fill.reduce((a, r) => a + r.correctOk, 0), meas = fill.reduce((a, r) => a + r.correctMeasured, 0);
  return { n: fill.length, full, sceneGap, sceneStrict, sceneCells, noMeasure: noMeasure.length, noMeasureNames: noMeasure.map((r) => r.name), correctRate: meas ? Math.round((ok / meas) * 1000) / 10 : null, correctMeasured: meas };
}

/** 前の日から減らない所を持ち主つきで（純関数）。数が0なら出さない */
export function fillNotShrinking(now: { full: number; n: number; sceneGap: number; noMeasure: number }, prev: { full: number | null; sceneGap: number | null; noMeasure: number | null }, owners: { sceneGap: string[]; noMeasure: string[]; notFull: string[] }): string[] {
  const out: string[] = [];
  if (now.sceneGap > 0 && prev.sceneGap != null && now.sceneGap >= prev.sceneGap) out.push(`場面の決まりの空き ${now.sceneGap}（前の日 ${prev.sceneGap}）が減っていない → ${[...new Set(owners.sceneGap)].join("・")}`);
  if (now.noMeasure > 0 && prev.noMeasure != null && now.noMeasure >= prev.noMeasure) out.push(`物差しの無い土台 ${now.noMeasure}（前の日 ${prev.noMeasure}）が減っていない → ${[...new Set(owners.noMeasure)].join("・")}`);
  if (now.full < now.n && prev.full != null && now.full <= prev.full) out.push(`欄が全部そろった土台 ${now.full}/${now.n}（前の日 ${prev.full}）が増えていない → ${[...new Set(owners.notFull)].slice(0, 6).join("・")}`);
  return out;
}

/** 2026-11-23 作業員N（台帳 #505・作業員P の #610 の木と名前を揃える）: 土台の葉。鍵は found:<土台id>:<場面>:<欄>（場面は KB_SCENES の鍵・場面の無い欄は all）。
 *  P の木では別の根として持ち、scene と cause が同じ葉に「関わる土台の葉」として並べる（数は足さず参照だけ）。書き手の選び方（writer_select）は土台に無いので all。
 *  cause: 決まりが無い→misread（場面や決まりの読み違い）・部品が無い→material（材料が届いていない）・物差し／毎日の数が無い→measure（測れていない） */
export type FoundationLeaf = { key: string; foundation: string; scene: string; col: FillCol; filled: boolean; owner: string; cause: "misread" | "material" | "measure"; writer_select: "all" };
const CAUSE_OF: Record<FillCol, FoundationLeaf["cause"]> = { rules: "misread", scene_rules: "misread", parts: "material", measures: "measure", metric: "measure", scene_measure: "measure" };
export function foundationLeavesOf(fill: ReadonlyArray<FillRow>, scenes: ReadonlyArray<string>): FoundationLeaf[] {
  const out: FoundationLeaf[] = [];
  for (const f of fill) for (const c of f.cells) {
    const per = c.col === "scene_rules" ? scenes.map((s) => ({ s, filled: !f.emptyScenes.includes(s) })) : [{ s: "all", filled: c.filled }];
    for (const p of per) out.push({ key: `found:${f.id}:${p.s}:${c.col}`, foundation: f.id, scene: p.s, col: c.col, filled: p.filled, owner: c.owner, cause: CAUSE_OF[c.col], writer_select: "all" });
  }
  return out;
}

// ⑤ 2026-12-31 統括役（台帳 #2162・3つ目の作り手「土台」・柱9）: 土台の埋まりの表が作った開いた行（scripts/foundation-fill.ts の addFillGaps・foundation-scene-grid --write＝11/21〜11/26 に流した）を、
//   同じ表が今朝「埋まった」と言ったら閉じる。前は閉じる手が無く、表が埋まっても行が開いたまま（12/31 の今朝の表と開いた 26本: 埋まった欄の todo 14・場面で分けない土台の場面の行 4・空き 2・人が持つ 6）。
//   理解の書面（決まり8）: ①形＝閉じる手の分かれ道（見る欄が全部埋まって誤りでない→done／表に土台が無い・場面で分けない土台の場面の行→dropped／空き・誤り・読めない題→残す）。
//     作る手（addFillGaps の headOf）と閉じる手は同じ表 foundationFillOf を読む（合流）
//   ②前提＝入口は朝の自己改善が毎朝作る ff.fill（doMetrics の時）・行は origin found_gap・stage todo・題の頭「土台「名」の」だけ（testing・on は人が持っている＝触らない）・7日以上前の行だけ。
//     例外: 「物差しが無い」は measures と scene_measure の両方の頭（headOf）＝表にある欄の両方が埋まった時だけ。土台×場面の表が読めなかった朝（どの土台にも場面の欄が無い）は場面の行を判断しない。
//     表が欠けた朝（土台 8 未満）は何もしない
//   ③入れ物＝題の頭と FILL_COL_JA で欄が読める（新しい札は作らない） ④言い直し＝「作った点検が今は出さない行は、その点検が閉じる」（#2162）を3つ目の作り手に当てる
export type FoundOpenRow = { id: number; title: string; stage: string; origin?: string | null; created_at: string | null };
export type FoundClose = { id: number; title: string; stage: "done" | "dropped"; why: string };
export const FOUND_CLOSE_MIN_AGE_DAYS = 7;
export const FOUND_CLOSE_MAX = 40;
export const foundationCloseOn = (env: Record<string, string | undefined> = process.env) => (env.FOUNDATION_LEDGER_CLOSE ?? "on").trim().toLowerCase() !== "off";
const FOUND_TITLE_RE = /^土台「(.+?)」の(.+)$/;
const SCENE_COLS: ReadonlySet<FillCol> = new Set<FillCol>(["scene_rules", "scene_measure"]);
/** 題の「土台「名」の」より後 → 見る欄（addFillGaps の headOf と foundation-scene-grid の題の逆）。読めない形は null */
export function foundationColsOfTitle(rest: string): FillCol[] | null {
  if (rest.startsWith("場面ごとの決まりが無い")) return ["scene_rules"];
  if (rest.startsWith("物差しが場面で分かれていない")) return ["scene_measure"];
  if (rest.startsWith("物差しが無い")) return ["measures", "scene_measure"];
  if (rest.startsWith("決まりが無い")) return ["rules"];
  if (rest.startsWith("本番の数字が無い")) return ["metric"];
  if (rest.startsWith("担当の部品が無い")) return ["parts"];
  return null;
}
export function foundationLedgerClose(open: ReadonlyArray<FoundOpenRow>, fill: ReadonlyArray<FillRow>, nowMs: number, o: { minAgeDays?: number; max?: number } = {}): FoundClose[] {
  if (fill.length < 8) return [];
  const minAge = (o.minAgeDays ?? FOUND_CLOSE_MIN_AGE_DAYS) * 86_400_000, max = o.max ?? FOUND_CLOSE_MAX;
  const gridRead = fill.some((f) => f.cells.some((c) => SCENE_COLS.has(c.col)));
  const byName = new Map(fill.map((f) => [f.name, f]));
  const out: FoundClose[] = [];
  for (const r of [...open].sort((a, b) => a.id - b.id)) {
    if (out.length >= max) break;
    if (r.stage !== "todo" || (r.origin != null && r.origin !== "found_gap")) continue;
    const m = FOUND_TITLE_RE.exec(r.title ?? "");
    const cols = m ? foundationColsOfTitle(m[2]) : null;
    if (!m || !cols) continue;
    const t = r.created_at ? Date.parse(r.created_at) : NaN;
    if (!Number.isFinite(t) || nowMs - t < minAge) continue;
    const days = Math.floor((nowMs - t) / 86_400_000);
    const f = byName.get(m[1]);
    if (!f) { out.push({ id: r.id, title: r.title, stage: "dropped", why: `今朝の土台の埋まりの表に「${m[1]}」が無い（名が変わったか土台が無くなった＝空きが残っていれば新しい題で行が立つ）・${days}日前の行` }); continue; }
    if (!gridRead && cols.some((c) => SCENE_COLS.has(c))) continue; // 土台×場面の表が読めなかった朝は場面の行を判断しない
    const cells = cols.map((c) => f.cells.find((x) => x.col === c)).filter((x): x is FillCell => !!x);
    if (!cells.length) {
      if (!f.cells.some((c) => SCENE_COLS.has(c.col))) out.push({ id: r.id, title: r.title, stage: "dropped", why: `今朝の土台の表で「${f.name}」は場面で分けない土台（場面の欄が無い・foundation-scene-grid の SCENE_NOT_APPLICABLE・11/29 be65f68f3）＝今の点検は場面の行を作らない・${days}日前の行` });
      continue;
    }
    if (cells.every((c) => c.filled && c.correct !== false)) out.push({ id: r.id, title: r.title, stage: "done", why: `今朝の土台の埋まりの表で「${f.name}」の${cells.map((c) => `${FILL_COL_JA[c.col]}（${c.detail.slice(0, 40)}）`).join("・")}の欄が埋まった・${days}日前の行` });
  }
  return out;
}
