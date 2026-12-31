// scripts/lib/fit-loop-files.ts — 当てはめの輪（#1721）の晩ごとの1行の読みと、流れの点検 fit_loop_nightly の判定（ファイルだけ・LLM なし・DB なし）。輪の決まりは scripts/lib/fit-loop.ts
//
// 2026-12-25 作業員W2（台帳 #1721・KB 52a707ff ⑤「毎晩回して当たりの線を残す」）:
//   置き場: <exam-cache>/fit-loop/runs.jsonl（scripts/fit-loop.ts --run が晩ごとに1行・流れの点検 fit_loop_nightly が一番新しい行を読む）
//   判定をここに置く訳: 流れの点検（check-improve-flow・毎朝と3時間ごと）が輪の部品（地図・辞書・材料の読み＝60本ほどの部品）を読み込まないように。fit-loop.ts からは型だけ読む
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FitRunLine, FitStep } from "./fit-loop";

/** 2026-12-30 作業員W2（#1721 (3)）: 係が晩の初めに当てはめの輪を積んだ印の置き場（<exam-cache>/fit-loop/auto/<晩>.json・書くのは scripts/lib/fit-loop-auto.ts）。
 *  状態: stacked＝係が積んだ・human＝人が積んだ（名がもうある）・held＝積まない（手で止めた・OpenAI の晩の残りが最低の分に届かない）・shadow＝数えて印だけ・failed＝--add が断った */
export const FIT_AUTO_DIR = "auto";
export type FitAutoStatus = "stacked" | "human" | "held" | "shadow" | "failed";
export type FitAutoMarkLite = { key: string; at: string; status: FitAutoStatus; why?: string };
/** 係の印の一番新しい晩の物（名 YYYY-MM-DD.json の一番大きい物・中の key と名が違う物と壊れた物は飛ばす）。置き場が無ければ null */
export function newestFitAutoMark(root: string): FitAutoMarkLite | null {
  const d = join(root, FIT_LOOP_DIR, FIT_AUTO_DIR);
  let names: string[] = [];
  try { names = readdirSync(d); } catch { return null; }
  for (const n of names.filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort().reverse()) {
    try {
      const j = JSON.parse(readFileSync(join(d, n), "utf8")) as FitAutoMarkLite;
      if (j && j.key === n.slice(0, 10) && typeof j.status === "string") return j;
    } catch { /* 書きかけの印 */ }
  }
  return null;
}

export const FIT_LOOP_DIR = "fit-loop";
export const FIT_LOOP_RUNS_FILE = "runs.jsonl";
/** 晩ごとの1行が古いとみなす時間（毎晩 22時すぎに回す・1晩の抜けまでは許す線は 36時間＝次の朝の点検で赤） */
export const FIT_LOOP_STALE_HOURS = 36;
/** 数えた番が少ないとみなす線（1晩目は 120番の予定・30番未満は途中で止まった回） */
export const FIT_LOOP_MIN_TURNS = 30;
/** 読めない答えの割合の線（指示文と答えの読みの食い違い・モデルの出力の崩れ） */
export const FIT_LOOP_PARSE_FAIL_LINE = 0.2;
/** auto＝係の印の一番新しい晩の物（#1721 (3)・無い時は null・前の版の読みでは欄なし） */
export type FitLoopFact = { last: FitRunLine | null; runs: number; auto?: FitAutoMarkLite | null };

/** 晩ごとの1行の一番新しい物（時刻の一番新しい行・壊れた行は飛ばす）。置き場が無ければ null */
export function fitLoopFacts(root: string): FitLoopFact | null {
  const f = join(root, FIT_LOOP_DIR, FIT_LOOP_RUNS_FILE);
  if (!existsSync(f)) return null;
  let last: FitRunLine | null = null, runs = 0;
  for (const l of readFileSync(f, "utf8").split(/\r?\n/)) {
    if (!l.trim()) continue;
    try {
      const x = JSON.parse(l) as FitRunLine;
      if (!x || typeof x.at !== "string" || !Number.isFinite(Date.parse(x.at))) continue;
      runs++;
      if (!last || Date.parse(x.at) > Date.parse(last.at)) last = x;
    } catch { /* 途中の行 */ }
  }
  return { last, runs, auto: newestFitAutoMark(root) };
}

