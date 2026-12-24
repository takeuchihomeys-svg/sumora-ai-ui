// scripts/lib/morning-cache-lines.ts — 朝の1枚（self-improve）の、晩の置き場（exam-cache）のファイルから作る行をまとめて並べる（作業員L・2026-11-30・ファイルだけ読む・DB なし）
//   統括役の頼み（11/30 15:57）: 今日足した物が全部そろって、決まった並びで出るか。並び:
//     一番上: ①完成度の1行 ②今日いちばん弱い所 上位3
//     本文:   ③穴の集め口（gap-intake）④新しい土台・地図の候補 ⑤竹内さんへの質問の貯め口（書くはずの数）⑥台帳の on と本番 ⑦輪の表 ⑧分野ごとの閉じる ⑨A の朝の1枚（morning-a.md）への道
//   どれも 36時間より古いファイルは出さない（前の晩の物を今日の物と取り違えない）。
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ALL_TESTS_SUMMARY_FILE } from "./all-tests-night";
import { nightKeyOf } from "./exam-night-jobs";
import { nightLabelsOf, realmissMorningLine, realmissNightFacts } from "./realmiss-auto";

const FRESH_MS = 36 * 3_600_000;
type J = Record<string, unknown> & { at?: string };
const rd = (dir: string, f: string): J | null => { try { return JSON.parse(readFileSync(join(dir, f), "utf8")) as J; } catch { return null; } };
const fresh = (j: J | null, now: number): j is J => !!j && typeof j.at === "string" && now - Date.parse(j.at) < FRESH_MS;

