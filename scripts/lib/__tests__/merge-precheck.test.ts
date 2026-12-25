// scripts/lib/__tests__/merge-precheck.test.ts — 合流の前の機械の門（scripts/lib/merge-precheck.ts・台帳 #1674 v1・記録だけ）
//   実行: npx tsx scripts/lib/__tests__/merge-precheck.test.ts
//   2026-12-25 作業員W2: 実物の形（12/18 の 709f1e263: 画面の部品 → brain-attention → aix-item-cleanup → mixed-promise-result → switch-stage → node:async_hooks で
//   Vercel のビルドが ERROR・12/25 の待ち 55本が頭 11・main と食い違う頭・並べると食い違う頭・合流の枝 tmp-merge-1225m）で、
//   取り込みの読み（型だけの import は辿らない）・道の読み・画面の束を辿る・merge-tree の読み・頭ごとの色と、git の読みが ref を動かさないことを見る
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  hazardKind, importsOf, resolveSpec, clientHazardsOf, parseMergeTree, parseDiffTree, parseCatBatch, readPrecheck, tipVerdict, precheckLines,
  treeReader, clientHazardsAtTree, type GitExec, type ParsedModule, type PrecheckTip,
} from "../merge-precheck";
import type { MergeWaitFact } from "../merge-wait";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const full = (p: string) => (p + "0".repeat(40)).slice(0, 40);
const Z = "0".repeat(40);

t("取り込みの種類: node: の形・node の組み込み・サーバーだけの物・外の包みは null", () => {
  assert.equal(hazardKind("node:async_hooks"), "node");
  assert.equal(hazardKind("node:crypto"), "node");
  assert.equal(hazardKind("fs"), "builtin");
  assert.equal(hazardKind("fs/promises"), "builtin");
  assert.equal(hazardKind("child_process"), "builtin");
  assert.equal(hazardKind("server-only"), "server");
  assert.equal(hazardKind("next/headers"), "server");
  for (const s of ["react", "next/navigation", "@supabase/supabase-js", "./x", "@/app/lib/x", "lucide-react"]) assert.equal(hazardKind(s), null, s);
});

t("取り込みの読み: 型だけ・型の位置でしか使わない・使わない import は辿らない（SWC と同じ）・値・副作用・再出力・import()・require は辿る", () => {
  const src = [
    "'use strict';",
    '"use client";',
    'import type { A } from "./types-only";',
    'import type { Dup } from "./type-dup";',
    'import { type B, type C } from "./inline-types";',
    'import { Stage } from "./switch-stage";',
    'import { stagedOnGlobal } from "./staged-global";',
    'import Def from "./def";',
    'import * as ns from "./ns";',
    'import "./side-effect";',
    'import { unused } from "./unused";',
    'import { Base } from "./base";',
    'import { Iface } from "./iface";',
    'import { Q } from "./typeof-only";',
    'import { Shorthand } from "./shorthand";',
    'import { name } from "./prop-only";',
    'import { other } from "./prop-assign-only";',
    'export { reexp } from "./reexp";',
    'export type { T1 } from "./reexp-type";',
    'export { type T2 } from "./reexp-inline-type";',
    'export * from "./star";',
    'const lazy = () => import("./lazy");',
    'const req = require("./req");',
    'type X = typeof import("./import-type");',
    'let s: Stage | null = null;',
    'let q: typeof Q;',
    'interface I2 extends Iface {}',
    'class K extends Base implements Iface {}',
    'const o = { Shorthand, other: 1 };',
    'const v = (globalThis as any).name;',
    'function g(Dup: number) { return Dup; }',
    'export function F() { stagedOnGlobal("x"); return <Def a={ns.x} />; }',
  ].join("\n");
  const m = importsOf("app/components/X.tsx", src);
  assert.equal(m.directive, "client");
  assert.deepEqual([...m.specs].sort(), ["./base", "./def", "./lazy", "./ns", "./reexp", "./req", "./shorthand", "./side-effect", "./staged-global", "./star"]);
  // 頭の決まりは先頭の文だけ（import の後の文字は決まりではない）・"use server"
  assert.equal(importsOf("a.ts", 'import x from "./x";\n"use client";\nx();').directive, null);
  assert.equal(importsOf("a.ts", '"use server";\nexport async function f() {}').directive, "server");
  // JS は型が無い＝使っていない import も残る
  assert.deepEqual(importsOf("a.js", 'import { u } from "./u";').specs, ["./u"]);
  assert.deepEqual(importsOf("a.ts", 'import { u } from "./u";').specs, []);
  // 12/18 の形: 値として呼ぶ名を import したら辿る
  assert.deepEqual(importsOf("app/lib/mixed-promise-result.ts", 'import { switchStage } from "./switch-stage";\nexport const on = () => switchStage("MIXED_PROMISE_RESULT_SPLIT");').specs, ["./switch-stage"]);
});

