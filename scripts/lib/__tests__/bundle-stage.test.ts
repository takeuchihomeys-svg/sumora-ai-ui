// scripts/lib/bundle-stage.ts と app/lib/rollout-bundle.ts（#1640 ② 束の段上げ・竹内さんの決め 7baf1335・統括役 12/26 21時台「2つの段に分ける」）
// 実行: npx tsx scripts/lib/__tests__/bundle-stage.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bundleKeyOf, bundleMembersOf, bucketKeyOf, validBucketKey, BUNDLE_KEY_PREFIX } from "../../../app/lib/rollout-bundle";
import { bucketOf, parseStage, stageOn, type Stage } from "../../../app/lib/rollout";
import { STAGED_SWITCHES } from "../../../app/lib/switch-stage";
import { autoOnCandidates, isSingleGroup, type NightGroup } from "../night-results";
import {
  bundleGroupsOf, bundleAutoOnCandidates, stagePlanOf, bisectStart, bisectStep, BUNDLE_CODES, BUNDLE_CODE_JA, PLAN_RULE_JA, WIDEN_ALL_MIN_HOURS, BISECT_MIN_NIGHTS,
  type BundleCode, type BundleDecision, type StageNow,
} from "../bundle-stage";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}\n    ${String((e as Error).message).split("\n").slice(0, 6).join("\n    ")}`); } };
const seen = new Set<BundleCode>();
const codeOf = (d: BundleDecision) => { seen.add(d.code); return d.code; };

// ─── 振り分けの鍵 ───────────────────────────────────────────────
t("束の名: 順と重なりに依らない・2本以上でないと束でない・形の違う名は数えない", () => {
  const a = bundleKeyOf(["RELATION_MORE_LINE", "RELATION_DEEP_LINE"]);
  assert.ok(a && a.startsWith(`${BUNDLE_KEY_PREFIX}2_`), String(a));
  assert.equal(bundleKeyOf(["RELATION_DEEP_LINE", "RELATION_MORE_LINE", "RELATION_DEEP_LINE", " RELATION_MORE_LINE "]), a);
  assert.notEqual(bundleKeyOf(["RELATION_DEEP_LINE", "RELATION_MORE_LINE", "RELATION_PROMISE_LINE"]), a, "組み合わせが違えば名も違う");
  assert.equal(bundleKeyOf(["RELATION_DEEP_LINE"]), null, "1本は束でない");
  assert.equal(bundleKeyOf([]), null);
  assert.equal(bundleKeyOf(["RELATION_DEEP_LINE", "lower_case", "", null, undefined]), null, "形の違う名は数えない＝1本");
  assert.equal(bundleKeyOf(["RELATION_DEEP_LINE", "BUNDLE_2_ABCDEF12"]), null, "束の名は中の名に数えない");
  assert.deepEqual(bundleMembersOf(["B_X", "A_Y", "B_X"]), ["A_Y", "B_X"]);
  assert.ok(validBucketKey(a), "束の名は鍵の形");
});
t("振り分けの鍵: 束の名があれば束の名・無い／形が違えば名前のまま（今と同じ）", () => {
  const k = bundleKeyOf(["X_ONE", "X_TWO"])!;
  assert.equal(bucketKeyOf("X_ONE", k), k);
  for (const bad of [null, undefined, "", "  ", "pct:10", "bundle x", "a".repeat(5)]) assert.equal(bucketKeyOf("X_ONE", bad as string | null | undefined), "X_ONE", `読めない鍵 ${String(bad)} は名前`);
});
t("段階の名簿に BUNDLE_ で始まる名は無い（束の名とスイッチの名がぶつからない）", () => {
  const names = STAGED_SWITCHES.map((x) => x.name);
  assert.ok(names.length > 10, `名簿 ${names.length}`);
  assert.deepEqual(names.filter((n) => n.startsWith(BUNDLE_KEY_PREFIX)), []);
});
t("束の名で振り分けると同じ段の名は同じ会話で on・段が違えば 1割 ⊂ 5割（名前の鍵ではほぼそろわない）", () => {
  const members = ["RELATION_DEEP_LINE", "RELATION_MORE_LINE", "RELATION_PROMISE_LINE", "RELATION_REPLY_SPEED_LINE"];
  const key = bundleKeyOf(members)!;
  const convs = Array.from({ length: 4000 }, (_, i) => `c0ffee00-0000-4000-8000-${String(i).padStart(12, "0")}`);
  const onBy = (k: (m: string) => string, pct: number) => convs.map((c) => members.map((m) => bucketOf(c, k(m)) < pct));
  const shared = onBy(() => key, 10);
  assert.ok(shared.every((row) => row.every((x) => x === row[0])), "束の名の鍵＝全部同じ");
  const allOn = shared.filter((row) => row[0]).length;
  assert.ok(allOn > 300 && allOn < 500, `1割の会話で全部 on: ${allOn}/4000`);
  const own = onBy((m) => m, 10);
  const ownAll = own.filter((row) => row.every(Boolean)).length;
  assert.ok(ownAll < 10, `名前の鍵で4本とも on の会話はほぼ無い: ${ownAll}/4000`);
  // 入れ子: 同じ鍵で pct:10 の会話は pct:50 の会話に含まれる
  assert.ok(convs.every((c) => !(bucketOf(c, key) < 10) || bucketOf(c, key) < 50));
});
t("今の stageOn と同じ読み（鍵が名前なら bucketOf(会話, 名前)・束の名なら全部同じ）", () => {
  const s = parseStage("pct:10") as Stage;
  assert.equal(s.kind, "pct");
  const c = "11111111-2222-4333-8444-555555555555";
  for (const name of ["RELATION_DEEP_LINE", "PREF_MAP_BRAIN"]) assert.equal(stageOn(name, c, { [`${name}_STAGE`]: "pct:10" }), bucketOf(c, bucketKeyOf(name, null)) < 10, name);
});
t("画面の段の口につながる rollout-bundle.ts の import は switch-fingerprint だけ（switch-stage・node: を入れない・12/18 のビルド落ちの型）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "..", "app", "lib", "rollout-bundle.ts"), "utf8").replace(/\r\n/g, "\n");
  const imps = [...src.matchAll(/^\s*import\s[^\n]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.deepEqual(imps, ["./switch-fingerprint"]);
  assert.ok(!/require\(|node:|process\.env|"use client"/.test(src.replace(/^\s*\/\/.*$/gm, "")), "require・node:・env・use client を持たない");
  const fp = readFileSync(join(__dirname, "..", "..", "..", "app", "lib", "switch-fingerprint.ts"), "utf8");
  assert.ok(!/^\s*import\s/m.test(fp), "switch-fingerprint も import を持たない（画面で読める）");
});

// ─── 束の判定（入る段の3つ）───────────────────────────────────────
const G = (o: Partial<NightGroup> & { label: string; onSwitches: string[] }): NightGroup => ({
  switch: o.onSwitches[0] ?? "X", claude: false, at: "2026-12-26T13:00:00Z", kind: "悪化0", verdict: "確かな悪化0（比べた 6/6問）",
  effect: [], guardsPass: [], guardsFail: [], reached: [], worse: [], worseFlaky: [], ...o,
});
const B2 = ["RELATION_DEEP_LINE", "RELATION_MORE_LINE"];
const staged = new Set(["RELATION_DEEP_LINE", "RELATION_MORE_LINE", "RELATION_PROMISE_LINE", "PREF_MAP_BRAIN", "AIX_X_PICKER"]);
const okDs = G({ label: "b-ds", onSwitches: B2, effect: ["q101", "q102"], only: ["q101", "q102", "q201"] });
const okCl = G({ label: "b-cl", onSwitches: [...B2].reverse(), claude: true, only: ["q101", "q102", "q201"] });
const decide = (gs: NightGroup[], o: Partial<Parameters<typeof bundleAutoOnCandidates>[1]> = {}) => bundleAutoOnCandidates(gs, { staged, pending: new Set(), ...o });

t("束の組: 2本以上の組だけを on の名の組み合わせでまとめる（DeepSeek と Claude を分ける・単独の組は入れない）", () => {
  const single = G({ label: "s", onSwitches: ["PREF_MAP_BRAIN"] });
  assert.ok(isSingleGroup(single));
  const m = bundleGroupsOf([okDs, okCl, single]);
  assert.equal(m.size, 1);
  const [k, b] = [...m][0];
  assert.equal(k, bundleKeyOf(B2));
  assert.deepEqual(b.members, [...B2].sort());
  assert.deepEqual([b.ds.map((g) => g.label), b.cl.map((g) => g.label)], [["b-ds"], ["b-cl"]], "順が逆でも同じ束");
  assert.deepEqual(bundleAutoOnCandidates([], { staged, pending: new Set() }), [], "空の入力");
});
t("3つがそろった束: まとめて上げる（中の名・効いた問題・組の名）", () => {
  const [d] = decide([okDs, okCl]);
  assert.equal(codeOf(d), "ok"); assert.equal(d.ok, true);
  assert.deepEqual(d.members, [...B2].sort()); assert.deepEqual(d.effect, ["q101", "q102"]); assert.deepEqual(d.groups, ["b-ds", "b-cl"]);
  // 今の autoOnCandidates は同じ組を「束の組だけ」で断る（#1640 ① のまま）＝束の判定が要る理由
  const old = autoOnCandidates([okDs, okCl], { staged, pending: new Set() });
  assert.ok(old.length && old.every((x) => !x.ok), "今の判定では1本も上がらない");
  assert.ok(old.some((x) => x.code === "bundle_only"), `束の組だけで断る: ${old.map((x) => `${x.switch}=${x.code}`).join(",")}`);
});
t("断る訳: 悪化・悪化0なし・効きなし・Claude なし・Claude が悪化0でない・別の組み合わせの Claude", () => {
  assert.equal(codeOf(decide([{ ...okDs, kind: "悪化", worse: ["q201"] }, okCl])[0]), "worse");
  assert.equal(codeOf(decide([{ ...okDs, kind: "少ない" }, okCl])[0]), "no_ok");
  assert.equal(codeOf(decide([{ ...okDs, effect: [] }, okCl])[0]), "no_effect");
  assert.equal(codeOf(decide([okDs])[0]), "no_claude");
  assert.equal(codeOf(decide([okDs, { ...okCl, kind: "少ない" }])[0]), "claude_not_ok");
  const otherCl = G({ label: "b3-cl", onSwitches: [...B2, "RELATION_PROMISE_LINE"], claude: true });
  const ds = decide([okDs, otherCl]);
  assert.deepEqual(ds.map((d) => codeOf(d)).sort(), ["no_claude", "no_deepseek"], "組み合わせの違う Claude の組は別の束（確かめにならない）");
});
t("束ごと上げない: AIX の文の名・確認待ちの名・名簿に無い名が中にある", () => {
  const aix = [G({ ...okDs, label: "a-ds", onSwitches: ["AIX_X_PICKER", "PREF_MAP_BRAIN"] }), G({ ...okCl, label: "a-cl", onSwitches: ["AIX_X_PICKER", "PREF_MAP_BRAIN"] })];
  assert.equal(codeOf(decide(aix)[0]), "aix_member");
  assert.equal(codeOf(decide([okDs, okCl], { pending: new Set(["RELATION_MORE_LINE"]) })[0]), "pending");
  assert.equal(codeOf(decide([okDs, okCl], { staged: new Set(["RELATION_DEEP_LINE"]) })[0]), "not_staged");
});
t("束の中の名が束の外の組（単独・別の束）で悪化していれば上げない", () => {
  const out = G({ label: "s-more", onSwitches: ["RELATION_MORE_LINE"], kind: "悪化", worse: ["q9"] });
  assert.equal(codeOf(decide([okDs, okCl, out])[0]), "member_worse");
  const okOut = { ...out, kind: "悪化0" as const, worse: [] };
  assert.equal(codeOf(decide([okDs, okCl, okOut])[0]), "ok", "束の外の組が悪化0なら止めない");
});
t("守りの関所（guard_worse・guard_unseen）・測れない問題・受け持ち表", () => {
  assert.equal(codeOf(decide([{ ...okDs, guardWorse: ["q201"] }, okCl], { guardGate: "on" })[0]), "guard_worse");
  assert.equal(codeOf(decide([{ ...okDs, guardWorse: ["q201"] }, okCl], { guardGate: "off" })[0]), "ok", "関所が off なら今まで通り");
  assert.equal(codeOf(decide([okDs, okCl], { guardGate: "on", guardKindsRequired: ["pii"] })[0]), "guard_unseen");
  assert.equal(codeOf(decide([{ ...okDs, unmeasurable: ["q301"] }, okCl])[0]), "no_claude", "測れない問題が Claude の確かめに無い");
  assert.equal(codeOf(decide([{ ...okDs, unmeasurable: ["q201"] }, okCl])[0]), "ok", "測れない問題が Claude の確かめに入っていれば上げる");
  assert.equal(codeOf(decide([okDs, okCl], { dutyOf: (sw) => ({ ok: sw !== "RELATION_MORE_LINE", why: sw === "RELATION_MORE_LINE" ? "行なし" : "行あり" }) })[0]), "duty");
});
t("断る訳の名簿: どの訳にも日本語の名がある・ok 以外の訳は全部試験で出した", () => {
  for (const c of BUNDLE_CODES) assert.ok(BUNDLE_CODE_JA[c], c);
  assert.deepEqual(BUNDLE_CODES.filter((c) => !seen.has(c)), [], "試験で出していない訳");
});

// ─── どの名をどの段へ ──────────────────────────────────────────────
const OFF: Stage = { kind: "off" }, YUMA: Stage = { kind: "yuma" }, P10: Stage = { kind: "pct", pct: 10 }, P50: Stage = { kind: "pct", pct: 50 }, ALL: Stage = { kind: "all" };
const NOW = Date.parse("2026-12-27T00:00:00Z");
const st = (stage: Stage, o: Partial<StageNow> = {}): StageNow => ({ stage, setBy: null, bucket: null, sinceMs: null, ...o });
const okB = decide([okDs, okCl])[0];
const single = { switch: "PREF_MAP_BRAIN", ok: true, why: "3つがそろった", groups: ["s"], effect: ["q5"], code: "ok" as const };
const plan = (o: Partial<Parameters<typeof stagePlanOf>[0]>) => stagePlanOf({ singles: [], bundles: [], widenNames: [], now: () => st(OFF), widenOk: () => null, watchQuiet: () => null, nowMs: NOW, ...o });

t("入る段: 単独は名前の鍵で pct:10・束は中の名を全部まとめて束の名の鍵で pct:10", () => {
  const p = plan({ singles: [single], bundles: [okB], now: (n) => (n === "RELATION_MORE_LINE" ? st(YUMA) : st(OFF)) });
  assert.deepEqual(p.rows.map((r) => [r.name, r.from, r.to, r.bucket, r.rule]), [
    ["PREF_MAP_BRAIN", "off", "pct:10", null, "enter"],
    ["RELATION_DEEP_LINE", "off", "pct:10", okB.bundle, "enter"],
    ["RELATION_MORE_LINE", "yuma", "pct:10", okB.bundle, "enter"],
  ]);
  assert.deepEqual(p.skipped, []);
});
t("入る段で書かない: 表に行がある名（人・見張り・自動）・束の中に名前の鍵の 1割の名・束の中の名がもう別の計画", () => {
  const human = plan({ singles: [single], now: () => st(OFF, { setBy: "human" }) });
  assert.deepEqual([human.rows.length, human.skipped.length], [0, 1]);
  const watch = plan({ bundles: [okB], now: (n) => (n === "RELATION_DEEP_LINE" ? st(OFF, { setBy: "watch" }) : st(OFF)) });
  assert.equal(watch.rows.length, 0, "束の中に見張りが戻した名＝束ごと書かない"); assert.match(watch.skipped[0].why, /束ごと書かない/);
  const own = plan({ bundles: [okB], now: (n) => (n === "RELATION_DEEP_LINE" ? st(P10) : st(OFF)) });
  assert.equal(own.rows.length, 0, "名前の鍵の 1割を束の名で振り分け直すかは統括役"); assert.match(own.skipped[0].why, /統括役/);
  const dup = plan({ singles: [{ ...single, switch: "RELATION_DEEP_LINE" }], bundles: [okB] });
  assert.deepEqual(dup.rows.map((r) => r.name), ["RELATION_DEEP_LINE"]); assert.match(dup.skipped[0].why, /別の計画/);
  const allOn = plan({ bundles: [okB], now: (n) => (n === "RELATION_DEEP_LINE" ? st(ALL) : st(OFF)) });
  assert.deepEqual(allOn.rows.map((r) => [r.name, r.to, r.bucket]), [["RELATION_MORE_LINE", "pct:10", okB.bundle]], "もう全部 on の名はそのまま（その名は全部の会話で on＝束の形と同じ）");
  assert.equal(plan({ singles: [{ ...single, ok: false }] }).rows.length, 0, "ok でない判定は計画に入れない");
});
t("広げる段 pct:10 → pct:50: 表で悪化0＋効きありの名だけ・鍵は入った時のまま・見張りが戻した段は上げ直さない", () => {
  const p = plan({
    widenNames: ["A_ONE", "A_TWO", "A_THREE", "A_FOUR", "A_ONE"],
    now: (n) => n === "A_FOUR" ? st(P10, { setBy: "watch" }) : st(P10, { setBy: n === "A_ONE" ? "human" : "auto", bucket: n === "A_TWO" ? okB.bundle : null }),
    widenOk: (n) => n === "A_THREE" ? null : n === "A_ONE" || n === "A_TWO" || n === "A_FOUR" ? { ok: true, why: "表で悪化0・効いた問題 3" } : { ok: false, why: "効いた問題0" },
  });
  assert.deepEqual(p.rows.map((r) => [r.name, r.to, r.bucket, r.rule]), [["A_ONE", "pct:50", null, "widen50"], ["A_TWO", "pct:50", okB.bundle, "widen50"]]);
  assert.deepEqual(p.skipped.map((s) => s.name).sort(), ["A_FOUR", "A_THREE"]);
});
t("広げる段 pct:50 → all: 次の日（20時間以上）かつ見張りが静かな時だけ", () => {
  const h = (x: number) => NOW - x * 3_600_000;
  const p = plan({
    widenNames: ["W_OLD", "W_NEW", "W_LOUD", "W_NOWATCH", "W_NOTIME"],
    now: (n) => st(P50, { setBy: "auto", sinceMs: n === "W_NEW" ? h(WIDEN_ALL_MIN_HOURS - 1) : n === "W_NOTIME" ? null : h(30) }),
    watchQuiet: (n) => n === "W_NOWATCH" ? null : n === "W_LOUD" ? { quiet: false, why: "束の単位で悪化" } : { quiet: true, why: "見張りが静か" },
  });
  assert.deepEqual(p.rows.map((r) => [r.name, r.from, r.to]), [["W_OLD", "pct:50", "all"]]);
  assert.equal(p.skipped.length, 4);
});
t("計画の形: 1つの名に1行・下げる行は作らない・off／all の名を広げない・決まりの名", () => {
  const p = plan({ singles: [single], bundles: [okB], widenNames: ["PREF_MAP_BRAIN", "Z_OFF", "Z_ALL"], now: (n) => n === "Z_ALL" ? st(ALL) : st(OFF), widenOk: () => ({ ok: true, why: "x" }), watchQuiet: () => ({ quiet: true, why: "x" }) });
  const names = p.rows.map((r) => r.name);
  assert.equal(new Set(names).size, names.length, "1つの名に1行");
  const rank = (s: string) => (s === "off" ? 0 : s === "yuma" ? 1 : s === "all" ? 101 : Number(s.split(":")[1]) + 1);
  assert.ok(p.rows.every((r) => rank(r.to) > rank(r.from)), "下げる行を作らない（戻すのは見張り）");
  assert.ok(!names.includes("Z_OFF") && !names.includes("Z_ALL"));
  for (const r of p.rows) assert.ok(PLAN_RULE_JA[r.rule], r.rule);
});

// ─── 本番の悪化: 半分ずつ off ───────────────────────────────────────
t("半分ずつ: 名の順の前半を off・2晩待つ・悪化が消えた→off の半分・続いた→on の半分・1本で原因", () => {
  const s0 = bisectStart("BUNDLE_4_X", ["D_FOUR", "A_ONE", "C_THREE", "B_TWO"], "12/27");
  assert.deepEqual([s0.candidates, s0.off], [["A_ONE", "B_TWO", "C_THREE", "D_FOUR"], ["A_ONE", "B_TWO"]]);
  const w = bisectStep(s0, { night: "12/28", nights: BISECT_MIN_NIGHTS - 1, regressed: true });
  assert.equal(w.wait, true); assert.equal(w.state, s0);
  const gone = bisectStep(s0, { night: "12/29", nights: 2, regressed: false });
  assert.deepEqual([gone.state?.candidates, gone.state?.off], [["A_ONE", "B_TWO"], ["A_ONE"]]);
  const stay = bisectStep(s0, { night: "12/29", nights: 2, regressed: true });
  assert.deepEqual(stay.state?.candidates, ["C_THREE", "D_FOUR"]);
  const last = bisectStep(gone.state!, { night: "12/31", nights: 2, regressed: true });
  assert.deepEqual([last.state, last.culprit], [null, "B_TWO"], "off の A_ONE で悪化が続いた＝原因は B_TWO");
  const odd = bisectStart("B", ["A_ONE", "B_TWO", "C_THREE"], "n");
  assert.deepEqual(odd.off, ["A_ONE", "B_TWO"], "奇数は多い方を off");
  assert.deepEqual(bisectStep(bisectStart("B", ["A_ONE"], "n"), { night: "m", nights: 2, regressed: true }).culprit, "A_ONE");
  assert.equal(bisectStep({ bundle: "B", candidates: ["A_ONE", "B_TWO"], off: ["A_ONE", "B_TWO"], since: "n" }, { night: "m", nights: 2, regressed: true }).culprit, null, "悪い入力（全部 off で悪化が続く）＝候補なしで止まる");
});

console.log(`bundle-stage: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