export function morningCacheLines(dir: string, now = Date.now()): { top: string[]; body: string[] } {
  const top: string[] = [], body: string[] = [];
  // 2026-12-03 作業員L 2代目（竹内さん 12/03「つくる」・統括役の頼み）: 返信の一致（竹内さん本人の返信の番・30日）を一番上に（CLAUDE.md「返信は100%一致が目標」）
  const rm = rd(dir, "reply-match.json");
  if (fresh(rm, now) && typeof rm!.morning === "string") top.push(rm!.morning as string);
  // 2026-12-25 作業員W2（#1698 ⑤・統括役「朝の報告の一番上に比べられない数と訳」）: 夜の比べの比べられない数と訳（材料の欠け・段の違い）。
  //   書くのは scripts/realmiss-table-run.ts（名前は realmiss-compare.UNCOMPARABLE_FILE・試験が同じ名前か確かめる）。
  //   先頭は竹内さんの決め（12/03）の返信の一致のまま＝そのすぐ下（一番上の段の2行目）
  // 2026-12-25 作業員W2（#1707・統括役「積まれなかった晩・壊れた晩は朝の報告の一番上」）: 昨晩の表が積まれなかった・壊れた・朝に終わっていない時は、その1行を比べの数の行より先に
  //   （realmiss-auto.realmissMorningLine・流れた晩は出さない）。比べの数の行は、その比べが昨晩の物（main の名が昨晩の rt-main-MMDD）の時だけ
  //   （積まれなかった晩に前の晩の数を昨晩の物と取り違えない）。係の置き場（exam-queue）が無い・名の無い古い控えは今まで通り
  const rn = realmissNightFacts(dir, now);
  const rl = realmissMorningLine(rn, now);
  if (rl) top.push(rl);
  const unc = rd(dir, "realmiss-uncomparable.json");
  const uncThisNight = !rn || typeof unc?.main !== "string" || (unc.main as string).startsWith(nightLabelsOf(nightKeyOf(now)).main);
  if (fresh(unc, now) && typeof unc!.morning === "string" && uncThisNight) top.push(unc!.morning as string);
  const cpl = rd(dir, "completeness.json");
  if (fresh(cpl, now) && typeof cpl.morning === "string") top.push(cpl.morning);
  const gi = rd(dir, "gap-intake.json");
  const giFresh = fresh(gi, now);
  if (giFresh && typeof gi!.morningWeak === "string") top.push(gi!.morningWeak as string);
  if (giFresh && typeof gi!.morning === "string") body.push(...(gi!.morning as string).split("\n").filter(Boolean));
  const oq = rd(dir, "owner-questions-pending.json");
  if (fresh(oq, now)) {
    const rows = (oq.rows ?? []) as Array<{ topic?: string }>;
    const by: Record<string, number> = {}; for (const r of rows) by[r.topic ?? "-"] = (by[r.topic ?? "-"] ?? 0) + 1;
    body.push(`- 竹内さんへの質問の貯め口（owner_questions・記録だけ＝書くはずの行）: ${rows.length}${rows.length ? `（${Object.entries(by).map(([k, v]) => `${k} ${v}`).join("・")}）` : ""}・owner-questions-pending.json`);
  }
  const lop = rd(dir, "ledger-on-prod.json");
  if (fresh(lop, now) && typeof lop.morning === "string") body.push(`${lop.morning}${typeof lop.lifeAt === "string" && now - Date.parse(lop.lifeAt) > FRESH_MS ? "（⚠ スイッチの一生の表が古い）" : ""}`);
  const loop = rd(dir, "loop-table.json");
  if (fresh(loop, now) && typeof loop.morning === "string") body.push(loop.morning);
  const dc = rd(dir, "domain-close.json");
  if (fresh(dc, now) && typeof dc.morning === "string") body.push(dc.morning);
  // 2026-12-01 作業員D: 竹内さんの決めと試験の照らし・効いた直しの型を広げる案
  // 2026-12-01 作業員L（#670・竹内さん「月 $200 で」）: ブレインを全部 OpenAI にした時の月の見込み（brain-openai-forecast.json）
  // 2026-12-24 作業員W2（#1623・試験の考え方 ③）: 試験の正解の見直し待ち（退役した決めを持つ問題）は決めと正解の点検のすぐ後
  // 2026-12-25 作業員W2（#1708 ②⑥）: 試験の作戦の欄（葉に入った問題・欄の無い訳・20問に足りない葉＝測れない）は scripts/exam-problem-strategy.ts の数え
  for (const f of ["decision-exam-align.json", "problem-decisions-retired.json", "problem-strategy-plan.json", "fix-pattern-spread.json", "asks-map.json", "mechanism-candidates.json", "brain-openai-forecast.json", /* 2026-12-02 作業員L: 書き手の付け直しの注記（付け直した日から36時間） */ "writer-rejudge.json", /* 2026-12-02 作業員L 2代目 */ "map-types.json", "time-map.json", "not-on-subdivide.json", "condition-link.json", /* 合わせ 12/02 */ "asks-gap-subdivide.json"]) { const j = rd(dir, f); if (fresh(j, now) && typeof j!.morning === "string") body.push(j!.morning as string); }
  // 2026-12-01 作業員D: ストレージの見張り（空きが線を切った時は一番上へ）
  // 2026-12-02 作業員L: 出しの見張り（⚠＝本番の出しが READY でない・main より 24時間超え遅れ → 一番上）
  { const j = rd(dir, "deploy-watch.json"); if (fresh(j, now) && typeof j!.morning === "string") (j!.warn === true ? top : body).push(j!.morning as string); }
  { const j = rd(dir, "storage-watch.json"); if (fresh(j, now) && typeof j!.morning === "string") ((j!.morning as string).includes("⚠") ? top : body).push(j!.morning as string); }
  // 2026-12-25 作業員W1（#1709 ②・統括役 12/25 05:05「落ちた試験の名前と落ちた日を朝の報告に」）: 全部の試験の晩の回し。warn（main で落ちている・門で止めた・7日で回っていない・回している間に写しが変わった）は一番上。既知の赤だけなら warn にしない。
  //   書くのは scripts/all-tests-night.ts（名前は all-tests-night.ALL_TESTS_SUMMARY_FILE・試験が同じ名前か確かめる）
  { const j = rd(dir, ALL_TESTS_SUMMARY_FILE); if (fresh(j, now) && typeof j!.morning === "string") (j!.warn === true ? top : body).push(j!.morning as string); }
  try {
    const nights = readdirSync(dir).filter((f) => /^night-a-/.test(f) && existsSync(join(dir, f, "morning-a.md"))).sort();
    const last = nights.pop();
    if (last) {
      const p = join(dir, last, "morning-a.md");
      if (now - statSync(p).mtimeMs < FRESH_MS) { const n = readFileSync(p, "utf8").split("\n").filter((l) => l.trim()).length; body.push(`- A の朝の1枚（morning-a.md・${n}行）: ${p}`); }
    }
  } catch { /* 置き場が無い */ }
  return { top, body };
}
