// scripts/lib/__tests__/full-record-solve-screen.test.ts — 全部の記録の物差しを作る時の審査の事情の外し（台帳 #1835 (i)）。作り物の問題だけ・LLM 0・DB 0
//   2026-12-31 作業員W2（#2097・竹内さんの答え 2415b490）: 本の道は回全体が OpenAI の回だけ外さない（DeepSeek の回は外す）・写す比べの回は写す元によらず外す
//   実行: npx tsx scripts/lib/__tests__/full-record-solve-screen.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SOLVE_SCREEN_REASON_HEAD, solveScreenFilterOf, solveScreenLineOf, solveScreeningSkipOf, type SolveScreenIn } from "../full-record-solve-screen";
import { ledgerNetHits, materialNetHits } from "../exam-net-gate";
import { screeningSignalOfMaterial } from "../../../app/lib/screening-static-texts";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };

/** 作り物の網: 「★網」を含む文だけ当たる（区分と語を分けて、訳に語が出ないかも見る） */
const fake = (x: string) => (x.includes("★網") ? { category: "試しの区分", word: "★網の語" } as never : null);
const msg = (s: "customer" | "staff", text: string) => ({ s, t: text, aix: false, ago: 5 });
const P = (o: Partial<SolveScreenIn> & { id?: string } = {}): SolveScreenIn => ({ id: o.id ?? "fr-261229-001", context: o.context ?? [msg("customer", "こんにちは"), msg("staff", "ご連絡ありがとうございます")], customer: o.customer ?? "よろしくお願いします", pc: o.pc ?? { desired_area: "北区", preferences: "南向き" }, ledger: o.ledger ?? { sent_facts: [{ row: { fact: "家賃 7万円" } }] } });

console.log("作る時の外し（solveScreeningSkipOf）");
t("当たらない問題は null", () => assert.equal(solveScreeningSkipOf(P(), fake), null));
t("場面のスタッフの文でも外す（試験の網は両方の送り手の文を見る）", () => assert.equal(solveScreeningSkipOf(P({ context: [msg("staff", "審査について★網")] }), fake), `${SOLVE_SCREEN_REASON_HEAD}（場面・試しの区分）`));
t("お客様の今の文で外す＝場面", () => assert.equal(solveScreeningSkipOf(P({ customer: "実は★網です" }), fake), "審査の事情（場面・試しの区分）"));
t("条件の欄の奥の文で外す＝条件の欄", () => assert.equal(solveScreeningSkipOf(P({ pc: { preferences: ["静か", { memo: "★網" }] } }), fake), "審査の事情（条件の欄・試しの区分）"));
t("写す台帳の行の奥の文で外す＝台帳", () => assert.equal(solveScreeningSkipOf(P({ ledger: { sent_facts: [{ row: { facts: { k: ["x", "★網"] } } }] } }), fake), "審査の事情（台帳・試しの区分）"));
t("順は 場面 → 条件の欄 → 台帳", () => {
  const all = { customer: "★網", pc: { a: "★網" }, ledger: { t1: [{ row: { a: "★網" } }] } };
  assert.equal(solveScreeningSkipOf(P(all), fake), "審査の事情（場面・試しの区分）");
  assert.equal(solveScreeningSkipOf(P({ pc: all.pc, ledger: all.ledger }), fake), "審査の事情（条件の欄・試しの区分）");
});
t("訳に当たった語（本文）を出さない＝区分だけ", () => { const r = String(solveScreeningSkipOf(P({ customer: "★網" }), fake)); assert.ok(!r.includes("★網の語"), r); });
t("空・null の欄でも落ちない（当たらない）", () => assert.equal(solveScreeningSkipOf({ id: "x", context: [null, { t: null }], customer: null, pc: null, ledger: { a: null, b: [null, { row: null }] } }, fake), null));
t("渡した網の口を使う（既定の網に替えない）", () => assert.equal(solveScreeningSkipOf(P({ customer: "自己破産" }), () => null), null));

