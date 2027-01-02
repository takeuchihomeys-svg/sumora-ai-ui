// app/lib/kb-reach-gap.ts — 竹内さんの決め（設計知見 P1・返信の決定）に、ブレインへ届く道があるかの点検（純関数・LLM なし・DB なし）
//
// 2026-12-23 作業員W2（統括役の頼み・根本①「決めたのに届いていない」の数え 12/21）:
//   本物の外れ70番のうち19番は、場面の決め（P1）があるのにブレインの入力に入っていなかった。ブレインの判断の記録の
//   引いた設計知見（digest.pr.pulled.kb）は毎回 P0 の2行だけ＝P1 の決めは
//     ①コード（規則・材料の1行・スイッチ）になっている、か
//     ②状況の表（app/lib/kb-situations.json・BRAIN_PRIORITY_KB_SITUATION が on の番だけ引かれる）に入っている
//   のどちらかでしかブレインに届かない。どちらも無い決めは、記録されただけで判断に効かない（12/21 は 1037行のうち約200行）。
//   毎朝の1枚（self-improve）に「道なし」の数と新しい順の上位を1行で出す。数が増えたら、状況の表の取り直し
//   （scripts/kb-situation.ts --structure・Haiku・足りない行だけ）かコードにする仕事を切る。
//
// 「コードの印」の線（決まった計算・誤って「道なし」に数えない側に寄せる）:
//   コードの注記がその決めの id8 を引いている（app・scripts の .ts の「竹内さんの決め 216ef0bb」の形）、または
//   題・本文・根拠・経緯・適用の欄に、コードのファイルの道（app/… scripts/… *.ts）・コードにあるファイルの名前（kebab-case の
//   basename・6字以上）・コードにあるスイッチ名（段階の名簿 or 読み手の env の名前）のどれかが出れば「コードの印あり」。
//   印があっても、その決めの中身が本当にコードになっているかまでは見ない（それは scripts/check-decisions-reflected.ts の仕事）。
//   2026-12-24 W1（統括役 12/24・KB 246945a7）: 名前だけの印は数えない。竹内さんの考え方の本（owner-thinking-book・BRAIN_OWNER_BOOK／WRITER_OWNER_BOOK）は
//   P1 の行を場面で引いて渡す入れ物で、本の名前が題・適用の欄に出ても、その決めがコードになった印でない（本は env で既定 off・
//   本番のブレインの記録 30日 1,409番で本のカードが入った番は0）。道（app/…ts）は1つ目だけでなく全部見る（1つ目が本の道でも後ろの道を拾う）。
//   12/24 の本番の返信の P1 の決め 1,061行（読むだけ）: 道なし 1→59（コードの印→道なし 58・コードの印→状況の表だけ 20）
//   2026-12-24 W1（統括役の決め 12/24 05:48・KB 246945a7）: 印が全部「本番で動かない所」の行は道なしに混ぜず（scripts で実装された決めまで
//   実装なしに見えるため）、コードの印の内訳として別に数える: scripts だけの印（注記の id8 が scripts だけ・scripts／試験のファイルの名前や道だけ・
//   今は無いファイルの道や名前）と off のスイッチだけ（本番の段が off）。道なしの意味は今のまま（印が1つも無い行）。分ける材料（CodeNames の live*・paths・
//   offSwitches）が無ければ分けない（今まで通り）。
//   使う所: scripts/lib/kb-reach-gap-load.ts → scripts/self-improve.ts（KB_REACH_GAP_MORNING 既定 all・=off で止まる・記録だけ）。
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const kbReachGapMorningOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("KB_REACH_GAP_MORNING", env, { kind: "all" });