t("道の読み: @/ は倉庫の根・相対・拡張子・index・TS の .js・外・木の外・コードでない物", () => {
  const files = new Set(["app/lib/a.ts", "app/lib/b.tsx", "app/lib/dir/index.ts", "app/components/C.tsx", "app/lib/j.ts", "app/lib/data.json"]);
  const has = (p: string) => files.has(p);
  const from = "app/components/C.tsx";
  assert.equal(resolveSpec(from, "@/app/lib/a", has), "app/lib/a.ts");
  assert.equal(resolveSpec(from, "../lib/b", has), "app/lib/b.tsx");
  assert.equal(resolveSpec(from, "@/app/lib/dir", has), "app/lib/dir/index.ts");
  assert.equal(resolveSpec(from, "@/app/lib/dir/", has), "app/lib/dir/index.ts");
  assert.equal(resolveSpec(from, "./C", has), "app/components/C.tsx");
  assert.equal(resolveSpec(from, "@/app/lib/j.js", has), "app/lib/j.ts");
  assert.equal(resolveSpec(from, "./missing", has), null);
  assert.equal(resolveSpec(from, "react", has), null);
  assert.equal(resolveSpec(from, "../../../x", has), null);
  assert.equal(resolveSpec(from, "@/app/lib/data.json", has), null);
});

// 12/18 の実物の形の小さい木
const MODS: Record<string, ParsedModule> = {
  "app/customers/page.tsx": { directive: "client", specs: ["@/app/lib/brain-attention", "@/app/lib/actions", "react"] },
  "app/lib/brain-attention.ts": { directive: null, specs: ["./aix-item-cleanup"] },
  "app/lib/aix-item-cleanup.ts": { directive: null, specs: ["./mixed-promise-result"] },
  "app/lib/mixed-promise-result.ts": { directive: null, specs: ["./switch-stage"] },
  "app/lib/switch-stage.ts": { directive: null, specs: ["node:async_hooks", "./aix-item-cleanup"] },
  "app/lib/actions.ts": { directive: "server", specs: ["node:fs"] },
  "app/server/page.tsx": { directive: null, specs: ["node:fs", "@/app/lib/brain-attention"] },
  "app/other.tsx": { directive: "client", specs: ["fs/promises"] },
};
const modHas = (p: string) => p in MODS;

t("画面の束を辿る: \"use client\" の頭から波で辿り、サーバーの取り込みと頭からの道を出す・\"use server\" と server の頁の先は辿らない・輪で止まる", () => {
  const waves: string[][] = [];
  const load = (paths: string[]) => { waves.push(paths); return new Map(paths.filter((p) => p in MODS).map((p) => [p, MODS[p]] as const)); };
  const r = clientHazardsOf(modHas, ["app/customers/page.tsx", "app/server/page.tsx", "app/other.tsx", "app/customers/page.tsx"], load);
  assert.equal(r.roots, 2);
  assert.equal(r.truncated, false);
  assert.equal(r.reached, 7); // 頭2・brain-attention・aix-item-cleanup・mixed-promise-result・switch-stage・actions（届くが辿らない）
  assert.deepEqual(r.hazards.map((h) => [h.kind, h.spec, h.file]).sort(), [["builtin", "fs/promises", "app/other.tsx"], ["node", "node:async_hooks", "app/lib/switch-stage.ts"]]);
  assert.deepEqual(r.hazards.find((h) => h.spec === "node:async_hooks")?.via, ["app/customers/page.tsx", "app/lib/brain-attention.ts", "app/lib/aix-item-cleanup.ts", "app/lib/mixed-promise-result.ts", "app/lib/switch-stage.ts"]);
  assert.deepEqual(waves[0], ["app/customers/page.tsx", "app/server/page.tsx", "app/other.tsx"]); // 頭は1回で読む（重ねない）
  assert.ok(waves.length <= 6, `波 ${waves.length}`);
  const cut = clientHazardsOf(modHas, ["app/customers/page.tsx"], load, 3);
  assert.equal(cut.truncated, true);
  assert.equal(cut.reached, 3);
});