console.log("本番の網の口（screeningSignalOfMaterial）");
t("お客様の通の借金の語＝場面・借金・滞納・信用", () => assert.equal(solveScreeningSkipOf(P({ customer: "以前に自己破産をしていて" }), screeningSignalOfMaterial), "審査の事情（場面・借金・滞納・信用）"));
t("台帳の行の夜の仕事の語＝台帳・職業", () => assert.equal(solveScreeningSkipOf(P({ ledger: { sent_facts: [{ row: { fact: "お客様は夜職とのこと" } }] } }), screeningSignalOfMaterial), "審査の事情（台帳・職業（夜の仕事・無職 等））"));
t("物件の条件の言い方（外国籍可）は網が消してから見る＝外さない", () => assert.equal(solveScreeningSkipOf(P({ pc: { preferences: "外国籍可" } }), screeningSignalOfMaterial), null));
t("URL の中の字では外さない", () => assert.equal(solveScreeningSkipOf(P({ context: [msg("staff", "https://example.com/hasan/kokuseki")] }), screeningSignalOfMaterial), null));

console.log("台帳の行の網（ledgerNetHits）");
t("奥の文で当たる・id と区分だけ（where は付けない）", () => {
  const h = ledgerNetHits([{ id: "a", ledger: { t: [{ row: { x: { y: ["★網"] } } }] } }], fake);
  assert.deepEqual(h, [{ id: "a", category: "試しの区分" }]);
});
t("当たった後に当たらない文が続いても当たりのまま", () => assert.equal(ledgerNetHits([{ id: "a", ledger: { t: [{ row: { a: "★網", b: "ふつう", c: "ふつう" } }, { row: { d: "ふつう" } }], u: [{ row: { e: "ふつう" } }] } }], fake).length, 1));
t("当たる問題だけを順に", () => assert.deepEqual(ledgerNetHits([{ id: "a", ledger: null }, { id: "b", ledger: { t: [{ row: { a: "★網" } }] } }, { id: "c" }, { id: "d", ledger: { t: [{ row: { a: "x" } }, { row: { b: "★網" } }] } }], fake).map((x) => x.id), ["b", "d"]));
t("積む前の関所の数え（materialNetHits）には台帳を入れていない", () => assert.deepEqual(materialNetHits([P({ ledger: { t: [{ row: { a: "★網" } }] } }) as never], { history: null, signal: fake }), []));

console.log("写す比べの回（solveScreenFilterOf）");
t("当たる問題と番の表の行を同じ id で外す・順は保つ", () => {
  const ps = [P({ id: "a" }), P({ id: "b", customer: "★網" }), P({ id: "c" })];
  const items = [{ id: "c", k: 1 }, { id: "b", k: 2 }, { id: "a", k: 3 }, { id: "z", k: 4 }];
  const r = solveScreenFilterOf(ps, items, fake);
  assert.deepEqual(r.problems.map((p) => p.id), ["a", "c"]);
  assert.deepEqual(r.items.map((x) => x.id), ["c", "a", "z"]);
  assert.deepEqual(r.skipped, ["審査の事情（場面・試しの区分）"]);
});
t("当たらなければそのまま（写しを変えない）", () => { const ps = [P({ id: "a" })], it = [{ id: "a" }]; const r = solveScreenFilterOf(ps, it, fake); assert.deepEqual([r.problems.length, r.items.length, r.skipped.length], [1, 1, 0]); });

