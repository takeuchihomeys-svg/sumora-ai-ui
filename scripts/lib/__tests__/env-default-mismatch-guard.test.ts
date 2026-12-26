// scripts/lib/__tests__/env-default-mismatch-guard.test.ts — app/lib 全体で、同じ env を逆の既定で読む所が増えたら止める（#598・2026-12-27 作業員W1）
//   実行: npx tsx scripts/lib/__tests__/env-default-mismatch-guard.test.ts（LLM・DB なし・ファイルを読むだけ）
//   根本の点検の③（統括役 12/27 7時台）: ACK_AFTER_PROMISE_REPLY を override-demote は !off、ack-exhausted-reply は === "on" で読み、
//   env の無い本番で退役した決定 C の1文と 10/21 A2 の1文が同じ行に並んだ。同じ型は名簿（理由と台帳の行）に無い限り落とす。
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { envReadsOf, mismatchesOf, sameLineStagedClashesOf, valueHelpersOf, importsOf, type EnvRead, type Polarity } from "../env-default-reads";

let ok = 0, ng = 0;
const t = (name: string, c: boolean, why = "") => { if (c) { ok++; console.log(`  ok  ${name}`); } else { ng++; console.log(`  NG  ${name}${why ? ` — ${why}` : ""}`); } };

/** 今ある物（理由と台帳の行）。直したら外す。増やす時は理由を書く */
const KNOWN: Record<string, string> = {
  ACK_AFTER_PROMISE_REPLY: "#598 b（STAFF_PROMISE_C_NOTE_FOLLOW・既定 off）。on にして !off の読みを消したら外す",
  TARGET_SUMOWARI: "brain-attention-server の口 g（既定 off）と控え flagOn（既定 on）が同じ行で逆。直したら外す",
};

const repo = join(__dirname, "..", "..", "..");
const walk = (d: string, o: string[] = []): string[] => { for (const n of readdirSync(d)) { const p = join(d, n); const s = statSync(p); if (s.isDirectory()) { if (n !== "__tests__" && n !== "node_modules") walk(p, o); } else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n)) o.push(p); } return o; };
const files = walk(join(repo, "app", "lib"));
const srcs = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));
const exported = new Map<string, Map<string, Polarity>>();
for (const [f, src] of srcs) { const vh = valueHelpersOf(src, true); if (vh.size) exported.set(f.replace(/\\/g, "/").replace(/^.*\//, "").replace(/\.tsx?$/, ""), vh); }
const reads: EnvRead[] = [];
for (const [f, src] of srcs) {
  const imported = new Map<string, Polarity>();
  for (const im of importsOf(src)) { const p = exported.get(im.mod)?.get(im.orig); if (p) imported.set(im.local, p); }
  reads.push(...envReadsOf(src, relative(repo, f).replace(/\\/g, "/"), imported));
}
t(`app/lib を読めた（${files.length} ファイル・env の読み ${reads.length}）`, files.length > 500 && reads.length > 500);
const cross = mismatchesOf(reads).map((m) => m.name);
const same = sameLineStagedClashesOf(reads).map((m) => m.name);
const fresh = [...new Set([...cross, ...same])].filter((n) => !KNOWN[n]);
t("別々のファイルで逆の既定・同じ行で段の表の口と控えが逆の既定は、名簿の外に無い", fresh.length === 0, fresh.join(", "));
const gone = Object.keys(KNOWN).filter((n) => !cross.includes(n) && !same.includes(n));
t("名簿の物がまだ残っている（直したら名簿から外す＝名簿を古くしない）", gone.length === 0, gone.join(", "));

console.log(`\n${ok} ok / ${ng} NG`);
if (ng) process.exit(1);
