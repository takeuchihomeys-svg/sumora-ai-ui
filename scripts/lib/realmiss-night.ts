// scripts/lib/realmiss-night.ts — 本物の外れの表の晩ごとの控え（exam-cache/realmiss-night/<晩>.json）と3つの状態（DB なし・LLM なし）
//
// 2026-12-30 W2（台帳 #1918 (c)・統括役 12/30 13時台「晩ごとの exam-cache/realmiss-night/<晩>.json と3つの状態（比べた 0＝赤／一部落ち＝黄・7晩で3回以上は赤／
//   流れた＝緑・歯止めだけの終わりの番号 1 は緑）→ OK です。地図の案（一部落ちの晩に、落ちた問題の場面ごとの数を朝の1行の隣に出す）も (c) に入れてください。
//   〔比べの行が log に無い〕晩は「読めない」と別に出してください（流れたに数えない）」・同「晩ごとの控えに「その晩の main の外れの1問の額」を入れる案は
//   入れてください（数1つ・費用 0・見込みと実の額のずれを晩ごとに並べる）」「3つの状態は「両脚がそろった問題」だけを比べたに数える（on だけ流れた 1/5 は
//   比べたに入れない）ことを試験で止めてください」）:
//   理解の書面 ① 形: 晩の判定の手（realmiss-auto.nightRunState）の中の分かれ道を「終わりの番号」から「晩の控えの状態」に替える。控えの無い晩（この版の前の晩・
//      比べの前に落ちた晩）は今まで通り終わりの番号で見る（どちらも同じ「晩の状態」に合流する）。
//   ② 前提: 終わりの番号 1 は歯止め（試験の道具が止めた呼び出し）だけでも出る・上限で途中まで流れた晩も 1＝今は「一部落ち」も「歯止めだけ」も壊れたに入る
//      （12/26〜12/29 の4晩）。入口は全部 on の組の終わりの比べ（両方の組の結果の行と控え）。例外: 片方の結果が無い（12/29 の全部 on は 0行＝比べた 0）・
//      比べの行が out.log に無い晩（比べを別の時に回した）は読めない。
//      ※ 12/30 14時: 12/23 を「比べの行が無い」としたのは W2 の数え違い（rt-on-1223.out.log の 15427行目に比べの行がある）。統括役 12/30 14時台
//        「12/23 は決まりどおり「緑・比べた 82/132」にし、印は足さないでください」＝12/23 だけの扱いは作らない（決まりは比べの行の有る無しだけ）。
//   ③ 入れ物: exam-cache/realmiss-night/<晩>.json（晩ごとに1つ・書くのは全部 on の組の比べの口と --night-backfill）。状態は控えから決める（純関数）。
//   ④ 言い直し（私の要約）: 両方の組に結果の行がある問題だけを比べたに数え、比べた 0 は赤・両脚がそろわない問題が残った晩は黄（7晩で3回で赤）・全部そろえば緑。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const REALMISS_NIGHT_DIR = "realmiss-night";
/** 一部落ちを赤にする回数と数える窓（晩） */
export const REALMISS_PARTIAL_RED = 3;
export const REALMISS_PARTIAL_WINDOW = 7;
/** 朝の1行に出す落ちた問題の場面（上位 n・統括役 12/30 14時台「毎朝の1行が長くならない範囲（上位3駅まで）にしてください」・控えのファイルには全部の場面を残す） */
export const REALMISS_SCENES_TOP = 3;
/** 2026-12-30 W2（台帳 #1649・統括役 12/30 16時台「数える問題が10問未満の晩は黄にする」）: 竹内さんの基準で比べた問題がこれより少ない晩は黄（数える問題が少ない） */
export const REALMISS_STD_MIN = 10;
/**
 * 2027-01-02 統括役（台帳 #2296・KB a8d62af4・竹内さん 01/02 11時台「こんなに消えてしまう原因とかもさ、ちゃんと考えて、ちゃんともう土台強化してさ、切れることないようにするのが理想やね」）:
 *   比べられた割合の線。竹内さんの基準を数えた晩は「数える問題（owner＋none）のうち比べた」・数えない晩は「全部の問題のうち比べた」。
 *   今までは両脚がそろえば材料・段・網で比べられなくても緑だった（12/30 は 80問中 36問が比べられず、竹内さんの基準では 23/50＝46% でも緑）＝消えた問が朝に見えなかった。
 *   RED より下は赤（消えた・壊れたに数える）・MIN より下は黄（一部落ちの7晩の3回に入る）
 */
export const REALMISS_CMP_SHARE_MIN = 0.8;
export const REALMISS_CMP_SHARE_RED = 0.5;
/** 2026-12-30 W2（#1649・統括役 12/30 16時台「同じ守りで参考の悪化が3晩続いたら、作り直しの先頭に上げる」）: 続けて見る晩の数 */
export const REALMISS_REBUILD_NIGHTS = 3;
/** 作り直しの先頭の名簿（exam-cache/realmiss-night/ の中・晩の控えと同じ所・作り直しの係が先に読む） */
export const REALMISS_REBUILD_FIRST_FILE = "rebuild-first.json";

