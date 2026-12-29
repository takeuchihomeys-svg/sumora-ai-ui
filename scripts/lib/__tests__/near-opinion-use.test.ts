// scripts/lib/__tests__/near-opinion-use.test.ts — 入口の意見の「使う」の数え（台帳 #1832・2026-12-30 作業員W1）
// 実行: npx tsx scripts/lib/__tests__/near-opinion-use.test.ts（リポジトリの根から）・値は全部作り物
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nearOpinionUseLine, nearOpinionUseOf, type NearUseTurn } from "../near-opinion-use";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const ROOT = join(__dirname, "../../..");
const T = (op: NearUseTurn["op"], brain: NearUseTurn["brain"], staff: NearUseTurn["staff"]): NearUseTurn => ({ op, brain, staff });

// ① 数え: ①と同じ一手／違う一手 × スタッフと同じ／外れ・ブレインの答えなしは分母の外
{
  const turns = [
    T("返信", "返信", "返信"), T("返信", "返信", "返信"), // ①に従って当たった 2
    T("AIX", "AIX", "返信"), // ①に従って外した（意見が誤らせた）1
    T("返信", "AIX", "AIX"), // ①と違って当たった 1
    T("返信", "AIX", "返信"), T("AIX", "返信", "AIX"), // ①と違って外した（①は当たっていた）2
    T("返信", null, "返信"), // ブレインの答えなし 1
  ];
  const u = nearOpinionUseOf(turns);
  ok(u.n === 7 && u.noBrain === 1, "番 7・答えなし 1");
  ok(u.follow === 3 && u.followHit === 2 && u.followMiss === 1, "①と同じ一手 3（当たり 2・外れ 1）");
  ok(u.differ === 3 && u.differHit === 1 && u.differMiss === 2, "①と違う一手 3（当たり 1・外れ 2）");
  ok(u.follow + u.differ + u.noBrain === u.n, "どの番もどれか1つ");
  // 2つの粒: ①に従って外した番は①も外れ・①と違って外した番は①が当たり
  for (const t of turns) {
    if (!t.brain || t.brain === t.staff) continue;
    ok(t.brain === t.op ? t.op !== t.staff : t.op === t.staff, "外れの番は①の当たり外れで2つに分かれる");
  }
  const line = nearOpinionUseLine(u);
  ok(line !== null && line.includes("①と同じ一手 3/6（50%）") && line.includes("外れ 1（①に従って外した＝意見が誤らせた）") && line.includes("外れ 2（①は当たっていた＝意見を使わずに外した）") && line.includes("ブレインの答えなし 1"), "1行の形");
  ok(!line!.includes("undefined") && !line!.includes("NaN"), "1行に空の値が出ない");
}

// ② 番が無い時は行を出さない（今の出力を1字も変えない）・答えなしだけの時
{
  ok(nearOpinionUseLine(nearOpinionUseOf([])) === null, "番 0 は null");
  const only = nearOpinionUseOf([T("返信", null, "返信")]);
  const l = nearOpinionUseLine(only);
  ok(l !== null && l.includes("①と同じ一手 0/0（-）") && l.includes("ブレインの答えなし 1"), "答えなしだけの時も割合が壊れない");
  ok(!nearOpinionUseLine(nearOpinionUseOf([T("返信", "返信", "返信")]))!.includes("答えなし"), "答えなしが 0 なら書かない");
}

// ③ 源: 台本は上位2つの番の枝で集め、上位2つの行のすぐ後に1行だけ出す（上位2つの番が無い日は今と同じ）
{
  const src = readFileSync(join(ROOT, "scripts/audit-near-opinion-daily.ts"), "utf8").replace(/\r\n/g, "\n");
  const t2 = src.indexOf("if (op && isTop2Digest(nop)) {");
  const push = src.indexOf("useTurns.push({ op, brain, staff });");
  const elseOp = src.indexOf("} else if (op) {");
  ok(t2 > 0 && push > t2 && push < elseOp, "源: 「使う」の番は上位2つの枝の中だけで集める");
  const t2Line = src.indexOf("console.log(`  上位2つ（T2・NEAR_OPINION_TOP2）");
  const useLine = src.indexOf("nearOpinionUseLine(nearOpinionUseOf(useTurns))");
  const ifT2 = src.indexOf("if (c.t2) {");
  ok(ifT2 > 0 && t2Line > ifT2 && useLine > t2Line && useLine < src.indexOf("const badT2"), "源: 上位2つの行のすぐ後（if (c.t2) の中）に出す");
  ok((src.match(/useTurns\.push\(/g) ?? []).length === 1, "源: 集める所は1か所");
}

console.log(`near-opinion-use: ok ${n}`);