t("merge-tree・diff-tree・cat-file --batch の読み（終わりの番号・NUL・バイトの長さ）", () => {
  const tr = full("abc123");
  assert.deepEqual(parseMergeTree(0, `${tr}\0`), { state: "clean", tree: tr });
  assert.deepEqual(parseMergeTree(1, `${tr}\0scripts/a.ts\0app/b.ts\0scripts/a.ts\0`), { state: "conflict", files: ["scripts/a.ts", "app/b.ts"] });
  assert.deepEqual(parseMergeTree(128, ""), { state: "error" });
  assert.deepEqual(parseMergeTree(0, "fatal: no"), { state: "error" });
  assert.deepEqual(parseMergeTree(1, ""), { state: "error" });
  const o1 = full("1"), o2 = full("2"), o3 = full("3");
  assert.deepEqual(parseDiffTree(`:100644 100644 ${o1} ${o2} M\0app/a.ts\0:000000 100644 ${Z} ${o3} A\0app/b.ts\0:100644 000000 ${o1} ${Z} D\0app/c.ts\0:160000 160000 ${o1} ${o2} M\0sub\0`),
    [{ path: "app/a.ts", oid: o2 }, { path: "app/b.ts", oid: o3 }, { path: "app/c.ts", oid: null }, { path: "sub", oid: null }]);
  const b1 = "export const 名 = \"画面\";\n", b2 = "x";
  const buf = Buffer.concat([Buffer.from(`${o1} blob ${Buffer.byteLength(b1)}\n`), Buffer.from(b1), Buffer.from("\n"), Buffer.from(`${o2} missing\n`), Buffer.from(`${o3} blob 1\n${b2}\n`)]);
  const m = parseCatBatch(buf);
  assert.equal(m.get(o1), b1);
  assert.equal(m.has(o2), false);
  assert.equal(m.get(o3), b2);
});

