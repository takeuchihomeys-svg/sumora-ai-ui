// app/lib/__tests__/aix-registry-facts.test.ts — 表の事実をブレインの AIX の一覧に足す配線（BRAIN_AIX_REGISTRY_FACTS・2026-12-27 作業員W1・#1771）
//   実行: npx tsx app/lib/__tests__/aix-registry-facts.test.ts
//   構造を見る: off は一覧と1文字も同じ（DB の読み 0）・on でも事実が無い／読めない時は一覧のまま・ボタンの行の下にだけ1行・同じ種類の複数の行・上限・印（値は全部作り物）
import assert from "node:assert/strict";
import {
  AIX_REGISTRY_FACTS_HEAD, AIX_REGISTRY_FACTS_MAX_CHARS, AIX_REGISTRY_FACTS_MIN, appendRegistryFacts, registryFactLine, registryFactRowsFrom,
  registryFactsCache, registryFactsMarkInto, setRegistryFactsCache, type RegistryFactRow,
} from "../aix-registry-facts";
import { REGISTRY_FACTS_RETRY_MS, REGISTRY_FACTS_TTL_MS, kickRegistryFacts, refreshRegistryFacts } from "../aix-registry-facts-server";
import { appendPickerMap, catalogBlockWithPickerMap } from "../aix-picker-map-brain";
import { catalogBlockForBrain } from "../aix-catalog";
import { catalogMapMarkInto } from "../aix-catalog-map";

let pass = 0;
const t = (name: string, fn: () => void) => { fn(); pass++; };
const ON = { BRAIN_AIX_REGISTRY_FACTS: "on" };
const row = (aixType: string, button: string, ownerN: number, brainN: number, typeHit: number, miss: Record<string, number> = {}): RegistryFactRow => ({ aixType, button, ownerN, brainN, typeHit, miss });
const BLOCK = [
  "【AIX のボタン×ピッカー（全部）】",
  "- property_check_result【物件確認した（募集状況）】 送る情報: x",
  "    ・結果のピッカー: y",
  "- property_check_result【確認した（条件・交渉）】 送る情報: z",
  "- estimate_sheet【見積書送る】 送る情報: w",
  "- meeting_place【待ち合わせ】 送る情報: v",
  "- 今の場面の外のボタン（…）: viewing_invite【内覧日調整】",
].join("\n");

t("DB の行から一覧に使う形へ（形の合わない行・0 の外れは捨てる）", () => {
  const rs = registryFactRowsFrom([
    { aix_type: "estimate_sheet", button: "見積書送る", owner_n: 42, brain_n: 36, brain_type_hit: 10, miss_brain_top: { "返信": 20, "property_send": 6, x: 0 } },
    { aix_type: "", button: "b", owner_n: 1 },
    { aix_type: "meeting_place", button: null, owner_n: "50", brain_n: null, brain_type_hit: undefined, miss_brain_top: [1, 2] },
  ]);
  assert.equal(rs.length, 2);
  assert.deepEqual(rs[0], row("estimate_sheet", "見積書送る", 42, 36, 10, { "返信": 20, property_send: 6 }));
  assert.deepEqual(rs[1], row("meeting_place", "", 50, 0, 0, {}));
});

t("1行: 竹内さんの番が少ないボタンは空・ブレインの判断がある番が少ない時は当たりを書かない・違った時は種類にまとめた上位3", () => {
  assert.equal(registryFactLine({ ownerN: AIX_REGISTRY_FACTS_MIN.owner - 1, brainN: 10, typeHit: 5, miss: new Map() }), "");
  assert.equal(registryFactLine({ ownerN: 7, brainN: 4, typeHit: 4, miss: new Map([["返信", 2]]) }), `    ${AIX_REGISTRY_FACTS_HEAD}このボタンを押した 7番`);
  const l = registryFactLine({ ownerN: 77, brainN: 47, typeHit: 31, miss: new Map([["返信", 9], ["property_recommendation", 4], ["a", 1], ["b", 1]]) });
  assert.equal(l, `    ${AIX_REGISTRY_FACTS_HEAD}このボタンを押した 77番・その時あなたの判断があった 47番で同じボタン 31（66%）・違った時のあなたの判断: 返信 9／property_recommendation 4／a 1`);
});

