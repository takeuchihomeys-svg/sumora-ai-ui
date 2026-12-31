// npx tsx app/lib/__tests__/rollout-bucket-key.test.ts
// 2026-12-26 作業員W2（台帳 #1640 ③・竹内さんの決め 7baf1335＝答え a1b6d7a5「まとめて上げる」・列の答え 333879a3「たしてよい」）:
//   段の表 rollout_overrides の振り分けの名 bucket_key を、本番の stageOn・画面の clientStagedOnFor・見張りの数え（near-opinion-reach・rollout-effect）が
//   同じ鍵で読むか。null・形の違う値・段が表から来ない時は今と同じ（"名前:会話"）か。列を名指ししない読み・migrate-schema の1文・画面の import の守り。
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { bucketOf, bucketNameOf, stageOn, type RolloutOverride } from "../rollout";
import { bundleKeyOf } from "../rollout-bundle";
import { CLIENT_STAGE_SWITCHES, clientStageBuckets, clientStagedOnFor, installClientStageBuckets, installClientStageLevels } from "../client-stages";
import { splitSql } from "../sql-split";
import { inStageGroup } from "../../../scripts/lib/near-opinion-reach";
import { replayNight, type EffTurn } from "../../../scripts/lib/rollout-effect";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const ROOT = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const cids = Array.from({ length: 3000 }, (_, i) => `c${i.toString(36)}-${(i * 7919).toString(16)}`);
const A = "BRAIN_TEST_ALPHA", B = "BRAIN_TEST_BETA", C = "BRAIN_TEST_GAMMA";
const KEY = bundleKeyOf([A, B, C])!;
ok(/^BUNDLE_3_[0-9A-F]{8}$/.test(KEY), "束の名の形");