// 偽物の git（12/25 の形: 待ちの頭 A〜F と合流の枝 Q）
const MAIN = full("6ca1fb62f"), MAIN_TREE = full("ee01");
const A = full("aaa000001"), B = full("bbb000002"), C = full("ccc000003"), D = full("ddd000004"), E = full("eee000005"), F = full("fff000006"), X = full("7c2bd73ad"), QH = full("6e56238d4");
const treeOf: Record<string, string> = { [A]: full("a1a1"), [C]: full("c1c1"), [D]: full("d1d1"), [E]: full("e1e1"), [F]: full("f1f1"), [QH]: full("9a9a") };
const virt = (tip: string) => full(`99${tip.slice(0, 6)}`);
const BL = { page: full("b1"), att0: full("b2"), att1: full("b3"), ss: full("b4"), sa: full("b5"), other: full("bd"), widget: full("bc") };
const BLOB_TEXT: Record<string, string> = {
  [BL.page]: '"use client";\nimport { attention } from "@/app/lib/brain-attention";\nexport default function P() { return attention(); }\n',
  [BL.att0]: "export const attention = () => 1;\n",
  [BL.att1]: 'import { cleanup } from "./switch-stage";\nexport const attention = () => cleanup();\n',
  [BL.ss]: 'import { AsyncLocalStorage } from "node:async_hooks";\nexport const cleanup = () => new AsyncLocalStorage();\n',
  [BL.sa]: "export const a = 1;\n",
  // main に今ある取り込み（基準・赤にしない）
  [BL.other]: '"use client";\nimport { readFileSync } from "fs";\nexport const r = () => readFileSync;\n',
  // D が足す新しい頭（"use client" の新しいファイル）
  [BL.widget]: '"use client";\nimport "node:fs";\nexport const w = 1;\n',
};
const LS_MAIN = [`100644 blob ${BL.page}\tapp/customers/page.tsx`, `100644 blob ${BL.att0}\tapp/lib/brain-attention.ts`, `100644 blob ${BL.ss}\tapp/lib/switch-stage.ts`, `100644 blob ${BL.sa}\tscripts/a.ts`, `100644 blob ${BL.other}\tapp/other.tsx`, `100644 blob ${full("b6")}\tpublic/logo.svg`].join("\0") + "\0";
const DIFF: Record<string, string> = {
  [full("a1a1")]: `:100644 100644 ${BL.sa} ${full("b7")} M\0scripts/a.ts\0`,
  [full("c1c1")]: `:100644 100644 ${BL.att0} ${BL.att1} M\0app/lib/brain-attention.ts\0`,
  [full("d1d1")]: `:000000 100644 ${Z} ${BL.widget} A\0app/new/widget.tsx\0:000000 100644 ${Z} ${full("b8")} A\0scripts/d.ts\0`,
  [full("e1e1")]: `:100644 100644 ${BL.sa} ${full("b9")} M\0scripts/a.ts\0`,
  [full("f1f1")]: `:000000 100644 ${Z} ${full("ba")} A\0scripts/f.ts\0`,
  [full("9a9a")]: `:000000 100644 ${Z} ${full("bb")} A\0scripts/d.ts\0`,
};
const fact: MergeWaitFact = {
  mainHead: "6ca1fb62f", reports: 9, inMain: 2, sameSubject: 0, absorbed: 0, wip: 0, missing: 0,
  declined: [{ sha: "7c2bd73ad", at: "2026-12-24T09:14:00.000Z" }],
  waiting: [
    { sha: "aaa000001", actor: "作業員W2", at: "2026-12-24T03:00:00.000Z" },
    { sha: "bbb000002", actor: "作業員W2", at: "2026-12-23T23:27:00.000Z" },
    { sha: "ccc000003", actor: "作業員W1", at: "2026-12-24T05:00:00.000Z" },
    { sha: "ddd000004", actor: "作業員W2", at: "2026-12-24T06:00:00.000Z" },
    { sha: "eee000005", actor: "作業員W2", at: "2026-12-24T07:00:00.000Z", queued: true },
    { sha: "fff000006", actor: "作業員W1", at: "2026-12-24T08:00:00.000Z" },
    { sha: "eeeeeeeee", actor: "作業員W2", at: "2026-12-24T09:00:00.000Z" },
  ],
};
type FakeOpt = { badHead?: boolean; pairErr?: boolean; noCommitTree?: boolean };
function fakeGit(o: FakeOpt = {}) {
  const calls: string[][] = [];
  const res = (s: string | Buffer, status = 0) => ({ status, out: Buffer.isBuffer(s) ? s : Buffer.from(s) });
  const exec: GitExec = (args, input) => {
    calls.push(args);
    const [cmd] = args;
    if (cmd === "rev-parse") return o.badHead ? res("", 128) : res(`${MAIN}\n${MAIN_TREE}\n`);
    if (cmd === "cat-file" && args[1] === "--batch-check") {
      const known: Record<string, string> = { aaa000001: A, bbb000002: B, ccc000003: C, ddd000004: D, eee000005: E, fff000006: F, "7c2bd73ad": X };
      return res(String(input).split("\n").filter(Boolean).map((s) => (known[s] ? `${known[s]} commit 250` : `${s} missing`)).join("\n") + "\n");
    }
    if (cmd === "cat-file" && args[1] === "--batch") {
      return res(Buffer.concat(String(input).split("\n").filter(Boolean).map((oid) => BLOB_TEXT[oid] != null
        ? Buffer.concat([Buffer.from(`${oid} blob ${Buffer.byteLength(BLOB_TEXT[oid])}\n`), Buffer.from(BLOB_TEXT[oid]), Buffer.from("\n")])
        : Buffer.from(`${oid} missing\n`))));
    }
    if (cmd === "ls-tree") return args.includes(MAIN_TREE) ? res(LS_MAIN) : res("", 128);
    if (cmd === "grep") return args.includes(MAIN_TREE) ? res(`${MAIN_TREE}:app/customers/page.tsx\0${MAIN_TREE}:app/other.tsx\0`) : res("", 1);
    if (cmd === "for-each-ref" && args.includes("--no-merged=origin/main")) return res(`${QH}\ttmp-merge-1225m\n`);
    if (cmd === "for-each-ref") return res(`${A}\tw2-a\n${A}\tw2-a-copy\n${QH}\ttmp-merge-1225m\n${F}\ttmp-merge-1225x\n${F}\tw1-f\n`);
    if (cmd === "merge-base") return res([A, B, C, D, E, F].join("\n") + "\n");
    if (cmd === "rev-list") {
      const tip = args[1];
      return res(tip === D ? `${D}\n${X}\n` : `${tip}\n`);
    }
    if (cmd === "merge-tree" && args.includes("origin/main")) {
      const tip = args[args.length - 1];
      if (tip === B) return res(`${full("b1b1")}\0scripts/check-improve-flow.ts\0scripts/lib/improve-flow-bottlenecks.ts\0`, 1);
      return res(`${treeOf[tip]}\0`);
    }
    if (cmd === "merge-tree") {
      const [a, b] = args.slice(-2);
      if (o.pairErr) return res("", 128);
      if ([a, b].sort().join() === [virt(A), virt(E)].sort().join()) return res(`${full("ae00")}\0scripts/a.ts\0`, 1);
      if ([a, b].sort().join() === [virt(D), virt(QH)].sort().join()) return res(`${full("ad00")}\0scripts/d.ts\0`, 1);
      return res(`${full("0c00")}\0`);
    }
    if (cmd === "diff-tree") return res(DIFF[args[args.length - 1]] ?? "");
    if (cmd === "commit-tree") {
      if (o.noCommitTree) return res("", 128);
      const head = args[args.indexOf("-p", args.indexOf("-p") + 1) + 1];
      return res(`${virt(head)}\n`);
    }
    return res("", 129);
  };
  return { exec, calls };
}

