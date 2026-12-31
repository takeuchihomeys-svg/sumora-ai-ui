// app/lib/__tests__/client-stages-read-kind.test.ts — 画面で段を読む名簿（CLIENT_STAGE_SWITCHES）の読み口（会話つき／会話なし）を
//   app の下のコードと突き合わせ、会話なしに読む名は段上げの関所が yuma・pct を断ることを確かめる（12/30 統括役・台帳 #2112・LLM 0・DB 0）
// 実行: npx tsx app/lib/__tests__/client-stages-read-kind.test.ts
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { CLIENT_GLOBAL_ONLY_SWITCHES, CLIENT_STAGE_SWITCHES, clientGlobalOnlyStageRefusal } from "../client-stages";
import { stageUpHold } from "../../../scripts/lib/stage-up-candidates-load";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 400) : String(e)}`); } };

const ROOT = join(__dirname, "..", "..", "..");
function walk(dir: string, out: string[]): string[] {
  for (const f of readdirSync(dir)) {
    if (f === "node_modules" || f === "__tests__" || f.startsWith(".")) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(f)) out.push(p);
  }
  return out;
}
/** 読み口の種類（会話なし stagedOnGlobal／会話つき clientStagedOnFor）ごとの名前。定数（export const X = "NAME"）は名前に戻す */
function readKinds(srcs: ReadonlyArray<string>): { global: Set<string>; conv: Set<string> } {
  const constOf = new Map<string, string>();
  for (const s of srcs) for (const m of s.matchAll(/export const ([A-Z0-9_]+)\s*=\s*"([A-Z0-9_]+)"/g)) constOf.set(m[1], m[2]);
  const nameOf = (tok: string) => (tok.startsWith('"') ? tok.slice(1, -1) : constOf.get(tok) ?? tok);
  const global = new Set<string>(), conv = new Set<string>();
  for (const s of srcs) {
    for (const m of s.matchAll(/stagedOnGlobal\(\s*("[A-Z0-9_]+"|[A-Z0-9_]+)/g)) global.add(nameOf(m[1]));
    for (const m of s.matchAll(/clientStagedOnFor\(\s*("[A-Z0-9_]+"|[A-Z0-9_]+)/g)) conv.add(nameOf(m[1]));
  }
  return { global, conv };
}

const srcs = walk(join(ROOT, "app"), []).map((p) => readFileSync(p, "utf8"));
const kinds = readKinds(srcs);
const sorted = (xs: Iterable<string>) => [...xs].sort();

t("読み口の数え方の自己点検: 文字の名・定数の名・会話つきを分ける（悪い入力を見落とさない）", () => {
  const k = readKinds([
    'export const FOO_SWITCH = "FOO_ONE";\nconst a = stagedOnGlobal(FOO_SWITCH, env);',
    'const b = stagedOnGlobal("BAR_TWO", env); const c = clientStagedOnFor("BAZ_THREE", cid, env); const d = stagedOnGlobal(name, env);',
  ]);
  assert.deepEqual(sorted(k.global), ["BAR_TWO", "FOO_ONE"], "定数の名も戻す・小文字の変数は数えない");
  assert.deepEqual(sorted(k.conv), ["BAZ_THREE"]);
});
t("会話なしの名簿は画面で段を読む名簿の中だけ", () => {
  for (const n of CLIENT_GLOBAL_ONLY_SWITCHES) assert.ok(CLIENT_STAGE_SWITCHES.includes(n), n);
});
t("名簿の名は app のどこかで段として読まれている（読まれない名は名簿に残さない）", () => {
  for (const n of CLIENT_STAGE_SWITCHES) assert.ok(kinds.global.has(n) || kinds.conv.has(n), `${n} が stagedOnGlobal にも clientStagedOnFor にも無い`);
});
t("会話なしに読む名＝CLIENT_GLOBAL_ONLY_SWITCHES（会話つきの口に移したら名簿から外す・新しく会話なしで読んだら名簿に足す）", () => {
  assert.deepEqual(sorted(CLIENT_STAGE_SWITCHES.filter((n) => kinds.global.has(n))), sorted(CLIENT_GLOBAL_ONLY_SWITCHES));
});
t("関所の理由: 会話なしの名だけ（会話つきの名・名簿の外は null）", () => {
  for (const n of CLIENT_GLOBAL_ONLY_SWITCHES) assert.match(clientGlobalOnlyStageRefusal(n) ?? "", /会話なし/, n);
  assert.equal(clientGlobalOnlyStageRefusal("PICKER_SUGGEST_PROMISE"), null);
  assert.equal(clientGlobalOnlyStageRefusal("CHECK_RESULT_AIX_OFFER"), null);
  assert.equal(clientGlobalOnlyStageRefusal("NOT_IN_ROSTER"), null);
});
t("段上げの関所（stageUpHold）: 会話なしに読む名は yuma・pct を断る・会話つきの名はこの訳では断らない", () => {
  const hold = stageUpHold([{ switch_name: "AIX_CHOICE_SENDBACK_PRESELECT", stage: "pct:10" }, { switch_name: "AIX_PICKER_MOVE_1219", stage: "yuma" }, { switch_name: "PICKER_SUGGEST_PROMISE", stage: "yuma" }], join(ROOT, "__no_such_dir__"));
  assert.match(hold.get("AIX_CHOICE_SENDBACK_PRESELECT") ?? "", /会話なし/);
  assert.match(hold.get("AIX_PICKER_MOVE_1219") ?? "", /会話なし/);
  assert.ok(!/会話なし/.test(hold.get("PICKER_SUGGEST_PROMISE") ?? ""));
});

console.log(`client-stages-read-kind: ${pass} ok / ${fail} NG`);
if (fail) process.exit(1);
