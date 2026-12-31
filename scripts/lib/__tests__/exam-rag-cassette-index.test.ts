// scripts/lib/__tests__/exam-rag-cassette-index.test.ts — 録音の名札の索引で読む（scanCassetteForProblemsIndexed）が全部読み（scanCassetteForProblems）と同じ答えになるか
//   2026-12-25 作業員W2（#1688・晩の exam-rag --index の1回目の前）: 12/25 の置き場は約22万個・19GB で全部読みは約11分（晩の段の上限 20分）。
//   構造を見る: 索引に無い録音はファイルで読む・消えた録音の索引の行は使わない・前置きの印は印の取れる一番新しい録音（同じ時は先の物）・名札なし・
//   名札の名が確かめられない索引の行は読み直す・索引が無ければ null。壊した索引（書きかけの行）でも同じ答え。
//   実行: npx tsx scripts/lib/__tests__/exam-rag-cassette-index.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "exam-rag-cidx-"));
process.env.EXAM_CACHE_DIR = tmp; // 置き場の定数を試しの場所に（共有の置き場を汚さない）

const main = async () => {
  const { scanCassetteForProblems, scanCassetteForProblemsIndexed } = await import("../exam-rag-store");
  const { nearIndexFile, NEAR_INDEX_DIR, NEAR_INDEX_BUILT } = await import("../llm-cassette");
  let ok = 0;
  try {
    const dir = join(tmp, "llm-cassette");
    const body = (sys: string | null) => JSON.stringify({ ...(sys == null ? {} : { system: [{ type: "text", text: sys, cache_control: { type: "ephemeral" } }] }), messages: [{ role: "user", content: "x" }] });
    const put = (key: string, action: string | null, problem: string | null, firstAt: string, sys: string | null, indexed: boolean) => {
      mkdirSync(join(dir, key.slice(0, 2)), { recursive: true });
      writeFileSync(join(dir, key.slice(0, 2), `${key}.json`), JSON.stringify({ key, host: "api.deepseek.com", path: "/x", action, reqModel: null, tag: problem ? { problem } : {}, firstAt, normBody: body(sys), responses: [] }));
      if (indexed) idx(key, action, problem, firstAt);
    };
    const idx = (key: string, action: string | null, problem: string | null, at: string) => {
      mkdirSync(join(dir, NEAR_INDEX_DIR), { recursive: true });
      appendFileSync(nearIndexFile(dir, action), JSON.stringify({ k: key, p: problem, at }) + "\n");
    };
    // q1: 一番新しい brain_full は印が取れない（system なし）→ 次に新しい brain_fresh（索引に無い＝ファイルで読む）が印
    put("aa01", "brain_full", "q1", "2026-12-01T01:00:00Z", "sys-old", true);
    put("ab02", "brain_full", "q1", "2026-12-03T01:00:00Z", null, true);
    put("ac03", "brain_fresh", "q1", "2026-12-02T01:00:00Z", "sys-fresh", false);
    put("ad04", "conductor_intake", "q1", "2026-11-30T01:00:00Z", "c", true);
    // q2: 名札なし・同じ時の brain_full が2つ（全部読みは先に読んだ物＝小分け b1 の方）
    put("b1aa", "brain_full", "q2", "2026-12-05T01:00:00Z", "sys-b1", true);
    put("b2aa", "brain_full", "q2", "2026-12-05T01:00:00Z", "sys-b2", true);
    put("b3aa", null, "q2", "2026-12-04T01:00:00Z", "n", true);
    // 問題の無い録音・消えた録音の索引の行・書きかけの行
    put("c1aa", "brain_full", null, "2026-12-06T01:00:00Z", "s", true);
    idx("cc05", "brain_full", "q3", "2026-12-07T01:00:00Z");
    appendFileSync(nearIndexFile(dir, "brain_full"), "{\"k\":\"zz\n");
    // 名札の名が確かめられない索引（最初の行の録音が消えている）→ 次の行で確かめる
    idx("dd00", "aix_desk_command", "q4", "2026-12-01T00:00:00Z");
    put("d1aa", "aix_desk_command", "q4", "2026-12-08T01:00:00Z", "a", true);

    const full = scanCassetteForProblems(dir);
    assert.equal(scanCassetteForProblemsIndexed(dir), null); ok++; // 索引の _built.txt が無い＝全部読みに戻す
    writeFileSync(join(dir, NEAR_INDEX_DIR, NEAR_INDEX_BUILT), "{}");
    const r = scanCassetteForProblemsIndexed(dir)!;
    assert.deepEqual(r.out, full); ok++;
    assert.deepEqual(Object.keys(r.out).sort(), ["q1", "q2", "q4"]); ok++; // 消えた録音の q3 は出ない
    assert.equal(r.out.q1.prefix, full.q1.prefix); assert.ok(r.out.q1.prefix); assert.equal(r.out.q1.at, "2026-12-02T01:00:00Z"); ok++;
    assert.deepEqual(r.out.q1.actions, ["brain_fresh", "brain_full", "conductor_intake"]); ok++;
    assert.ok(r.out.q2.actions.includes("(名札なし)")); assert.equal(r.out.q2.at, "2026-12-05T01:00:00Z"); ok++;
    assert.equal(r.keys, 9); assert.equal(r.indexed, 8); ok++; // 索引に無いのは ac03 だけ
    // 小分けを絞っても同じ（本物の置き場の照らし用）
    const subs = new Set(["aa", "ab", "ac", "b1"]);
    assert.deepEqual(scanCassetteForProblemsIndexed(dir, { onlySubs: subs })!.out, scanCassetteForProblems(dir, { onlySubs: subs })); ok++;
    console.log(`exam-rag-cassette-index ok ${ok}`);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
};
main().catch((e) => { console.error(e); process.exitCode = 1; });