/** 回の止まり: ok＝全部の問題に結果の行（終わりの番号 0）・guard＝全部の問題に結果の行（終わりの番号 1＝歯止め）・cap＝上限・fetch＝通信の落ち・
 *   balance＝残高切れ（2027-01-02 W2・#1707・統括役 12時前の決め: 回の口に「Insufficient Balance」の行があり、ブレインが null の回がある）・other＝ほか */
export type PartStop = "ok" | "guard" | "cap" | "fetch" | "balance" | "other";
/** 回の区切りの印の数（out.log の brain-exam の1回分・下ごしらえの回は入れない）。balance＝「Insufficient Balance」の行（1以上の時だけ付く・前の版の控えには無い） */
export type PartMarks = { nulls: number; strict: number; fetch: number; guard: number; cap: number; balance?: number };
export type NightPartRec = { key: string; label: string; ids: number; done: number | null; exit: number | null; spentUsd: number | null; capUsd: number | null; stop: PartStop; skipped?: string; marks: PartMarks | null };
/** 比べの1問（main・on＝その組に結果の行がある・comparable＝比べに使えた） */
export type NightRowIn = { id: string; scene: string; kind: string; main: boolean; on: boolean; comparable: boolean };
/** 組の控え（results/<label>.realmiss.json）の回（数えに要る所だけ） */
export type PartRunLite = { key: string; label: string; ids?: ReadonlyArray<string> | null; exit?: number | null; spentUsd?: number | null; capUsd?: number | null; skipped?: string; completed?: boolean; done?: number | null };
/**
 * 2026-12-30 W2（台帳 #1649・竹内さんの決め c6366918・統括役 12/30 16時台の OK）: 竹内さんの基準（正解の元が竹内さんの送信・竹内さんの決めの問題だけを判定に数える）の晩の数。
 *   on＝AUTO_STAGE_OWNER_STANDARD・readable＝W1 の札の表 writer-labels.json を読めた・owner／ref／none＝表の問題の数え方ごとの数（none＝札なし・印が違う＝今まで通り数える）・
 *   compared＝数える問題（owner と none）のうち両脚がそろい比べた問題・judgeWorse＝判定の悪化（半分ずつの合図）・refWorse＝参考の悪化（判定に入れない）・
 *   refGuardWorse＝参考の守りの悪化（同じ守りが3晩続けば作り直しの先頭）・refInJudge＝判定の悪化に入った参考の問題の数（いつも 0・0 でなければ壊れ）・labelsAt＝札の表を作った時刻
 */
export type NightStd = { on: boolean; readable: boolean; labelsAt: string | null; owner: number; ref: number; none: number; compared: number; judgeWorse: string[]; refWorse: string[]; refGuardWorse: string[]; refInJudge: number };
/**
 * 2027-01-01 W2（#2225・統括役 01/01 18時台「同じ問題が何晩で一回りしたかを数える（一回りの晩数を流れの点検か朝の1行に）」）: その晩の回す外れ（組み方の missRot の数だけ）。
 *   total＝回す外れ・kept＝今夜入れた・deferred＝次の晩へ・estNights＝一回りの見込みの晩・ranGapMax＝今夜入れた外れが前に入ってから最長何晩・waitMax＝次の晩へ回した外れの待ちの最長
 */
export type NightMissRot = { total: number; kept: number; deferred: number; estNights: number | null; ranGapMax: number | null; waitMax: number | null };
export type RealmissNightRecord = {
  /** run＝全部 on の組の終わりの比べ・compare＝手の --compare・backfill＝--night-backfill（前の晩を後から） */
  v: 1; key: string; at: string; from: "run" | "compare" | "backfill";
  labels: { main: string; on: string };
  /** 問題の数・両方の組に結果の行がある問題・比べた問題（両脚がそろい比べに使えた問題だけ） */
  total: number; bothLegs: number; compared: number;
  /** その組に結果の行が無い問題 */
  notRun: { main: string[]; on: string[] };
  /** 両脚がそろわなかった問題の場面ごと・部ごとの数 */
  dropScenes: Record<string, number>; dropKinds: Record<string, number>;
  /** その晩の main の外れの回の1問あたりの額（使った額÷結果の行のある問題）と見込みの単価（exam-brain.UNIT_USD.brain） */
  mainMissPerProblemUsd: number | null; unitBrainUsd: number | null;
  parts: { main: NightPartRec[]; on: NightPartRec[] };
  /** 読めない時の訳（比べの行が out.log に無い・控えが無い） */
  unreadable?: string;
  /** 2026-12-30 W2（#1649）: 竹内さんの基準の数（比べた晩だけ・この版の前の晩には無い） */
  std?: NightStd;
  /** 2027-01-01 W2（#2225）: 回す外れの数と一回り（組み方に missRot がある晩だけ・前の版の晩には無い） */
  missRot?: NightMissRot;
  /** 2027-01-02 統括役（#2296）: 比べられなかった問題の訳ごとの数（比べの口の realmiss-compare.uncomparableOf から・この版の前の晩には無い） */
  lost?: NightLost;
  /** 2027-01-02 W2（#2297）: 持ち越しの結果（比べの口の realmiss-carry.carryOutcomeOf から・持ち越しの無い晩・この版の前の晩には無い） */
  carry?: NightCarry;
};
/**
 * 2027-01-02 W2（#2297・統括役 01/02 12時台「流れの点検（realmiss_nightly の行）の why にも、その1行の要を」）: 持ち越しの結果の数。
 *   n＝持ち越した問・ran＝今夜流した・compared＝比べた・again＝今夜も消えた問（2晩以上続けて消えた・id だけ・訳は比べのファイルの carryOutcome.again）
 */