t("足す所: ボタンの行の下にだけ・同じ種類の行はボタン名で分け、名前が合わない行（ボタンだけの行など）は最初の行へ・場面の外のまとめには足さない", () => {
  const out = appendRegistryFacts(BLOCK, [
    row("property_check_result", "物件確認した（募集状況）", 92, 60, 30, { "返信": 20 }),
    row("property_check_result", "物件確認した（募集状況）／確認した（条件・交渉）", 2, 0, 0),
    row("property_check_result", "確認した（条件・交渉）", 30, 20, 9, { "property_check_result/available": 3, acknowledge_check: 2 }),
    row("estimate_sheet", "見積書送る", 1, 0, 0),
    row("meeting_place", "待ち合わせ", 50, 29, 20, { "返信": 9 }),
    row("viewing_invite", "内覧日調整（内覧へ！）", 66, 30, 20),
  ]);
  const L = out.split("\n");
  const at = (s: string) => L.findIndex((x) => x.startsWith(s));
  assert.ok(L[at("- property_check_result【物件確認した") + 1].includes("このボタンを押した 94番"), "名前が合わない行は最初の行へ（92＋2）");
  assert.ok(L[at("- property_check_result【確認した（条件・交渉）】") + 1].includes("違った時のあなたの判断: property_check_result 3／acknowledge_check 2"));
  assert.ok(!L[at("- estimate_sheet【") + 1].includes(AIX_REGISTRY_FACTS_HEAD), "竹内さんの番が少ないボタンには足さない");
  assert.ok(L[at("- meeting_place【") + 1].includes("このボタンを押した 50番"));
  assert.ok(!out.includes("このボタンを押した 66番"), "一覧に行の無いボタン（場面の外のまとめ）には足さない");
  assert.equal(out.split(AIX_REGISTRY_FACTS_HEAD).length - 1, 3);
  assert.equal(L.filter((x) => !x.includes(AIX_REGISTRY_FACTS_HEAD)).join("\n"), BLOCK, "元の行はそのまま・順も同じ");
});

t("事実が無い・空・一覧が空・足す行が無い時は一覧のまま", () => {
  assert.equal(appendRegistryFacts(BLOCK, null), BLOCK);
  assert.equal(appendRegistryFacts(BLOCK, []), BLOCK);
  assert.equal(appendRegistryFacts("", [row("meeting_place", "待ち合わせ", 50, 0, 0)]), "");
  assert.equal(appendRegistryFacts(BLOCK, [row("estimate_sheet", "見積書送る", 1, 0, 0)]), BLOCK);
});

t("上限の字数を超えない", () => {
  const block = ["【一覧】", ...Array.from({ length: 40 }, (_, i) => `- t${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}【b${i}】 x`)].join("\n");
  const facts = Array.from({ length: 40 }, (_, i) => row(`t${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`, `b${i}`, 100, 50, 25, { "返信": 25 }));
  const out = appendRegistryFacts(block, facts);
  const added = out.split("\n").filter((x) => x.includes(AIX_REGISTRY_FACTS_HEAD));
  assert.ok(added.length > 0 && added.length < 40);
  assert.ok(added.reduce((s, x) => s + x.length + 1, 0) <= AIX_REGISTRY_FACTS_MAX_CHARS);
});

t("印: 足した行の数（無ければ立てない）・catalogMapMarkInto からも立つ", () => {
  const out = appendRegistryFacts(BLOCK, [row("meeting_place", "待ち合わせ", 50, 29, 20)]);
  const m1: Record<string, number> = {};
  registryFactsMarkInto(m1, out);
  assert.deepEqual(m1, { aix_registry_facts: 1 });
  const m2: Record<string, number> = {};
  registryFactsMarkInto(m2, BLOCK);
  assert.deepEqual(m2, {});
  const m3: Record<string, number> = {};
  catalogMapMarkInto(m3, out);
  assert.equal(m3.aix_registry_facts, 1);
});