console.log("外した数の1行（solveScreenLineOf）");
t("どこごとに数える・ほかの訳は数えない", () => {
  const l = solveScreenLineOf(["申込の門", "審査の事情（場面・借金・滞納・信用）", "審査の事情（台帳・国籍・在留）", "審査の事情（場面・国籍・在留）", "伏せた後に個人の値が残る", "審査の事情の門"]);
  assert.match(l, /^審査の事情で外した 3（場面 2・台帳 1）＝DeepSeek の回は作る所でも写す比べの回でも外す/);
  assert.match(l, /申込以降は作る所の門/);
});
t("0 の時も出す（黙って外さない）", () => assert.match(solveScreenLineOf(["申込の門"]), /^審査の事情で外した 0＝/));
t("回全体が OpenAI の回は「作る所では外さない」と書く（#2097）・既定は DeepSeek の回・古い言い方（両方で外す）は残さない", () => {
  const o = solveScreenLineOf(["審査の事情（場面・借金・滞納・信用）", "申込の門"], "openai");
  assert.match(o, /^審査の事情で外した 1（場面 1）＝回全体が OpenAI の回は作る所では外さない（竹内さんの答え 2415b490・台帳 #2097・写す比べの回は写す元によらず外す）・申込以降は作る所の門/);
  assert.equal(solveScreenLineOf(["申込の門"]), solveScreenLineOf(["申込の門"], "deepseek"));
  for (const x of [o, solveScreenLineOf([]), solveScreenLineOf([], "openai")]) assert.ok(!/DeepSeek の回も OpenAI の回も同じ所で外す/.test(x), x);
});

console.log("作る台本の配線（scripts/full-record-solve-build.ts）");
const SRC = readFileSync(join(__dirname, "..", "..", "full-record-solve-build.ts"), "utf8").replace(/\r\n/g, "\n");
function why(src: string): string | null {
  if (!src.includes(`import { solveScreenFilterOf, solveScreenLineOf, solveScreeningSkipOf, type SolveScreenIn } from "./lib/full-record-solve-screen";`)) return "外しの部品を読んでいない";
  const sig = src.indexOf(`const { screeningSignalOfMaterial } = await import("../app/lib/screening-static-texts");`);
  const cp = src.indexOf("  if (copyFrom) {\n");
  if (sig < 0 || cp < 0 || sig > cp) return "網の口を両方の道の前で読んでいない";
  const els = src.indexOf("\n  } else {\n", cp);
  const cItems = src.indexOf("items = src.run.items.filter((x) => pick.has(x.id));", cp);
  const cF = src.indexOf("const sf = solveScreenFilterOf(problems as SolveScreenIn[], items, screeningSignalOfMaterial);", cp);
  if (cF < 0 || els < 0 || !(cItems >= 0 && cItems < cF && cF < els)) return "写す道で外していない（写す問題を選んだ後・本の道の前）";
  if (!src.slice(cF, els).includes("problems = sf.problems; items = sf.items; skipped.push(...sf.skipped);")) return "写す道の外しが問題・番の表・作れなかったの3つに届いていない";
  const loop = src.indexOf("for (let i = 0; i < picks.length; i++) {", els);
  const strCheck = src.indexOf(`if (typeof b === "string")`, loop);
  const gCall = "solveScreeningSkipOf(b as SolveScreenIn, screeningSignalOfMaterial);";
  const g = src.indexOf("const screen = ", loop);
  const gEnd = g < 0 ? -1 : src.indexOf("\n", g);
  const pii = src.indexOf("problemPiiLeft(b as never", loop);
  const push = src.indexOf("problems.push(b);", loop);
  if (g < 0 || !src.slice(g, gEnd).includes(gCall) || !(loop >= 0 && strCheck < g && g < pii && g < push)) return "本の道で作った後・個人の値の点検の前に外していない";
  if (!src.slice(g, pii).includes("if (screen) { skipped.push(screen); continue; }")) return "本の道で外した問題を作れなかったに数えていない";
  // 2026-12-31 #2097（竹内さんの答え 2415b490）: 本の道は回全体が OpenAI の回だけ外さない（DeepSeek の回は今まで通り外す）・送り先で分けるのはこの1行だけ
  if (!src.startsWith(`const screen = provider === "openai" ? null : ${gCall}`, g)) return "本の道の外しが「回全体が OpenAI の回だけ外さない（DeepSeek の回は外す）」形でない（#2097）";
  if (/provider/.test(src.slice(loop, g) + src.slice(gEnd, push))) return "本の道で外しの1行のほかに送り先で分けている";
  if (/provider/.test(src.slice(cItems, src.indexOf("\n", cF)))) return "写す比べの回の外しが送り先で分かれている（写す元によらず外す）";
  const line = src.indexOf("console.log(`  ${solveScreenLineOf(skipped, provider)}`);");
  const wr = src.indexOf(`if (flag("write") && items.length) {`);
  if (line < 0 || wr < 0 || line > wr) return "外した数の1行を送り先つきで書く前に出していない";
  return null;
}
t("配線の形（両方の道・作った後・個人の値の点検の前・本の道は回全体が OpenAI の回だけ外さない・写す道は送り先で分けない・数を出す）", () => assert.equal(why(SRC), null, String(why(SRC))));
t("自己点検: 悪い配線を止める", () => {
  const g = `      const screen = provider === "openai" ? null : solveScreeningSkipOf(b as SolveScreenIn, screeningSignalOfMaterial);`;
  const gl = SRC.split("\n").find((l) => l.startsWith(g)) ?? "";
  assert.ok(gl, "外しの行が見つからない");
  assert.match(String(why(SRC.replace(gl + "\n", ""))), /本の道で作った後/);
  assert.match(String(why(SRC.replace("      if (screen) { skipped.push(screen); continue; }\n", ""))), /作れなかったに数えていない/);
  // 個人の値の点検の後へ動かす
  const moved = SRC.replace(gl + "\n      if (screen) { skipped.push(screen); continue; }\n", "").replace("      problems.push(b);\n", `${gl}\n      if (screen) { skipped.push(screen); continue; }\n      problems.push(b);\n`);
  assert.match(String(why(moved)), /個人の値の点検の前に外していない/);
  // 回全体が OpenAI の回でも外す（12/30 の形に戻す）・逆に DeepSeek の回で外さない
  assert.match(String(why(SRC.replace(gl, gl.replace(`provider === "openai" ? null : `, "")))), /回全体が OpenAI の回だけ外さない/);
  assert.match(String(why(SRC.replace(gl, gl.replace(`provider === "openai" ? null : `, `provider !== "openai" ? null : `)))), /回全体が OpenAI の回だけ外さない/);
  assert.match(String(why(SRC.replace(gl, gl.replace(`provider === "openai" ? null : `, `provider === "deepseek" ? null : `)))), /回全体が OpenAI の回だけ外さない/);
  assert.match(String(why(SRC.replace(gl + "\n", `      if (provider === "openai") { problems.push(b as never); continue; }\n${gl}\n`))), /外しの1行のほかに送り先で分けている/);
  assert.match(String(why(SRC.replace("    const sf = solveScreenFilterOf(", `    if (provider === "openai") console.log("x");\n    const sf = solveScreenFilterOf(`))), /写す比べの回の外しが送り先で分かれている/);
  assert.match(String(why(SRC.replace("problems = sf.problems; items = sf.items; skipped.push(...sf.skipped);", "problems = sf.problems; items = sf.items;"))), /3つに届いていない/);
  assert.match(String(why(SRC.replace("problems = sf.problems; items = sf.items; skipped.push(...sf.skipped);", "problems = sf.problems; skipped.push(...sf.skipped);"))), /3つに届いていない/);
  assert.match(String(why(SRC.replace("    const sf = solveScreenFilterOf(problems as SolveScreenIn[], items, screeningSignalOfMaterial);\n", ""))), /写す道で外していない/);
  assert.match(String(why(SRC.replace("  console.log(`  ${solveScreenLineOf(skipped, provider)}`);\n", ""))), /外した数の1行/);
  assert.match(String(why(SRC.replace("solveScreenLineOf(skipped, provider)", "solveScreenLineOf(skipped)"))), /送り先つき/);
  assert.match(String(why(SRC.replace(`  const { screeningSignalOfMaterial } = await import("../app/lib/screening-static-texts");\n`, ""))), /網の口/);
});

console.log(`\n${pass} ok / ${fail} ng`);
if (fail) process.exit(1);