export type NightCarry = { from: string; n: number; ran: number; compared: number; again: string[] };
/** 2027-01-02 W2（#2297）: realmiss-carry.CarryOutcome から控えの数（純関数・形の違う物は null。重い import を控えに持ち込まない＝形で受ける） */
export function nightCarryOf(o: { from?: unknown; n?: unknown; ran?: unknown; compared?: unknown; again?: ReadonlyArray<{ id?: unknown }> | null } | null | undefined): NightCarry | null {
  if (!o || typeof o.from !== "string" || !fin(o.n) || !fin(o.ran) || !fin(o.compared) || !Array.isArray(o.again)) return null;
  return { from: o.from, n: o.n, ran: o.ran, compared: o.compared, again: o.again.map((a) => (typeof a?.id === "string" ? a.id : "")).filter(Boolean) };
}
/** 2027-01-02 W2（#2297）: 流れの点検の why に足す持ち越しの要（控えに carry の無い晩は空・続けて消えた問は頭の5つの id） */
export function nightCarryText(c: NightCarry | null | undefined, k = 5): string {
  if (!c) return "";
  const ag = c.again.length ? `・2晩以上続けて消えた ${c.again.length}（${c.again.slice(0, k).join(",")}${c.again.length > k ? " ほか" : ""}）` : "";
  return `持ち越し ${c.n}問のうち比べた ${c.compared}${c.ran < c.n ? `（流した ${c.ran}）` : ""}${ag}（#2297）`;
}
/**
 * 2027-01-02 統括役（#2296）: 比べられなかった問題の訳ごとの数。mat＝材料の欠け（鍵が要る読みの控えが無い・#1698）・net＝審査の事情の網（#2122）・
 *   stage＝段の違い（片方は下書きなし・わざと比べない）・noResult＝片方の組に結果の行が無い（残高 #2199・上限 #1918・列から外す #1707）・noCount＝数えられる回が無い
 */
export type NightLost = { mat: number; net: number; stage: number; noResult: number; noCount: number };
/** 2027-01-02 統括役（#2296）: 比べの口の Uncomparable（realmiss-compare）から控えの数（純関数・形の違う物は null） */
export function nightLostOf(u: { mat?: { main?: unknown; on?: unknown; both?: unknown } | null; net?: { main?: unknown; on?: unknown; both?: unknown } | null; stage?: unknown; noResult?: { either?: unknown } | null; noCount?: unknown } | null | undefined): NightLost | null {
  if (!u || typeof u !== "object") return null;
  const n = (x: unknown) => (fin(x) && x > 0 ? x : 0);
  const tri = (o: { main?: unknown; on?: unknown; both?: unknown } | null | undefined) => (o ? n(o.main) + n(o.on) + n(o.both) : 0);
  return { mat: tri(u.mat), net: tri(u.net), stage: n(u.stage), noResult: n(u.noResult?.either), noCount: n(u.noCount) };
}
const LOST_JA: ReadonlyArray<[keyof NightLost, string]> = [["mat", "材料の欠け"], ["noResult", "結果が無い"], ["noCount", "数えられる回が無い"], ["net", "審査の事情の網"], ["stage", "段の違い"]];
/** 2027-01-02 統括役（#2296）: 消えた訳の字（多い順・0 は出さない・控えに lost の無い晩は空） */
export function nightLostText(l: NightLost | null | undefined): string {
  if (!l) return "";
  const xs = LOST_JA.map(([k, ja]) => [ja, l[k]] as const).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]);
  return xs.length ? xs.map(([ja, c]) => `${ja} ${c}`).join("・") : "";
}
/**
 * 2027-01-02 統括役（#2296）: 比べられた割合（純関数）。竹内さんの基準を数えた晩は数える問題（owner＋none）の中で・ほかは全部の問題の中で。分母 0 は null
 */