t("off（既定）は今の一覧と1文字も同じ・置き場に事実があっても足さない", () => {
  setRegistryFactsCache({ at: Date.now(), rows: [row("meeting_place", "待ち合わせ", 50, 29, 20)] });
  for (const scene of [null, "viewing"] as const) {
    const base = appendPickerMap(catalogBlockForBrain(scene as never, { env: {} }), {});
    assert.equal(catalogBlockWithPickerMap(scene as never, { env: {} }), base);
  }
});

t("on: 置き場の事実を一覧の行の下に足す（元の一覧の行はそのまま）・置き場が空なら一覧のまま", () => {
  setRegistryFactsCache({ at: Date.now(), rows: [row("meeting_place", "待ち合わせ", 50, 29, 20, { "返信": 9 })] });
  const base = appendPickerMap(catalogBlockForBrain(null, { env: ON }), ON);
  const on = catalogBlockWithPickerMap(null, { env: ON });
  assert.notEqual(on, base);
  assert.equal(on.split("\n").filter((x) => !x.includes(AIX_REGISTRY_FACTS_HEAD)).join("\n"), base);
  assert.equal(on.split(AIX_REGISTRY_FACTS_HEAD).length - 1, 1);
  setRegistryFactsCache({ at: Date.now(), rows: [] });
  assert.equal(catalogBlockWithPickerMap(null, { env: ON }), base);
});

(async () => {
  // 読み: 古い時だけ・同時に1回・読めない時は前の事実のまま（初めてなら空）で1時間あけて読み直す・投げない
  setRegistryFactsCache(null);
  let calls = 0;
  const ok = async () => { calls++; return [row("meeting_place", "待ち合わせ", 50, 29, 20)]; };
  const now = Date.now(); // 本当の時刻（一覧の呼び出しの kick も同じ時計で「新しい」と見て DB を読まない）
  await Promise.all([refreshRegistryFacts(now, ok), refreshRegistryFacts(now, ok)]);
  assert.equal(calls, 1, "同時に1回だけ読む");
  assert.equal(registryFactsCache()?.rows.length, 1);
  await refreshRegistryFacts(now + REGISTRY_FACTS_TTL_MS - 1, ok);
  assert.equal(calls, 1, "6時間の中は読み直さない");
  const bad = async (): Promise<RegistryFactRow[]> => { calls++; throw new Error('relation "aix_registry" does not exist'); };
  const warn = console.warn; console.warn = () => undefined;
  await refreshRegistryFacts(now + REGISTRY_FACTS_TTL_MS, bad);
  console.warn = warn;
  assert.equal(calls, 2);
  assert.equal(registryFactsCache()?.rows.length, 1, "読めない時は前の事実のまま");
  assert.ok(registryFactsCache()?.failedAt);
  await refreshRegistryFacts(now + REGISTRY_FACTS_TTL_MS + REGISTRY_FACTS_RETRY_MS - 1, ok);
  assert.equal(calls, 2, "読めなかった後は1時間あける");
  await refreshRegistryFacts(now + REGISTRY_FACTS_TTL_MS + REGISTRY_FACTS_RETRY_MS, ok);
  assert.equal(calls, 3);
  assert.equal(registryFactsCache()?.failedAt, undefined);
  // 表が無い（竹内さんの答えが「消す」）初めての読み: 事実は空・一覧はそのまま
  setRegistryFactsCache(null);
  console.warn = () => undefined;
  await refreshRegistryFacts(now, bad);
  console.warn = warn;
  assert.deepEqual(registryFactsCache()?.rows, []);
  assert.equal(catalogBlockWithPickerMap(null, { env: ON }), appendPickerMap(catalogBlockForBrain(null, { env: ON }), ON));
  // off の時の kick は読まない
  setRegistryFactsCache(null);
  let offCalls = 0;
  kickRegistryFacts({}, now, async () => { offCalls++; return []; });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(offCalls, 0, "off は DB を読まない");
  assert.equal(registryFactsCache(), null);
  pass++;
  console.log(`aix-registry-facts: ${pass} ok`);
})().catch((e) => { console.error(e); process.exit(1); });