export type ReachRow = {
  id: string; title: string; created_at: string;
  insight?: string | null; rationale?: string | null; context?: string | null; applied_to?: string | null;
};
export type ReachKind = "code" | "situation" | "none";
/** コードの印を探す時に使う、コードにある名前（ファイルの basename・スイッチ名・コードの注記が引く設計知見の id8） */
export type CodeNames = {
  files: ReadonlySet<string>; switches: ReadonlySet<string>; cited?: ReadonlySet<string>;
  /** 本番で動く所（app・chrome-extension の試験でないファイル）にある basename／注記が引く id8／ファイルの名前（拡張子付き）。無ければ分けない（2026-12-24 W1） */
  liveFiles?: ReadonlySet<string>; liveCited?: ReadonlySet<string>; liveFileNames?: ReadonlySet<string>;
  /** 今あるファイルの道（root からの相対・/ 区切り）とファイルの名前（拡張子付き）。無ければ確かめない */
  paths?: ReadonlySet<string>; fileNames?: ReadonlySet<string>;
  /** 本番の段が off のスイッチ名（段の表 → env → コードの既定の順で off と読めた物だけ） */
  offSwitches?: ReadonlySet<string>;
};

const PATH_RE = /(?:app|scripts|chrome-extension)\/[\w\-/.[\]]+\.(?:tsx?|js|json)|\b[\w-]+\.(?:tsx?|js)\b/;
const KEBAB_RE = /\b[a-z][a-z0-9]*(?:-[a-z0-9]+)+\b/g;
const UPPER_RE = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g;
const PATH_RE_G = new RegExp(PATH_RE.source, "g");
/** 名前だけの印（出てもその決めがコードになった印でない）: 竹内さんの考え方の本のファイルの名前・道・スイッチ名（2026-12-24 W1） */
export const NAME_ONLY_MARK_RE = /owner-thinking-book|(?:BRAIN|WRITER)_OWNER_BOOK/;

/** 行の文に出る印を、数える印と名前だけの印（NAME_ONLY_MARK_RE）に分ける */
export function codeMarksSplit(r: ReachRow, names: CodeNames): { marks: string[]; nameOnly: string[] } {
  const text = [r.title, r.insight, r.rationale, r.context, r.applied_to].map((x) => String(x ?? "")).join("\n");
  const out = new Set<string>(), skip = new Set<string>();
  const add = (m: string) => (NAME_ONLY_MARK_RE.test(m) ? skip : out).add(m);
  // コードの注記がこの決めの id8 を引いている（実装の出どころ・一番確かな印）
  if (names.cited?.has(r.id.slice(0, 8))) out.add(`kb:${r.id.slice(0, 8)}`);
  for (const m of text.matchAll(PATH_RE_G)) add(m[0]);
  for (const m of text.matchAll(KEBAB_RE)) if (m[0].length >= 6 && names.files.has(m[0])) add(m[0]);
  for (const m of text.matchAll(UPPER_RE)) if (names.switches.has(m[0])) add(m[0]);
  return { marks: [...out], nameOnly: [...skip] };
}
/** 行の文（題・本文・根拠・経緯・適用）に出るコードの印（無ければ []・名前だけの印は入れない） */
export function codeMarksOf(r: ReachRow, names: CodeNames): string[] {
  return codeMarksSplit(r, names).marks;
}

/** 印1つが本番で動く所を指すか: live／scripts（scripts・試験だけ・今は無いファイル）／off（本番の段が off のスイッチ）。
 *  材料が無い欄は live（道の頭が scripts/ の物と試験の道だけは、材料が無くても道そのもので scripts） */