export function comparedShareOf(rec: Pick<RealmissNightRecord, "total" | "compared" | "std">): { num: number; den: number; share: number; basis: "竹内さんの基準" | "全部" } | null {
  const std = rec.std && rec.std.on && rec.std.readable ? rec.std : null;
  const num = std ? std.compared : rec.compared;
  const den = std ? std.owner + std.none : rec.total;
  if (!fin(num) || !fin(den) || den <= 0) return null;
  return { num, den, share: Math.min(1, Math.max(0, num / den)), basis: std ? "竹内さんの基準" : "全部" };
}
/** 割合の字（例「比べられた割合 46%（23/50・竹内さんの基準）」） */
export const comparedShareText = (s: NonNullable<ReturnType<typeof comparedShareOf>>): string => `比べられた割合 ${Math.round(s.share * 100)}%（${s.num}/${s.den}・${s.basis}）`;

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const r4 = (x: number) => Math.round(x * 10000) / 10000;

/**
 * out.log の中の回（brain-exam の1回分）の印を数える（純関数）。回は「=== テスト「brain-exam-<回の名>」」から次の「=== テスト「」か係の頭（=== <時刻>）まで・
 *   同じ回が何度もある時は最後の回（係がやり直した回）。下ごしらえの回（-prep-main・-prep-on）は名が違う＝入らない。回が無ければ null
 */
export function partMarksOfLog(text: string, partLabel: string): PartMarks | null {
  const head = `=== テスト「brain-exam-${partLabel}」`;
  const i = text.lastIndexOf(head);
  if (i < 0) return null;
  const rest = text.slice(i + head.length);
  const j = rest.search(/\n=== (?:テスト「|\d{4}-\d{2}-\d{2}T)/);
  const sec = j < 0 ? rest : rest.slice(0, j);
  const count = (re: RegExp) => (sec.match(re) ?? []).length;
  // 2027-01-02 W2（#1707）: 残高切れ（DeepSeek の 402 の「Insufficient Balance」）。12/31 の全部 on は 936行・12/23〜12/30 は 0（時間切れの晩と分ける）
  const balance = count(/Insufficient Balance/g);
  return { nulls: count(/失敗: ブレインが null/g), strict: count(/llm-cassette strict: 要求が録音と違う/g), fetch: count(/fetch failed/g), guard: count(/⛔ LLM_TEST_MODE=/g), cap: count(/⏹ 費用の上限/g), ...(balance ? { balance } : {}) };
}

/** 回の止まり（純関数）。流さなかった回は上限の訳なら cap・全部の問題に結果の行があれば終わりの番号 0 は ok・1 は guard・途中までは印（上限・通信）と額で決める */
export function partStopOf(p: Pick<PartRunLite, "skipped" | "completed" | "exit" | "spentUsd" | "capUsd">, m: PartMarks | null): PartStop {
  if (p.skipped) return /上限/.test(p.skipped) ? "cap" : "other";
  // 2027-01-02 W2（#1707）: 残高切れでブレインが null になった回は、結果の行が全部あっても（歯止めで終わっても）残高切れ（12/31 の全部 on の外れの回は stop=guard・null 48 だった）。
  //   途中で止まった回は上限の印が先（12/31 の main の足した問題: 上限で 27/29 に止まり、残高の印 2・null 1＝止めたのは上限。残高の印は stopsText が横に出す）
  const bal = !!m && (m.balance ?? 0) > 0 && m.nulls > 0;
  if (p.completed) return bal ? "balance" : p.exit === 0 ? "ok" : "guard";
  if (m && m.cap > 0) return "cap";
  if (bal) return "balance";
  if (m && m.fetch > 0) return "fetch";
  if (fin(p.spentUsd) && fin(p.capUsd) && p.capUsd > 0 && p.spentUsd >= p.capUsd * 0.98) return "cap";
  return "other";
}

/** 控えの回から晩の控えの回（純関数）。結果の行のある問題の数は控えの done・無ければ doneOf */
export function nightPartRecOf(p: PartRunLite, marks: PartMarks | null, doneOf?: (label: string) => number | null): NightPartRec {
  const done = fin(p.done) ? p.done : doneOf ? doneOf(p.label) : null;
  return {
    key: p.key, label: p.label, ids: Array.isArray(p.ids) ? p.ids.length : 0, done: fin(done) ? done : null,
    exit: fin(p.exit) ? p.exit : null, spentUsd: fin(p.spentUsd) ? r4(p.spentUsd) : null, capUsd: fin(p.capUsd) ? r4(p.capUsd) : null,
    stop: partStopOf(p, marks), ...(p.skipped ? { skipped: p.skipped } : {}), marks,
  };
}

const countBy = (xs: ReadonlyArray<string>): Record<string, number> => {
  const o: Record<string, number> = {};
  for (const x of xs) o[x] = (o[x] ?? 0) + 1;
  return Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
};

/**
 * 晩の控え（純関数）。比べたは「両方の組に結果の行があり比べに使えた問題」だけ（片方の組だけ流れた問題は comparable でも数えない）。
 *   両脚がそろわない問題＝どちらかの組に結果の行が無い問題（notRun の和）＝場面ごと・部ごとに数える
 */