// 1) 鍵の無い行（今ある 280行と同じ）: 今の振り分けと1つも変わらない
{
  const rows: RolloutOverride[] = [{ switch_name: A, stage: "pct:10" }, { switch_name: B, stage: "pct:10", bucket_key: null }];
  ok(cids.every((c) => stageOn(A, c, {}, rows) === (bucketOf(c, A) < 10)), "bucket_key 無し＝名前の鍵のまま（3000会話）");
  ok(cids.every((c) => stageOn(B, c, {}, rows) === (bucketOf(c, B) < 10)), "bucket_key null＝名前の鍵のまま");
  ok(bucketNameOf(A, {}, rows) === A && bucketNameOf(B, {}, rows) === B, "bucketNameOf は名前");
}
// 2) 束の名の行: 束の中は同じ会話で全部 on・1割前後・段が違えば 1割 ⊂ 5割
{
  const rows: RolloutOverride[] = [{ switch_name: A, stage: "pct:10", bucket_key: KEY }, { switch_name: B, stage: "pct:10", bucket_key: KEY }, { switch_name: C, stage: "pct:50", bucket_key: KEY }];
  const onA = cids.filter((c) => stageOn(A, c, {}, rows)), onB = new Set(cids.filter((c) => stageOn(B, c, {}, rows))), onC = new Set(cids.filter((c) => stageOn(C, c, {}, rows)));
  ok(onA.length === onB.size && onA.every((c) => onB.has(c)), "同じ段の束の名は同じ会話の組");
  ok(onA.length > 0.07 * cids.length && onA.length < 0.13 * cids.length, `1割前後（${onA.length}/${cids.length}）`);
  ok(onA.every((c) => onC.has(c)) && onC.size > 0.45 * cids.length && onC.size < 0.55 * cids.length, "1割 ⊂ 5割（同じ鍵の入れ子）");
  ok(cids.every((c) => stageOn(A, c, {}, rows) === (bucketOf(c, KEY) < 10)), "束の名の鍵＝bucketOf(会話, 束の名)");
  // 名前の鍵では束の中が全部 on になる会話はほぼ無い（束の名にする訳の確かめ）
  const both = cids.filter((c) => bucketOf(c, A) < 10 && bucketOf(c, B) < 10).length;
  ok(both < 0.03 * cids.length, `名前の鍵なら2本とも on は ${both}/${cids.length}（束の名なら ${onA.length}）`);
  ok(stageOn(A, "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7", {}, rows) === true, "試験の会話（YUMA）は鍵に依らず on のまま");
}
// 3) 悪い入力: 形の違う鍵・段が表から来ない・表の行を外した時は名前のまま
{
  for (const bad of ["bad key", "bundle_3_abc", "", "   ", "B", "X".repeat(81), "BUNDLE-3", "名前"]) {
    const rows: RolloutOverride[] = [{ switch_name: A, stage: "pct:10", bucket_key: bad }];
    ok(bucketNameOf(A, {}, rows) === A && cids.slice(0, 400).every((c) => stageOn(A, c, {}, rows) === (bucketOf(c, A) < 10)), `形の違う鍵「${bad.slice(0, 12)}」は名前に戻す`);
  }
  // 段が env から来た（表の行の段が読めない）: 表の行の鍵は使わない
  const weird: RolloutOverride[] = [{ switch_name: A, stage: "weird", bucket_key: KEY }];
  ok(bucketNameOf(A, { [`${A}_STAGE`]: "pct:10" }, weird) === A && cids.slice(0, 400).every((c) => stageOn(A, c, { [`${A}_STAGE`]: "pct:10" }, weird) === (bucketOf(c, A) < 10)), "行の段が読めず env の段の時は名前の鍵");
  // 表の行が無い（env だけ）
  ok(cids.slice(0, 400).every((c) => stageOn(A, c, { [`${A}_STAGE`]: "pct:10" }, []) === (bucketOf(c, A) < 10)), "表の行が無ければ名前の鍵");
  // 試験で表の行を外した（EXAM_STAGE_TABLE_DROP・本番では効かない）: 鍵も外す
  const prevNodeEnv = process.env.NODE_ENV;
  const dropEnv = { EXAM_STAGE_TABLE_DROP: A, [`${A}_STAGE`]: "pct:10" };
  const keyed: RolloutOverride[] = [{ switch_name: A, stage: "pct:50", bucket_key: KEY }];
  if ((prevNodeEnv ?? "") !== "production") ok(bucketNameOf(A, dropEnv, keyed) === A && cids.slice(0, 400).every((c) => stageOn(A, c, dropEnv, keyed) === (bucketOf(c, A) < 10)), "表の行を外した時は鍵も外す（env の段・名前の鍵）");
  // all・off は鍵に依らない
  ok(cids.slice(0, 200).every((c) => stageOn(A, c, {}, [{ switch_name: A, stage: "all", bucket_key: KEY }])) && cids.slice(0, 200).every((c) => !stageOn(A, c, {}, [{ switch_name: A, stage: "off", bucket_key: KEY }])), "all・off は鍵に依らない");
}
// 4) 画面: サーバーと同じ組（levels＋buckets を控える）・控えが無ければ名前の鍵
{
  const NAME = CLIENT_STAGE_SWITCHES.find((x) => x === "CHECK_RESULT_AIX_OFFER") ?? CLIENT_STAGE_SWITCHES[0];
  const rows: RolloutOverride[] = [{ switch_name: NAME, stage: "pct:10", bucket_key: KEY }];
  const out = clientStageBuckets(CLIENT_STAGE_SWITCHES, {}, rows);
  ok(out[NAME] === KEY && Object.keys(out).length === 1, "サーバーは名前と違う鍵の名だけ返す");
  ok(Object.keys(clientStageBuckets(CLIENT_STAGE_SWITCHES, {}, [{ switch_name: NAME, stage: "pct:10" }])).length === 0, "鍵の無い行は返さない");
  const g: Record<string, unknown> = {};
  ok(installClientStageLevels({ [NAME]: "pct:10" }, g as never) && installClientStageBuckets(out, g as never), "画面に段の文字と振り分けの名を控えた");
  ok(cids.slice(0, 800).every((c) => clientStagedOnFor(NAME, c, {}, g as never) === stageOn(NAME, c, {}, rows)), "画面の答え＝サーバーの stageOn（束の名の鍵）");
  const g2: Record<string, unknown> = {};
  installClientStageLevels({ [NAME]: "pct:10" }, g2 as never);
  ok(cids.slice(0, 800).every((c) => clientStagedOnFor(NAME, c, {}, g2 as never) === (bucketOf(c, NAME) < 10)), "振り分けの名の控えが無ければ名前の鍵（今と同じ）");
  ok(!installClientStageBuckets({ [NAME]: "bad key" }, {} as never) && !installClientStageBuckets({ OTHER_SWITCH: KEY }, {} as never), "形の違う鍵・名簿の外は控えない");
  ok(!installClientStageBuckets({ [NAME]: KEY }, { __switchStagedOn: () => true } as never), "サーバー（本物の口）では控えない");
}
// 5) 見張りの数え: 近い番の意見の届き（inStageGroup）・影の判定（replayNight）も同じ鍵で on/off を分ける
{
  const rows: RolloutOverride[] = [{ switch_name: A, stage: "pct:10", bucket_key: KEY }];
  ok(cids.slice(0, 1000).every((c) => inStageGroup(A, { kind: "pct", pct: 10 }, c, KEY) === stageOn(A, c, {}, rows)), "inStageGroup＝stageOn（束の名）");
  ok(cids.slice(0, 1000).every((c) => inStageGroup(A, { kind: "pct", pct: 10 }, c) === (bucketOf(c, A) < 10)), "inStageGroup の鍵なし＝名前の鍵（今と同じ）");
  ok(cids.slice(0, 1000).every((c) => inStageGroup(A, { kind: "pct", pct: 10 }, c, "bad key") === (bucketOf(c, A) < 10)), "inStageGroup の形の違う鍵＝名前の鍵");
  const night = Date.parse("2026-12-26T13:00:00Z");
  const turns: EffTurn[] = cids.slice(0, 1200).map((c, i) => ({ conversationId: c, at: new Date(night - 86_400_000 + i * 1000).toISOString(), verdict: "match", sceneKey: null, writer: null, decisionId: null, marks: new Set<string>() }));
  const since = new Date(night - 3 * 86_400_000).toISOString();
  const keyedRow = replayNight(turns, [{ switch_name: A, stage: "pct:10", bucket_key: KEY, updated_at: since }], night, () => null).find((r) => r.name === A);
  const plainRow = replayNight(turns, [{ switch_name: A, stage: "pct:10", updated_at: since }], night, () => null).find((r) => r.name === A);
  const wantKeyed = turns.filter((t) => stageOn(A, t.conversationId, {}, rows)).length, wantPlain = turns.filter((t) => bucketOf(t.conversationId, A) < 10).length;
  ok(!!keyedRow && keyedRow.all.on.n === wantKeyed && keyedRow.all.off.n === turns.length - wantKeyed, `影の判定の on の組＝束の名の組（${keyedRow?.all.on.n}/${wantKeyed}）`);
  ok(!!plainRow && plainRow.all.on.n === wantPlain, "鍵の無い行は名前の組（今と同じ）");
}
// 6) 入れ物: 列を名指ししない読み・migrate-schema の1文（注釈だけの文を作らない）
{
  const ro = read("app/lib/rollout.ts");
  ok(/from\("rollout_overrides"\)\.select\("\*"\)/.test(ro) && !/from\("rollout_overrides"\)\.select\("switch_name/.test(ro), "rollout.ts の表の読みは列を名指ししない（列の無い表でも読みが落ちない）");
  for (const f of ["scripts/lib/prod-stages.ts", "scripts/audit-near-opinion-daily.ts", "scripts/rollout-effect-report.ts"]) ok(/from\("rollout_overrides"\)\.select\("\*"\)/.test(read(f)), `${f} も同じ鍵を読む`);
  const sql = read("app/api/migrate-schema/route.ts");
  const stmts = splitSql(sql.slice(sql.indexOf("const SQL = `") + 13, sql.indexOf("`;", sql.indexOf("const SQL = `"))));
  const mine = stmts.filter((s) => /bucket_key/.test(s));
  ok(mine.length === 1 && /ALTER TABLE rollout_overrides ADD COLUMN IF NOT EXISTS bucket_key TEXT;\s*$/.test(mine[0]), "migrate-schema に1文だけ（ALTER の文の中に注釈）");
  const commentOnly = (s: string) => s.split("\n").every((l) => !l.trim() || l.trim().startsWith("--"));
  ok(!stmts.some((s) => /rollout_overrides|bucket_key/.test(s) && commentOnly(s)), "この表の注釈だけの文が無い（注釈の行を文の終わりの記号で終えない）");
  ok(commentOnly("-- a\n--   戻す: DROP X;") && splitSql("-- a\n--   戻す: DROP X;\nSELECT 1;").length === 2, "自己点検: 注釈の行が ; で終わると注釈だけの文ができる（だから書かない）");
  ok(stmts.findIndex((s) => /CREATE TABLE IF NOT EXISTS rollout_overrides/.test(s)) < stmts.findIndex((s) => /bucket_key TEXT;/.test(s)), "表を作る文より後");
  ok(read("app/api/client-stages/route.ts").includes("buckets: clientStageBuckets("), "route が振り分けの名を返す");
  ok(read("app/lib/client-stages.ts").includes("installClientStageBuckets(j?.buckets ?? {})"), "画面が受け取って控える");
}
// 7) 画面の束ね: client-stages から辿れる import に switch-stage・node: が無い（12/18 のビルド落ちの型）。悪い入力を止める自己点検つき
{
  const RX = /(?:import|export)[^'"`;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
  const bad = (spec: string) => /(^|\/)switch-stage$/.test(spec) || spec.startsWith("node:") || ["fs", "path", "child_process", "os", "crypto"].includes(spec);
  const walk = (start: string, srcOf: (f: string) => string | null) => {
    const seen = new Set<string>(), hits: string[] = [], stack = [start];
    while (stack.length) {
      const f = stack.pop()!;
      if (seen.has(f)) continue; seen.add(f);
      const s = srcOf(f); if (s == null) continue;
      for (const m of s.matchAll(RX)) {
        const spec = m[1] || m[2];
        if (bad(spec)) hits.push(`${f} → ${spec}`);
        if (spec.startsWith(".")) stack.push(resolve(dirname(f), spec));
      }
    }
    return { seen: seen.size, hits };
  };
  const srcOf = (f: string) => { for (const ext of [".ts", ".tsx", "/index.ts"]) if (existsSync(f + ext)) return readFileSync(f + ext, "utf8"); return existsSync(f) && /\.(ts|tsx)$/.test(f) ? readFileSync(f, "utf8") : null; };
  const r = walk(join(ROOT, "app", "lib", "client-stages"), srcOf);
  ok(r.seen >= 4 && r.hits.length === 0, `client-stages から辿れる ${r.seen} ファイルに switch-stage・node: が無い（${r.hits.join("・") || "なし"}）`);
  // 自己点検: 悪い import を入れた偽の木は止める
  const fake: Record<string, string> = { "/x/a": `import { b } from "./b";`, "/x/b": `import { s } from "./switch-stage";\nimport fs from "node:fs";`, "/x/switch-stage": "" };
  const rf = walk("/x/a", (f) => fake[f.replace(/\\/g, "/").replace(/^[A-Za-z]:/, "")] ?? null);
  ok(rf.hits.length === 2, `偽の木の悪い import を2つ止める（${rf.hits.length}）`);
}

console.log(`rollout-bucket-key: ${n} OK`);
