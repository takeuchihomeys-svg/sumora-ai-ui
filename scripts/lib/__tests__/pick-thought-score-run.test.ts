// 実行: npx tsx scripts/lib/__tests__/pick-thought-score-run.test.ts
// 2027-01-02 作業員W1（#2235 B）: 晩の手（控えのファイルを読む・表に書く・控えに晩を足す）。手元の仮の置き場と偽の DB・値はすべて作った物
import type { SupabaseClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MissPick, PickFile } from "../exam-pick";
import type { OneResult } from "../one-only";
import { brainScoreLedgerFileOf, pickNightOf, pickScoreLedgerFileOf, readBrainScoreLedger, readPickFiles, readPickScoreTotals, readSideScoreTotals, scorePickThoughts } from "../pick-thought-score-run";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note: unknown = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${typeof note === "string" ? note : JSON.stringify(note)}`); } }

const root = mkdtempSync(join(tmpdir(), "pick-thought-score-"));
const miss = (id: string, sw: string, th: string, turn: string): MissPick => ({ id, turn, weight: 1, state: "need_on" as MissPick["state"], why: "w", layer: "読み違い", think: "k", picks: [{ sw, p: 0.5, how: "h" }], refs: [{ kind: "thought", id: th }], build: null });
const pick = (night: string, misses: MissPick[]): PickFile => ({ v: 1, night, at: `${night}T13:00:00Z`, basedOn: "rt-main", mode: "on", head: { chars: 1, hash: "h", sections: [] }, misses, failed: [], rank: [], usage: { calls: 0, usd: 0, hit: 0 } });
const one = (night: string, sw: string, id: string, move: "良くなった" | "同じ"): OneResult => ({ v: 1, label: `one-${sw.toLowerCase()}-${night.slice(5).replace("-", "")}`, switch: sw, night, at: `${night}T16:00:00Z`, main: "rt-main", head: "abc", ok: true, why: null, problems: [{ id, main: { pass: 0, n: 3 }, on: { pass: move === "良くなった" ? 3 : 0, n: 3 }, move, sure: true, reach: "mark", inputDiff: true }], usd: 0.5, capUsd: 2, recheckSkipped: [] });
mkdirSync(join(root, "exam-brain"), { recursive: true });
mkdirSync(join(root, "one-only"), { recursive: true });
mkdirSync(join(root, "thought-exam"), { recursive: true });
writeFileSync(join(root, "exam-brain", "pick-2027-01-01.json"), JSON.stringify(pick("2027-01-01", [miss("q1", "SW_A", "or:a", "T1"), miss("q2", "SW_A", "ax:b", "T2")])));
writeFileSync(join(root, "exam-brain", "pick-2027-01-02.json"), JSON.stringify(pick("2027-01-02", [miss("q3", "SW_A", "or:a", "T3")])));
writeFileSync(join(root, "exam-brain", "pick-2027-01-03.json"), "{ 書きかけ");
writeFileSync(join(root, "exam-brain", "card-emb.json"), "{}");
writeFileSync(join(root, "one-only", "one-sw-a-0101.json"), JSON.stringify(one("2027-01-01", "SW_A", "q1", "良くなった")));
writeFileSync(join(root, "one-only", "one-sw-a-0101b.json"), JSON.stringify({ ...one("2027-01-01", "SW_A", "q2", "同じ"), label: "one-sw-a-0101b", at: "2027-01-01T17:00:00Z" }));
writeFileSync(join(root, "one-only", "one-sw-a-0102.json"), JSON.stringify(one("2027-01-02", "SW_A", "q3", "良くなった")));
writeFileSync(join(root, "thought-exam", "scores.json"), JSON.stringify({ pairs: { "thx-1": { off: "thx-off", plan: null, run: 1, at: "2026-12-27T10:00:00Z", scores: [{ id: "or:a", shown: 2, hit: 1, miss: 1, harm: 0, neutral: 0, gain: 1, noOff: 0 }] } } }));

type Row = { id: string; hit_n: number; miss_n: number; last_scored_at?: string | null };
function fakeDb(rows: Row[]) {
  const updates: Array<{ id: string; v: Record<string, unknown> }> = [];
  const nots: string[] = [];
  const sb = {
    from: (table: string) => ({
      select: () => ({
        not: (c: string, op: string, v: string) => {
          nots.push(`${c}.${op}.${v}`);
          return Promise.resolve(table === "takeuchi_thoughts" ? { data: rows.map((r) => ({ ...r })), error: null } : { data: null, error: { message: `知らない表 ${table}` } });
        },
      }),
      update: (v: Record<string, unknown>) => ({
        eq: (_c: string, id: string) => { updates.push({ id, v }); const r = rows.find((x) => x.id === id); if (r) Object.assign(r, v); return Promise.resolve({ error: null }); },
      }),
    }),
  } as unknown as SupabaseClient;
  return { sb, updates, nots };
}

(async () => {
  const nowMs = Date.parse("2027-01-02T15:00:00Z"); // JST 01/03 0時＝晩の鍵 2027-01-02
  t("晩の鍵: 正午より前は前の日", pickNightOf(nowMs) === "2027-01-02" && pickNightOf(Date.parse("2027-01-03T03:30:00Z")) === "2027-01-03");
  const rf = readPickFiles(root);
  t("予想の控え: pick-<日>.json だけ・書きかけは数えて外す", rf.files.map((f) => f.night).join(",") === "2027-01-01,2027-01-02" && rf.bad === 1, rf);

  const rows: Row[] = [{ id: "or:a", hit_n: 0, miss_n: 0 }, { id: "ax:b", hit_n: 0, miss_n: 0 }, { id: "st:c", hit_n: 0, miss_n: 0 }];
  {
    const f = fakeDb(rows);
    const r = await scorePickThoughts(f.sb, { cacheRoot: root, nowMs, write: false });
    t("dry: 表にも控えにも書かない・今の晩（01/02）はまだ数えない", f.updates.length === 0 && !existsSync(r.ledgerFile) && r.scored.map((s) => s.night).join(",") === "2027-01-01" && r.dry && r.error === null, r);
    t("dry: 書く予定の行（or:a＝当たり1＋考えの試験 1/1・ax:b＝外れ1）", r.written === 2 && r.line.includes("（dry）2行"), r.line);
    t("読む: 考えの表は work の絞りを付けて読む（表を読む台本の見張りと同じ）", f.nots.length === 1 && f.nots[0] === "scenes.cs.{work}", f.nots);
  }
  {
    const f = fakeDb(rows);
    const r = await scorePickThoughts(f.sb, { cacheRoot: root, nowMs, write: true });
    const a = rows.find((x) => x.id === "or:a")!, b = rows.find((x) => x.id === "ax:b")!;
    t("書く: 足した数（or:a 当たり 1＋1・外れ 0＋1／ax:b 外れ 1）と last_scored_at", a.hit_n === 2 && a.miss_n === 1 && b.hit_n === 0 && b.miss_n === 1 && !!a.last_scored_at && f.updates.length === 2, rows);
    const led = JSON.parse(readFileSync(r.ledgerFile, "utf8"));
    t("書く: 控えに晩を足す（01/01 だけ）", Object.keys(led.nights).join(",") === "2027-01-01" && led.nights["2027-01-01"].add["or:a"].hit === 1, led);
    const pt = readPickScoreTotals(root);
    t("控えの合計を読む（考えの試験の書き手が同じ列に足す数）: or:a 当たり1・ax:b 外れ1", r.ledgerFile === pickScoreLedgerFileOf(root) && pt.get("or:a")?.hit === 1 && pt.get("or:a")?.miss === 0 && pt.get("ax:b")?.miss === 1, [...pt]);
    const other = mkdtempSync(join(tmpdir(), "pick-thought-score-bad-"));
    const none = readPickScoreTotals(other).size === 0;
    mkdirSync(join(other, "exam-brain"), { recursive: true });
    writeFileSync(pickScoreLedgerFileOf(other), "{ 書きかけ");
    let threw = false;
    try { readPickScoreTotals(other); } catch { threw = true; }
    writeFileSync(pickScoreLedgerFileOf(other), JSON.stringify({ v: 2, nights: {} }));
    let threw2 = false;
    try { readPickScoreTotals(other); } catch { threw2 = true; }
    rmSync(other, { recursive: true, force: true });
    t("控えの合計: 無ければ空・壊れた控えと形の違う控えは投げる（書き手は書かずに止まる＝和を崩さない）", none && threw && threw2);
    t("書く: 考えの試験の数（outside_n）には触らない", f.updates.every((u) => !("outside_n" in u.v)));
  }
  {
    const f = fakeDb(rows);
    const r = await scorePickThoughts(f.sb, { cacheRoot: root, nowMs, write: true });
    t("2回目: 済みの晩は数えない・値が同じ行は書かない（2度足しにならない）", r.scored.length === 0 && r.skipped === 1 && f.updates.length === 0 && rows.find((x) => x.id === "or:a")!.hit_n === 2, r);
  }
  {
    const f = fakeDb(rows);
    const next = Date.parse("2027-01-03T15:00:00Z"); // 晩の鍵 2027-01-03 → 01/02 を数える
    const r = await scorePickThoughts(f.sb, { cacheRoot: root, nowMs: next, write: true });
    t("次の晩: 01/02 を数えて足す（or:a 当たり 3）", r.scored.map((s) => s.night).join(",") === "2027-01-02" && rows.find((x) => x.id === "or:a")!.hit_n === 3, { r: r.line, rows });
  }
  {
    const bad = { from: () => ({ select: () => ({ not: () => Promise.resolve({ data: null, error: { message: "繋がらない" } }) }) }) } as unknown as SupabaseClient;
    const r = await scorePickThoughts(bad, { cacheRoot: root, nowMs: Date.parse("2027-01-04T15:00:00Z"), write: true });
    t("表が読めない時: 訳を返す（止めない）・控えは変えない", r.error?.includes("繋がらない") === true && r.line.includes("読めない"), r);
  }
  // 2027-01-02 W1（#2235 ブレイン v2）: 3つ目の採点の元＝第2の竹内のブレインの控え（st2-brain/thought-score.json）も同じ列に足す
  {
    t("ブレインの控え: 無ければ null・外の採点の合計は予想の控えだけ", readBrainScoreLedger(root) === null && readSideScoreTotals(root).get("or:a")?.hit === 2);
    mkdirSync(join(root, "st2-brain"), { recursive: true });
    writeFileSync(brainScoreLedgerFileOf(root), JSON.stringify({ v: 1, runs: { "st2-move-v2:deepseek-flash:金": { at: "2027-01-04T14:00:00Z", model: "deepseek-flash", prompt: "st2-move-v2", n: 10, add: { "or:a": { hit: 2, miss: 1 }, "st:c": { hit: 0, miss: 2 } } } } }));
    const side = readSideScoreTotals(root);
    t("外の採点の合計（考えの試験の書き手が足す数）＝予想の控え＋ブレインの控え", side.get("or:a")?.hit === 4 && side.get("or:a")?.miss === 1 && side.get("st:c")?.miss === 2 && side.get("ax:b")?.miss === 1, [...side]);
    const f = fakeDb(rows);
    const r = await scorePickThoughts(f.sb, { cacheRoot: root, nowMs: Date.parse("2027-01-04T15:00:00Z"), write: true });
    const a = rows.find((x) => x.id === "or:a")!, c = rows.find((x) => x.id === "st:c")!;
    t("予想の採点の書き手もブレインの数を足して書く（or:a 当たり 2＋1＋2・外れ 0＋1＋1／st:c はブレインだけ）", r.error === null && a.hit_n === 5 && a.miss_n === 2 && c.hit_n === 0 && c.miss_n === 2 && f.updates.length === 2, { rows, line: r.line });
    writeFileSync(brainScoreLedgerFileOf(root), JSON.stringify({ v: 2, runs: {} }));
    let threw = false;
    try { readBrainScoreLedger(root); } catch { threw = true; }
    const f2 = fakeDb(rows);
    const r2 = await scorePickThoughts(f2.sb, { cacheRoot: root, nowMs: Date.parse("2027-01-04T15:00:00Z"), write: true });
    t("形の違うブレインの控え: 投げる・予想の採点の書き手は書かずに訳を返す（和を崩さない）", threw && f2.updates.length === 0 && (r2.error ?? "").includes("ブレイン") && rows.find((x) => x.id === "or:a")!.hit_n === 5, r2.line);
  }
  rmSync(root, { recursive: true, force: true });
  console.log(`pick-thought-score-run: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