t("読み: 頭ごとに main との食い違い・入れない sha の混入・画面の束の新しい取り込み・並べた時の食い違い（main と合わせた仮のコミットどうし）", () => {
  const { exec, calls } = fakeGit();
  const p = readPrecheck(exec, fact);
  assert.ok(p);
  assert.equal(p.mainHead, "6ca1fb62f");
  assert.equal(p.waiting, 7);
  assert.deepEqual(p.unresolved, ["eeeeeeeee"]);
  assert.deepEqual(p.queues, [{ name: "tmp-merge-1225m", head: QH }]);
  assert.equal(p.mainRoots, 2);
  assert.deepEqual(p.mainHazards.map((h) => [h.file, h.spec, h.kind]), [["app/other.tsx", "fs", "builtin"]]);
  assert.equal(p.pairErrors, 0);
  const by = (x: string) => p.tips.find((tt) => tt.tip === x) as PrecheckTip;
  // 古い報告の順
  assert.deepEqual(p.tips.map((tt) => tt.tip), [B, A, C, D, E, F]);
  assert.equal(by(A).branch, "w2-a");
  assert.equal(by(C).branch, null);
  assert.deepEqual(by(B).main, { state: "conflict", files: ["scripts/check-improve-flow.ts", "scripts/lib/improve-flow-bottlenecks.ts"] });
  assert.equal(by(B).hazardChecked, false);
  assert.deepEqual(by(D).declinedInside, ["7c2bd73ad"]);
  assert.equal(by(D).ahead, 2);
  assert.deepEqual(by(C).hazards.map((h) => [h.spec, h.via]), [["node:async_hooks", ["app/customers/page.tsx", "app/lib/brain-attention.ts", "app/lib/switch-stage.ts"]]]);
  assert.equal(by(F).hazards.length, 0); // main に今ある fs（app/other.tsx）は数えない
  assert.deepEqual(by(D).hazards.map((h) => [h.spec, h.via]), [["node:fs", ["app/new/widget.tsx"]]]); // 頭が足した新しい "use client" のファイルも頭にする
  assert.deepEqual(by(D).pairs, [{ other: "tmp-merge-1225m", files: ["scripts/d.ts"] }]);
  assert.deepEqual(by(A).pairs, [{ other: E.slice(0, 9), files: ["scripts/a.ts"] }]);
  assert.deepEqual(by(E).pairs, [{ other: A.slice(0, 9), files: ["scripts/a.ts"] }]);
  assert.deepEqual(by(E).carries, [{ sha: "eee000005", actor: "作業員W2", at: "2026-12-24T07:00:00.000Z", queued: true }]);
  assert.deepEqual(p.tips.map((tt) => tipVerdict(tt).color), ["赤", "注意", "赤", "赤", "注意", "緑"]);
  // 並べる merge-tree は変わるファイルが重なる組だけ（A と E の1組）・仮のコミットは main と頭を親に
  const pairCalls = calls.filter((c) => c[0] === "merge-tree" && !c.includes("origin/main"));
  assert.equal(pairCalls.length, 2);
  assert.deepEqual(pairCalls.map((c) => c.slice(-2).sort().join()).sort(), [[virt(A), virt(E)].sort().join(), [virt(D), virt(QH)].sort().join()].sort());
  const ct = calls.filter((c) => c[0] === "commit-tree");
  assert.equal(ct.length, 6); // きれいな頭5つ（A・C・D・E・F）＋合流の枝1つ（main と食い違う B は作らない）
  for (const c of ct) { assert.equal(c[2], "-p"); assert.equal(c[3], MAIN); assert.equal(c[4], "-p"); }
  // ref を動かす・作業ツリーを触る git は呼ばない
  const allowed = new Set(["rev-parse", "cat-file", "ls-tree", "grep", "for-each-ref", "merge-base", "rev-list", "merge-tree", "diff-tree", "commit-tree"]);
  for (const c of calls) assert.ok(allowed.has(c[0]), c.join(" "));
  // 中身の読みは波ごとに1回・同じ物は2回読まない
  const batchOids = calls.filter((c) => c[0] === "cat-file" && c[1] === "--batch").length;
  assert.ok(batchOids <= 6, `cat-file --batch ${batchOids}`);
});