export type MarkPlace = "live" | "scripts" | "off";
export function markPlaceOf(m: string, names: CodeNames): MarkPlace {
  if (m.startsWith("kb:")) return names.liveCited && !names.liveCited.has(m.slice(3)) ? "scripts" : "live";
  if (/\.(?:tsx?|js|json)$/.test(m)) {
    if (m.includes("/")) {
      if (names.paths && !names.paths.has(m)) return "scripts";
      return /^scripts\/|\/__tests__\/|\.test\.tsx?$/.test(m) ? "scripts" : "live";
    }
    if (names.fileNames && !names.fileNames.has(m)) return "scripts";
    return names.liveFileNames && !names.liveFileNames.has(m) ? "scripts" : "live";
  }
  if (/^[a-z]/.test(m)) return names.liveFiles && !names.liveFiles.has(m) ? "scripts" : "live";
  return names.offSwitches?.has(m) ? "off" : "live";
}
/** コードの印がある行の弱さ: null＝本番で動く所の印が1つでもある（か印なし）／off＝印が全部 off のスイッチ／scripts＝それ以外の全部が動かない所 */
export function weakCodeOf(r: ReachRow, names: CodeNames): "scripts" | "off" | null {
  const ps = codeMarksOf(r, names).map((m) => markPlaceOf(m, names));
  if (!ps.length || ps.includes("live")) return null;
  return ps.every((p) => p === "off") ? "off" : "scripts";
}

/** 決め1行の届く道: code＝コードの印あり／situation＝状況の表だけ／none＝道なし */
export function reachKindOf(r: ReachRow, sitIds: ReadonlySet<string>, names: CodeNames): ReachKind {
  if (codeMarksOf(r, names).length) return "code";
  return sitIds.has(r.id) ? "situation" : "none";
}

export type ReachSummary = {
  n: number; code: number; situation: number; none: number;
  /** コードの印が名前だけ（考え方の本の名前だけ）で、コードに数えなかった行（2026-12-24 W1） */
  nameOnly: number;
  /** コードの印の内訳: 印が全部 scripts・試験・今は無いファイルの行／印が全部 off のスイッチの行（道なしには入れない・2026-12-24 W1） */
  scriptsOnly: number; offOnly: number;
  /** 道なしのうち、作られてから recentDays 日の内の数 */
  noneRecent: number; recentDays: number;
  /** 状況の表の行のうち、今の決め（写し）に無い行（退役した決め） */
  sitStale: number;
  /** 道なしの新しい順 */
  noneTop: Array<{ id8: string; day: string; title: string }>;
  /** 状況で引くスイッチの段（読めなければ null） */
  sitStage: string | null;
};

export function kbReachSummary(rows: ReadonlyArray<ReachRow>, sitIds: ReadonlySet<string>, names: CodeNames, o: { nowMs: number; recentDays?: number; top?: number; sitStage?: string | null }): ReachSummary {
  const recentDays = o.recentDays ?? 14;
  const since = new Date(o.nowMs - recentDays * 86_400_000).toISOString();
  const kinds = rows.map((r) => ({ r, k: reachKindOf(r, sitIds, names) }));
  const none = kinds.filter((x) => x.k === "none").map((x) => x.r).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const ids = new Set(rows.map((r) => r.id));
  return {
    n: rows.length,
    code: kinds.filter((x) => x.k === "code").length,
    situation: kinds.filter((x) => x.k === "situation").length,
    none: none.length,
    scriptsOnly: kinds.filter((x) => x.k === "code" && weakCodeOf(x.r, names) === "scripts").length,
    offOnly: kinds.filter((x) => x.k === "code" && weakCodeOf(x.r, names) === "off").length,
    nameOnly: rows.filter((r) => { const x = codeMarksSplit(r, names); return !x.marks.length && x.nameOnly.length > 0; }).length,
    noneRecent: none.filter((r) => r.created_at >= since).length,
    recentDays,
    sitStale: [...sitIds].filter((id) => !ids.has(id)).length,
    noneTop: none.slice(0, o.top ?? 3).map((r) => ({ id8: r.id.slice(0, 8), day: r.created_at.slice(5, 10), title: String(r.title ?? "").replace(/^【[^】]*】/, "").replace(/\s+/g, " ").trim().slice(0, 36) })),
    sitStage: o.sitStage ?? null,
  };
}