export function realmissNightRecordOf(o: {
  key: string; at: string; from: "run" | "compare" | "backfill"; labels: { main: string; on: string }; rows: ReadonlyArray<NightRowIn>;
  parts: { main: ReadonlyArray<PartRunLite>; on: ReadonlyArray<PartRunLite> };
  marksOf?: (group: "main" | "on", label: string) => PartMarks | null; doneOf?: (label: string) => number | null;
  unitBrainUsd?: number | null; unreadable?: string | null;
  /** 2026-12-30 W2（#1649）: 竹内さんの基準の数（比べの口が realmiss-compare.nightStdOf で作る・無ければ書かない） */
  std?: NightStd | null;
  /** 2027-01-01 W2（#2225）: 組み方の回す外れ（nightMissRotOf・無ければ書かない） */
  missRot?: NightMissRot | null;
  /** 2027-01-02 統括役（#2296）: 比べられなかった問題の訳ごとの数（nightLostOf・無ければ書かない） */
  lost?: NightLost | null;
  /** 2027-01-02 W2（#2297）: 持ち越しの結果（nightCarryOf・無ければ書かない） */
  carry?: NightCarry | null;
}): RealmissNightRecord {
  const seen = new Set<string>();
  const rows = o.rows.filter((r) => !!r?.id && !seen.has(r.id) && !!seen.add(r.id));
  const drop = rows.filter((r) => !r.main || !r.on);
  const part = (g: "main" | "on") => o.parts[g].map((p) => nightPartRecOf(p, o.marksOf ? o.marksOf(g, p.label) : null, o.doneOf));
  const parts = { main: part("main"), on: part("on") };
  const m = parts.main.find((p) => p.key === "m");
  const perMiss = m && fin(m.spentUsd) && fin(m.done) && m.done > 0 ? r4(m.spentUsd / m.done) : null;
  return {
    v: 1, key: o.key, at: o.at, from: o.from, labels: { ...o.labels },
    total: rows.length, bothLegs: rows.filter((r) => r.main && r.on).length, compared: rows.filter((r) => r.main && r.on && r.comparable).length,
    notRun: { main: rows.filter((r) => !r.main).map((r) => r.id), on: rows.filter((r) => !r.on).map((r) => r.id) },
    dropScenes: countBy(drop.map((r) => r.scene || "（場面なし）")), dropKinds: countBy(drop.map((r) => r.kind || "?")),
    mainMissPerProblemUsd: perMiss, unitBrainUsd: fin(o.unitBrainUsd) ? o.unitBrainUsd : null,
    parts, ...(o.unreadable ? { unreadable: o.unreadable } : {}),
    ...(o.std && !o.unreadable ? { std: o.std } : {}),
    ...(o.missRot ? { missRot: { ...o.missRot } } : {}),
    ...(o.lost && !o.unreadable ? { lost: { ...o.lost } } : {}),
    ...(o.carry && !o.unreadable ? { carry: { ...o.carry, again: [...o.carry.again] } } : {}),
  };
}
/** 2027-01-01 W2（#2225）: 組み方の missRot から晩の控えの数（純関数・missRot の無い前の版の組み方・形の違う物は null） */
export function nightMissRotOf(r: { total?: unknown; kept?: unknown; deferred?: unknown; cycle?: { estNights?: unknown; ranGapMax?: unknown; waitMax?: unknown } | null } | null | undefined): NightMissRot | null {
  if (!r || !fin(r.total) || !fin(r.kept) || !Array.isArray(r.deferred)) return null;
  const c = r.cycle ?? {}, n = (x: unknown) => (fin(x) ? x : null);
  return { total: r.total, kept: r.kept, deferred: r.deferred.length, estNights: n(c.estNights), ranGapMax: n(c.ranGapMax), waitMax: n(c.waitMax) };
}
/** 2027-01-01 W2（#2225）: 外れの一回りの字（純関数・回す外れが無い晩＝null） */
export function nightMissRotText(r: NightMissRot | null | undefined): string | null {
  if (!r || !r.total) return null;
  const head = r.kept && r.estNights !== null ? `外れの一回り 見込み ${r.estNights}晩（回す ${r.total}問を1晩 ${r.kept}問・次の晩へ ${r.deferred}）` : `外れの一回り 回らない（回す ${r.total}問のうち 0問）`;
  return `${head}${r.ranGapMax !== null ? `・前に入ってから最長 ${r.ranGapMax}晩` : ""}${r.waitMax !== null ? `・待ち最長 ${r.waitMax}晩` : ""}`;
}