t("読み: origin/main が無い→null・並べた時の git の誤りと仮のコミットが作れない時は数える（食い違いに倒さない）", () => {
  assert.equal(readPrecheck(fakeGit({ badHead: true }).exec, fact), null);
  const pe = readPrecheck(fakeGit({ pairErr: true }).exec, fact);
  assert.ok(pe);
  assert.equal(pe.pairErrors, 2);
  assert.ok(pe.tips.every((tt) => tt.pairs.length === 0));
  const nc = readPrecheck(fakeGit({ noCommitTree: true }).exec, fact);
  assert.ok(nc);
  assert.equal(nc.pairErrors, 6);
  assert.match(precheckLines(nc)[0], /並べた時の git の誤り 6/);
});

t("頭ごとの色と行の文", () => {
  const { exec } = fakeGit();
  const p = readPrecheck(exec, fact);
  const lines = precheckLines(p);
  assert.equal(lines[0], '合流の前の門（#1674 v1・機械で読める門だけ・origin/main 6ca1fb62f）: 待ちの sha 7 → 合流の単位（頭）6: 緑 1・注意 2・赤 3・手元に無い 1・push 待ちの合流の枝 tmp-merge-1225m（画面の束: "use client" 2・辿った 3・main に今ある取り込み 1）・門の試験・limit-guard・tsc-remote はまだ見ていない（v2）');
  assert.equal(lines[1], "- 赤 bbb000002（枝の名なし・W2・待ち 1本・main より 1・一番古い報告 12-24 08:27）: main と食い違う 2（scripts/check-improve-flow.ts・scripts/lib/improve-flow-bottlenecks.ts）");
  assert.equal(lines[2], "- 注意 aaa000001（w2-a・W2・待ち 1本・main より 1・一番古い報告 12-24 12:00）: eee000005 と並べると食い違う 1（scripts/a.ts）");
  assert.equal(lines[3], "- 赤 ccc000003（枝の名なし・W1・待ち 1本・main より 1・一番古い報告 12-24 14:00）: 画面の束に新しく node:async_hooks（app/customers/page.tsx → app/lib/brain-attention.ts → app/lib/switch-stage.ts）");
  assert.equal(lines[4], "- 赤 ddd000004（枝の名なし・W2・待ち 1本・main より 2・一番古い報告 12-24 15:00）: 統括役が入れないと書いた sha を含む（7c2bd73ad）／画面の束に新しく node:fs（app/new/widget.tsx）／tmp-merge-1225m と並べると食い違う 1（scripts/d.ts）");
  assert.equal(lines[5], "- 注意 eee000005（枝の名なし・W2・待ち 1本（合流の枝 1）・main より 1・一番古い報告 12-24 16:00）: aaa000001 と並べると食い違う 1（scripts/a.ts）");
  assert.equal(lines[6], "- 緑 fff000006（w1-f・W1・待ち 1本・main より 1・一番古い報告 12-24 17:00）");
  assert.deepEqual(precheckLines(null), ["合流の前の門: 手元の git（origin/main）か work_log を読めなかった"]);
  const err: PrecheckTip = { tip: A, branch: null, carries: [], ahead: 0, declinedInside: [], main: { state: "error" }, files: [], hazards: [], hazardChecked: false, pairs: [] };
  assert.deepEqual(tipVerdict(err), { color: "赤", reasons: ["main と合わせる git が誤った"] });
  const uncut: PrecheckTip = { ...err, main: { state: "clean", tree: full("7") } };
  assert.deepEqual(tipVerdict(uncut), { color: "注意", reasons: ["画面の束を辿り切れなかった"] });
  assert.deepEqual(tipVerdict({ ...uncut, hazardChecked: true }), { color: "緑", reasons: [] });
});