/** 流れの点検 fit_loop_nightly: 読んでいない／まだ回っていない＝？・36時間より古い／番が少ない／読めない答えが多い＝赤・ほかは緑（一番良い段と P0 の返信の型の1つ目を出す） */
export function fitLoopVerdict(f: FitLoopFact | null | undefined, nowMs: number): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null || !f.last) return { state: "unknown", why: "当てはめの輪がまだ1回も回っていない（exam-cache/fit-loop/runs.jsonl が無い）" };
  const L = f.last;
  // ファイルの行は書いた版が古い・途中で切れた事がある＝欄が欠けても投げない（投げると ？ のまま赤にならない）・数の欄が数でなければ 0 と読んで赤に倒す（緑と言わない）
  const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x.trim() && Number.isFinite(Number(x)) ? Number(x) : 0);
  const turns = num(L.turns), calls = num(L.calls), parseFail = num(L.parseFail);
  const age = (nowMs - Date.parse(String(L.at))) / 3_600_000;
  const head = L.head && typeof L.head === "object" ? L.head : {};
  const best = (Object.entries(head) as Array<[FitStep, NonNullable<FitRunLine["head"][FitStep]>]>).filter(([, v]) => v && typeof v.kind1 === "number").sort((a, b) => (b[1].kind1 ?? 0) - (a[1].kind1 ?? 0))[0];
  const p0 = head.P0?.kind1;
  // 2026-12-30 作業員W2（#2107）: 駅×竹内さんの一手の表（st）。P0 と P1 を回した晩なのに欄が無い＝古い版のコードで回した晩＝欠け（赤・36時間の古さの赤が先）。
  //   1行の終わりに足すのは表がある晩と P0 と P1 を回した晩だけ（P1 を回さない晩は表を待たない＝今までの1行のまま）
  const steps = Array.isArray(L.steps) ? (L.steps as string[]) : [];
  const wantSt = steps.includes("P0") && steps.includes("P1");
  const st = L.st && typeof L.st === "object" ? L.st : L.st === null ? null : undefined;
  const arr = (x: unknown): string[] => (Array.isArray(x) ? x.map(String) : []);
  const stText = st ? `・駅×一手の表 下げた駅 ${arr(st.down).length}${arr(st.down).length ? `（${arr(st.down).slice(0, 3).join("・")}）` : ""}・効いた駅 ${arr(st.up).length}・升で下げた ${arr(st.downCells).length}` : wantSt ? `・駅×一手の表 ${st === null ? "表なし" : "欄なし"}` : "";
  // 2026-12-30 作業員W2（#1721 (3)）: 台本が止めた訳と飛ばした番（晩の1行の stop・skip＝--run の晩だけ・前の版の行には無い＝何も足さない）
  const stopText = typeof L.stop === "string" && L.stop ? `・止めた（${L.stop}）` : "";
  const sk = L.skip && typeof L.skip === "object" ? Object.entries(L.skip).filter(([, v]) => num(v) > 0) : [];
  const skipText = sk.length ? `・飛ばした番 ${sk.map(([k, v]) => `${k} ${num(v)}`).join("・")}` : "";
  const line = `${L.night ?? "?"} の晩 ${turns}番・${calls}回 $${num(L.usd)}・返信の型の1つ目 ${best ? `${best[0]} ${best[1].kind1}%` : "—"}（P0 ${p0 ?? "—"}%）・読めない答え ${parseFail}・地図の版 ${typeof L.mapV === "string" && L.mapV ? L.mapV : "—"}${stText}${stopText}${skipText}`;
  // 係の印（#1721 (3)）: 赤の時は一番新しい晩の印を訳と一緒に・緑の時は1行の晩より新しい晩の印だけ（行の無い晩に積まなかった訳）
  const m = f.auto && typeof f.auto === "object" ? f.auto : null;
  const mark = (bad: boolean): string => (m && (bad || String(m.key) > String(L.night ?? "")) ? `・係の印 ${m.key} ${m.status}${m.why ? `（${String(m.why).slice(0, 200)}）` : ""}` : "");
  const bad = (why: string) => ({ state: "bad" as const, why: `${why}${mark(true)}` });
  if (!Number.isFinite(age) || age > FIT_LOOP_STALE_HOURS) return bad(`当てはめの輪が ${Number.isFinite(age) ? `${Math.round(age)}時間` : "?"} 回っていない（線 ${FIT_LOOP_STALE_HOURS}時間）・前の回 ${line}`);
  if (turns < FIT_LOOP_MIN_TURNS) return bad(`数えた番が少ない（${turns}番・線 ${FIT_LOOP_MIN_TURNS}）・${line}`);
  if (calls && parseFail / calls > FIT_LOOP_PARSE_FAIL_LINE) return bad(`読めない答えが多い（${parseFail}/${calls}・線 ${Math.round(FIT_LOOP_PARSE_FAIL_LINE * 100)}%）・${line}`);
  if (!best) return bad(`晩の1行に段ごとの当たり（head）が無い＝数えた結果が残っていない・${line}`);
  if (wantSt && st === undefined) return bad(`P0 と P1 を回した晩なのに駅×竹内さんの一手の表（#2107・st）が晩の1行に無い＝古い版のコードで回した晩・${line}`);
  return { state: "ok", why: `${line}${mark(false)}` };
}