const KIND_JA: Record<string, string> = { miss: "外れ", added: "足した", guard: "守り" };
const PART_JA: Record<string, string> = { m: "外れ", a: "足した問題", g: "守り", x: "選んだ問題" };
const STOP_JA: Record<PartStop, string> = { ok: "流れた", guard: "歯止めだけ", cap: "上限", fetch: "通信の落ち", balance: "残高切れ", other: "途中で止まった" };
/** 場面ごとの数の字（多い順・k 場面まで） */
export function dropScenesText(s: Readonly<Record<string, number>>, k = 6): string {
  const e = Object.entries(s).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return e.length ? `${e.slice(0, k).map(([n, c]) => `${n} ${c}`).join("・")}${e.length > k ? ` ほか${e.length - k}場面` : ""}` : "なし";
}
const kindsText = (s: Readonly<Record<string, number>>) => Object.entries(s).map(([k, c]) => `${KIND_JA[k] ?? k} ${c}`).join("・");
/** 止まった回の字（流れた・歯止めだけの回は出さない） */
export function stopsText(rec: Pick<RealmissNightRecord, "parts">): string {
  // 2027-01-02 W2（#1707）: 残高切れの回はブレインが null の数・ほかの止まりで残高の印がある回は印の数を横に（止めた訳と残高の両方が朝に読める）
  const balText = (p: NightPartRec) => (p.stop === "balance" ? `（ブレインが null ${p.marks?.nulls ?? "?"}）` : (p.marks?.balance ?? 0) > 0 ? `（残高の印 ${p.marks?.balance}）` : "");
  const one = (g: "main" | "on") => rec.parts[g].filter((p) => p.stop !== "ok" && p.stop !== "guard").map((p) => `${PART_JA[p.key] ?? p.key} ${STOP_JA[p.stop]}${p.skipped ? "で流さない" : ""}${balText(p)}`);
  const a = one("main"), b = one("on");
  return [...(a.length ? [`main の${a.join("・")}`] : []), ...(b.length ? [`全部 on の${b.join("・")}`] : [])].join("／");
}

/** 2026-12-30 W2（#1649）: 竹内さんの基準を読めて数えた晩か（止めた晩・札の表が読めない晩は全部で数えた＝数える問題の線を当てない） */
export const stdCounted = (s: NightStd | null | undefined): s is NightStd => !!s && s.on && s.readable;
/** 2026-12-30 W2（#1649）: 控えの字に足す竹内さんの基準の数（std の無い晩＝この版の前は空＝前の字のまま） */
export function stdText(s: NightStd | null | undefined): string {
  if (!s) return "";
  if (!s.on) return "・竹内さんの基準 止めている（AUTO_STAGE_OWNER_STANDARD=off＝全部で数えた）";
  if (!s.readable) return "・竹内さんの基準 札の表が読めない（全部で数えた）";
  return `・竹内さんの基準 比べた ${s.compared}（参考 ${s.ref}・参考の悪化 ${s.refWorse.length}）${s.refInJudge ? `・⚠ 判定の悪化に参考 ${s.refInJudge}` : ""}`;
}

/** 2027-01-02 統括役（#2296）: lost＝比べられた割合が REALMISS_CMP_SHARE_RED より下（赤・壊れたに数える）・short＝REALMISS_CMP_SHARE_MIN より下（黄・一部落ちの7晩の3回に入る） */
export type NightRecState = "zero" | "lost" | "partial" | "short" | "thin" | "flowed" | "unreadable";
/** 晩の控えの状態（純関数）。控えが無い・読めない＝unreadable／比べた 0＝zero（赤）／両脚がそろわない問題がある＝partial（黄）／
 *  竹内さんの基準で比べた問題が REALMISS_STD_MIN より少ない＝thin（黄・#1649）／ほか＝flowed（緑・歯止めだけの終わりの番号 1 を含む）。一部落ちと数える問題の少なさが重なれば一部落ち（7晩の3回の数えに入る） */