t("1つの木の画面の束（clientHazardsAtTree・12/18 の確かめに使った読み）", () => {
  const { exec } = fakeGit();
  const r = clientHazardsAtTree(treeReader(exec), MAIN_TREE);
  assert.ok(r);
  assert.equal(r.roots, 2);
  assert.equal(r.hazards.length, 1);
  assert.equal(clientHazardsAtTree(treeReader(exec), full("nope")), null);
});

t("台本の形: git は読みと merge-tree・commit-tree だけ・DB に書かない・試験の行は \\r?\\n で割る", () => {
  const lib = readFileSync(join(__dirname, "..", "merge-precheck.ts"), "utf8").split(/\r?\n/);
  const subs = new Set<string>();
  for (const l of lib) for (const m of l.matchAll(/exec\(\[\s*"([a-z-]+)"/g)) subs.add(m[1]);
  assert.deepEqual([...subs].sort(), ["cat-file", "commit-tree", "diff-tree", "for-each-ref", "grep", "ls-tree", "merge-base", "merge-tree", "rev-list", "rev-parse"]);
  const cli = readFileSync(join(__dirname, "..", "..", "merge-precheck.ts"), "utf8");
  assert.equal(/\.(insert|update|upsert|delete)\(/.test(cli), false);
  assert.match(cli, /mergeWaitFacts\(sb, Date\.now\(\), \{ cwd \}\)/);
  assert.match(cli, /readPrecheck\(gitExecIn\(cwd\), f\)/);
});

console.log(`merge-precheck ok ${ok}`);