/** 2027-01-01 統括役（台帳 #2243・KB 47a264e1＝竹内さん 01/01「めっちゃ重要なところちゃんと分かるようにせなあかへんし、ブレインの部分もちゃんとせなあかへん」）:
 *  毎朝の1行は出るだけで、どこにも残らず赤にもならなかった（12/23 から）。quality_daily の core:kb_reach_gap（value＝道なし・n＝決めの数・detail＝内訳）に残し、流れの点検 brain_decisions_reach が読む */
export const KB_REACH_METRIC = "core:kb_reach_gap";
export type KbReachDay = { day: string; value: number | null; n: number | null; detail: Partial<Pick<ReachSummary, "code" | "situation" | "none" | "noneRecent" | "scriptsOnly" | "offOnly" | "sitStage" | "noneTop">> | null };
export const kbReachDetailOf = (s: ReachSummary): NonNullable<KbReachDay["detail"]> => ({ code: s.code, situation: s.situation, none: s.none, noneRecent: s.noneRecent, scriptsOnly: s.scriptsOnly, offOnly: s.offOnly, sitStage: s.sitStage, noneTop: s.noneTop });
/** 流れの点検の判定: ①毎朝の記録が無い・古い（2日）②状況の表だけで届く決めがあるのに状況で引くスイッチが off（作った道が閉じている）③道なしが7日前より増えた。
 *  道なしの数そのものは赤にしない（減らす仕事は ②を開けるか、状況の表の取り直し・コードにする＝理由の文に数を出す） */