export function realmissNightStateOf(rec: RealmissNightRecord | null | undefined): { state: NightRecState; why: string; dropped: number } {
  const s = nightStateCore(rec);
  // 2027-01-02 W2（#2297・統括役 01/02 12時台）: 持ち越しの結果の要を why の後ろに（流れの点検 realmiss_nightly の行・控えの1行に出る・状態は変えない）
  const ct = rec && !rec.unreadable ? nightCarryText(rec.carry) : "";
  return ct ? { ...s, why: `${s.why}・${ct}` } : s;
}
function nightStateCore(rec: RealmissNightRecord | null | undefined): { state: NightRecState; why: string; dropped: number } {
  if (!rec) return { state: "unreadable", why: "晩の控えが無い", dropped: 0 };
  if (rec.unreadable) return { state: "unreadable", why: rec.unreadable, dropped: 0 };
  const dropped = new Set([...rec.notRun.main, ...rec.notRun.on]).size;
  const cmp = `比べた ${rec.compared}/${rec.total}`;
  const st = stopsText(rec);
  const sd = stdText(rec.std);
  if (rec.compared <= 0) {
    const zw = rec.bothLegs > 0 ? `両方に結果のある ${rec.bothLegs}問が全部比べに使えない（材料・段・網）`
      : rec.total > 0 && rec.notRun.on.length >= rec.total ? "全部 on の結果の行が無い" : rec.total > 0 && rec.notRun.main.length >= rec.total ? "main の結果の行が無い" : "両方に結果のある問題が無い";
    return { state: "zero", why: `${cmp}（${zw}${st ? `・${st}` : ""}）`, dropped };
  }
  // 2027-01-02 統括役（#2296・KB a8d62af4）: 両脚がそろっても材料・段・網で比べられない問題は消えた問題＝割合で見る（12/30 の「両脚がそろえば緑」を改めた）。
  //   割合が赤の線より下は、一部落ちより先に赤（落ちた場面の字も残す）・黄の線より下は、一部落ちが無ければ short（黄）
  const sh = comparedShareOf(rec);
  const lt = nightLostText(rec.lost);
  const shareWhy = sh ? `${comparedShareText(sh)}${lt ? `・消えた訳 ${lt}` : ""}` : "";
  const dropWhy = dropped > 0 ? `・両脚がそろわない ${dropped}/${rec.total}＝${kindsText(rec.dropKinds)}・落ちた問題の場面 ${dropScenesText(rec.dropScenes, REALMISS_SCENES_TOP)}` : "";
  if (sh && sh.share < REALMISS_CMP_SHARE_RED) return { state: "lost", why: `消えた問題が多い（${shareWhy}・線 ${Math.round(REALMISS_CMP_SHARE_RED * 100)}% より下で赤${dropWhy}${st ? `・${st}` : ""}・#2296）・${cmp}${sd}`, dropped };
  if (dropped > 0) return { state: "partial", why: `一部落ち（両脚がそろわない ${dropped}/${rec.total}＝${kindsText(rec.dropKinds)}・落ちた問題の場面 ${dropScenesText(rec.dropScenes, REALMISS_SCENES_TOP)}${st ? `・${st}` : ""}）${sh && sh.share < REALMISS_CMP_SHARE_MIN ? `・${shareWhy}（線 ${Math.round(REALMISS_CMP_SHARE_MIN * 100)}%・#2296）` : ""}・${cmp}${sd}`, dropped };
  if (sh && sh.share < REALMISS_CMP_SHARE_MIN) return { state: "short", why: `比べられない問題が多い（${shareWhy}・線 ${Math.round(REALMISS_CMP_SHARE_MIN * 100)}% より下で黄${st ? `・${st}` : ""}・#2296）・${cmp}${sd}`, dropped: 0 };
  if (stdCounted(rec.std) && rec.std.compared < REALMISS_STD_MIN) return { state: "thin", why: `数える問題が少ない（竹内さんの基準で比べた ${rec.std.compared}問・線 ${REALMISS_STD_MIN}）・${cmp}${sd}`, dropped: 0 };
  const guardOnly = [...rec.parts.main, ...rec.parts.on].some((p) => p.stop === "guard");
  return { state: "flowed", why: `${cmp}${guardOnly ? "（歯止めだけの終わりの番号 1 は流れたに数える）" : ""}${sd}`, dropped: 0 };
}

const prevDayKey = (k: string): string => { const t = Date.parse(`${k}T00:00:00Z`); return Number.isFinite(t) ? new Date(t - 86_400_000).toISOString().slice(0, 10) : ""; };
/**
 * 2026-12-30 W2（#1649・統括役 12/30 16時台「同じ守りで参考の悪化が3晩続いたら、作り直しの先頭に上げる」）: 作り直しの先頭（純関数）。
 *   竹内さんの基準を読めた晩の控えを新しい順に n 晩並べ、その n 晩が1日ずつ続く時だけ、n 晩とも参考の守りの悪化に出た id（並びは id 順）。
 *   晩が足りない・続いていない時は ids 空と訳（流れなかった晩・止めた晩は続きを切る）
 */
export function rebuildFirstOf(recs: ReadonlyArray<RealmissNightRecord | null | undefined>, n = REALMISS_REBUILD_NIGHTS): { ids: string[]; nights: string[]; why: string | null } {
  const seen = new Set<string>();
  const xs = recs.filter((r): r is RealmissNightRecord & { std: NightStd } => !!r && stdCounted(r.std) && Array.isArray(r.std.refGuardWorse) && !seen.has(r.key) && !!seen.add(r.key))
    .sort((a, b) => b.key.localeCompare(a.key)).slice(0, n);
  const nights = xs.map((r) => r.key);
  if (xs.length < n) return { ids: [], nights, why: `竹内さんの基準で数えた晩が ${xs.length}/${n}` };
  for (let i = 1; i < xs.length; i++) if (prevDayKey(xs[i - 1].key) !== xs[i].key) return { ids: [], nights, why: `晩が続いていない（${xs[i - 1].key} の前の晩が ${xs[i].key}）` };
  let ids = [...new Set(xs[0].std.refGuardWorse)];
  for (const r of xs.slice(1)) { const s = new Set(r.std.refGuardWorse); ids = ids.filter((id) => s.has(id)); }
  return { ids: ids.sort(), nights, why: null };
}
/** 作り直しの先頭の1行（比べの口が出す） */
export function rebuildFirstLine(r: { ids: ReadonlyArray<string>; nights: ReadonlyArray<string>; why: string | null }, n = REALMISS_REBUILD_NIGHTS): string {
  const head = `作り直しの先頭（同じ守りで参考の悪化が${n}晩続いた・#1649）`;
  if (r.why) return `${head}: なし（${r.why}）`;
  return `${head}: ${r.ids.length ? `${r.ids.length}問（${r.ids.slice(0, 12).join(",")}${r.ids.length > 12 ? ` ほか${r.ids.length - 12}` : ""}）` : "なし"}（${r.nights.join("・")}）`;
}
export const rebuildFirstFile = (cacheRoot: string) => join(cacheRoot, REALMISS_NIGHT_DIR, REALMISS_REBUILD_FIRST_FILE);
/** 作り直しの先頭の名簿を書く（晩ごとに上書き＝いちばん新しい晩の名簿・空でも書く） */
export function writeRebuildFirst(cacheRoot: string, r: { ids: ReadonlyArray<string>; nights: ReadonlyArray<string>; why: string | null }, at: string): string {
  const f = rebuildFirstFile(cacheRoot);
  mkdirSync(join(cacheRoot, REALMISS_NIGHT_DIR), { recursive: true });
  writeFileSync(f, JSON.stringify({ v: 1, at, nights: [...r.nights], ids: [...r.ids], why: r.why }, null, 1));
  return f;
}

/** 晩ごとの main の外れの1問の額を新しい順に並べる字（見込みの単価と並べる・額の無い晩は出さない・n 晩まで） */
export function missCostText(recs: ReadonlyArray<RealmissNightRecord | null | undefined>, n = REALMISS_PARTIAL_WINDOW): string | null {
  const xs = recs.filter((r): r is RealmissNightRecord => !!r && fin(r.mainMissPerProblemUsd)).sort((a, b) => b.key.localeCompare(a.key)).slice(0, n);
  if (!xs.length) return null;
  const unit = xs.find((r) => fin(r.unitBrainUsd))?.unitBrainUsd;
  return `main の外れの1問の額: ${xs.map((r) => `${r.key.slice(5, 7)}/${r.key.slice(8, 10)} $${r.mainMissPerProblemUsd!.toFixed(3)}`).join("・")}${fin(unit) ? `（見込みの単価 $${unit.toFixed(3)}）` : ""}`;
}

/** 晩の鍵（YYYY-MM-DD）: 組み方のファイルの名前（…/YYYYMMDD-plan.json）から */
export function planNightOf(planPath: string | null | undefined): string | null {
  const m = String(planPath ?? "").match(/(\d{4})(\d{2})(\d{2})-plan\.json$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
/** 晩の鍵: 組の名前（rt-main-MMDD・rt-on-MMDD[a-z]）の月日と今の晩の年（今の晩より後の月日は前の年） */
export function nightKeyOfLabel(label: string, nowKey: string): string | null {
  const m = label.match(/^rt-(?:main|on)-(\d{2})(\d{2})/);
  const y = Number(nowKey.slice(0, 4));
  if (!m || !Number.isInteger(y) || y < 2000) return null;
  const k = `${y}-${m[1]}-${m[2]}`;
  return k > nowKey ? `${y - 1}-${m[1]}-${m[2]}` : k;
}
/** 全部 on の組の out.log に比べの行（比べの頭・片方の結果が無い時の1行）があるか */
export const hasCompareLine = (text: string): boolean => /^■ 本物の外れの表: main|^比べられない（結果が無い/m.test(text);

export const realmissNightFile = (cacheRoot: string, key: string) => join(cacheRoot, REALMISS_NIGHT_DIR, `${key}.json`);
/** 晩の控えを読む（無い・形が違う＝null） */
export function readRealmissNight(cacheRoot: string, key: string): RealmissNightRecord | null {
  const f = realmissNightFile(cacheRoot, key);
  if (!existsSync(f)) return null;
  try {
    const j = JSON.parse(readFileSync(f, "utf8")) as RealmissNightRecord;
    return j && j.v === 1 && j.key === key && j.labels && Array.isArray(j.notRun?.main) && Array.isArray(j.notRun?.on) && fin(j.total) && fin(j.compared) ? j : null;
  } catch { return null; }
}
export function writeRealmissNight(cacheRoot: string, rec: RealmissNightRecord): string {
  const f = realmissNightFile(cacheRoot, rec.key);
  mkdirSync(join(cacheRoot, REALMISS_NIGHT_DIR), { recursive: true });
  writeFileSync(f, JSON.stringify(rec, null, 1));
  return f;
}
/** 控えの読む1行（比べの口と --night-backfill が出す） */
export function realmissNightLine(rec: RealmissNightRecord): string {
  const s = realmissNightStateOf(rec);
  const name = s.state === "zero" ? "赤（比べた 0）" : s.state === "lost" ? "赤（消えた問題が多い）" : s.state === "short" ? "黄（比べられない問題が多い）" : s.state === "partial" ? "黄（一部落ち）" : s.state === "thin" ? "黄（数える問題が少ない）" : s.state === "flowed" ? "緑（流れた）" : "読めない";
  const rot = nightMissRotText(rec.missRot);
  return `${rec.key} ${rec.labels.main}×${rec.labels.on}: ${name}・${s.why}${fin(rec.mainMissPerProblemUsd) ? `・main の外れの1問 $${rec.mainMissPerProblemUsd.toFixed(3)}` : ""}${rot ? `・${rot}` : ""}`;
}