/** 2027-01-02 統括役（台帳 #2304）: 「道がある」だけでは届いたと言えない（コードの印 約980行でも、決めを生んだ番に引かれるのは 27% だった）。夜の札付け scripts/kb-sit-tag.ts が毎晩書く数（quality_daily kb_sit:*）も見る */
export type KbSitWatch = { day: string; /** 決めを生んだ番に、その決めが引かれる % */ reach: number; /** 引いた決めの向きが正解の一手と合う % */ fit: number | null; /** この7日で一番高い届く % */ best7d: number | null; untagged: number; waiting: number; review: number; oldestDays: number | null; hold: boolean };
export const KB_SIT_TARGET = 60, KB_SIT_WAIT_DAYS = 3, KB_SIT_DROP = 3;
/** quality_daily の行（直近10日・kb_sit:*）→ 一番新しい日の数（純関数）。届く数の行が無ければ null */
export function kbSitWatchOf(rows: ReadonlyArray<{ day: string; metric: string; value: number | string | null; detail?: unknown }>): KbSitWatch | null {
  const of = (m: string) => rows.filter((r) => r.metric === `kb_sit:${m}` && r.value != null).sort((a, b) => (a.day < b.day ? 1 : -1)), r = of("reach"), top = r[0]; if (!top) return null;
  const d = (top.detail && typeof top.detail === "object" ? top.detail : {}) as Partial<{ untagged: number; waiting: number; review: number; oldestDays: number | null; hold: boolean }>, fit = of("fit").find((x) => x.day === top.day);
  return { day: String(top.day).slice(0, 10), reach: Number(top.value), fit: fit ? Number(fit.value) : null, best7d: Math.max(...r.filter((x) => Date.parse(top.day) - Date.parse(x.day) <= 7 * 86_400_000).map((x) => Number(x.value))), untagged: d.untagged ?? 0, waiting: d.waiting ?? 0, review: d.review ?? 0, oldestDays: d.oldestDays ?? null, hold: d.hold === true };
}
export function kbReachVerdict(latest: KbReachDay | null | undefined, weekAgo: KbReachDay | null | undefined, nowMs: number, sit?: KbSitWatch | null): { state: "ok" | "bad" | "unknown"; why: string } {
  if (latest === undefined) return { state: "unknown", why: "決めがブレインに届く道の記録を読んでいない" };
  if (latest === null) return { state: "bad", why: `毎朝の記録 ${KB_REACH_METRIC} が直近10日に無い（self-improve --write が書いていない・KB_REACH_GAP_MORNING の段を確かめる）` };
  const ageDays = (nowMs - Date.parse(`${latest.day}T00:00:00+09:00`)) / 86_400_000;
  const d = latest.detail ?? {};
  const none = d.none ?? latest.value ?? 0;
  const base = `P1 の返信の決め ${latest.n ?? "?"}行（${latest.day.slice(5)}）: コードの印 ${d.code ?? "?"}・状況の表だけ ${d.situation ?? "?"}（状況で引く段 ${d.sitStage ?? "読めない"}）・道なし ${none}${weekAgo ? `（7日前 ${weekAgo.detail?.none ?? weekAgo.value ?? "?"}）` : ""}${sit ? `・決めを生んだ番に届く ${sit.reach}%（目標 ${KB_SIT_TARGET}%・${sit.day.slice(5)}）・引いた決めの向きが合う ${sit.fit ?? "?"}%・札の無い決め ${sit.untagged}・表に入れる待ち ${sit.waiting}${sit.hold ? "（止め）" : ""}・見直し ${sit.review}` : ""}`;
  const bad: string[] = [];
  if (ageDays >= 2) bad.push(`記録が ${Math.floor(ageDays)}日古い`);
  if (d.sitStage === "off" && (d.situation ?? 0) > 0) bad.push(`状況の表だけで届く決め ${d.situation}行が、BRAIN_PRIORITY_KB_SITUATION=off でブレインに届いていない（作った道が閉じている・#1221 は束の試験で効きが分からず止まっている）`);
  const prev = weekAgo ? (weekAgo.detail?.none ?? weekAgo.value) : null;
  if (prev != null && none > prev) bad.push(`道なしが7日で ${prev}→${none} に増えた（新しい決めがブレインに届く道を持たずに入っている）`);
  if (sit?.oldestDays != null && sit.oldestDays > KB_SIT_WAIT_DAYS) bad.push(`札待ちの決めが ${sit.oldestDays}日進んでいない（夜の札付けか、昼の束で表に入れる所 kb-sit-tag --fold が止まっている${sit.hold ? "・関所で止め＝入れると前より悪くなる" : ""}）`);
  if (sit?.best7d != null && sit.reach <= sit.best7d - KB_SIT_DROP) bad.push(`決めを生んだ番に届く割合が7日で ${sit.best7d}%→${sit.reach}% に下がった`);
  if (bad.length) return { state: "bad", why: `${bad.join("／")}｜${base}${d.noneTop?.length ? `｜道なしの新しい順: ${d.noneTop.map((x) => `${x.id8}(${x.day})`).join("・")}` : ""}` };
  return { state: "ok", why: base };
}

/** 毎朝の1枚の1行 */
export function kbReachMorningLine(s: ReachSummary): string {
  const stage = s.sitStage ?? "読めない";
  const sitNote = stage === "off" ? "（BRAIN_PRIORITY_KB_SITUATION=off の間は状況の表も届かない）" : `（状況で引く BRAIN_PRIORITY_KB_SITUATION=${stage}）`;
  const top = s.noneTop.length ? `｜道なしの新しい順: ${s.noneTop.map((t) => `${t.id8}(${t.day}) ${t.title}`).join("・")}` : "";
  return `- 決めがブレインに届く道（P1 の返信の決め ${s.n}行）: コードの印 ${s.code}${s.scriptsOnly || s.offOnly ? `（うち scripts だけの印 ${s.scriptsOnly}・off のスイッチだけ ${s.offOnly}）` : ""}・状況の表だけ ${s.situation}${sitNote}・**道なし ${s.none}**（${s.recentDays}日の内 ${s.noneRecent}）${s.nameOnly ? `・考え方の本の名前だけの印は数えない ${s.nameOnly}` : ""}${s.sitStale ? `・表の古い行 ${s.sitStale}` : ""}${top}（足す: scripts/kb-situation.ts --snapshot→--structure）`;
}
