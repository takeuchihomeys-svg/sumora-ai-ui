// npx tsx app/lib/__tests__/customer-created-tiers.test.ts
// 2026-12-15 作業員W3: お客様の行を作った直後に「書いた後の1か所」（saveConditionTiersAfterWrite）を1回通す（CUSTOMER_CREATED_TIERS・既定 off）
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterCustomerCreated, customerCreatedTiersOn } from "../customer-created-tiers";

let pass = 0, fail = 0;
const t = async (name: string, f: () => void | Promise<void>) => {
  try { await f(); pass++; } catch (e) { fail++; console.error(`✗ ${name}\n  ${e instanceof Error ? e.message : e}`); }
};
const db = {} as never;
const ROOT = join(__dirname, "../../..");

(async () => {
  await t("off: 何も呼ばない", async () => {
    let n = 0;
    const r = await afterCustomerCreated(db, "11111111-aaaa", "screen_new", { env: {}, save: async () => { n++; return { saved: true, why: "x" }; } });
    assert.equal(customerCreatedTiersOn({}), false);
    assert.deepEqual(r, { done: false, why: "off" });
    assert.equal(n, 0);
  });

  await t("on: 合流を1回だけ通す（id と env を渡す）", async () => {
    const calls: Array<[string, unknown]> = [];
    const env = { CUSTOMER_CREATED_TIERS: "on" };
    const r = await afterCustomerCreated(db, "11111111-aaaa", "sync_screening", { env, save: async (_d, id, e) => { calls.push([id, e]); return { saved: true, why: "保存した" }; } });
    assert.deepEqual(r, { done: true, why: "保存した" });
    assert.deepEqual(calls, [["11111111-aaaa", env]]);
  });

  await t("on: id が無い・合流が失敗しても投げない（作るのは止めない）", async () => {
    const env = { CUSTOMER_CREATED_TIERS: "on" };
    assert.equal((await afterCustomerCreated(db, null, "screen_new", { env })).why, "行の id が無い");
    const r = await afterCustomerCreated(db, "22222222-bbbb", "screen_new", { env, save: async () => { throw new Error("db down"); } });
    assert.deepEqual(r, { done: false, why: "error" });
  });

  // ── 構造の点検: property_customers を INSERT する口は、どれも「書いた後の1か所」に合流するか、合流しない理由が名簿にある ──
  //   合流の形: afterCustomerCreated（この直し）／recordConditionHistory（UPDATE と同じ道・secondary-profile-server）
  //   名簿（合流しない理由）: line-webhook-text.ts は触らない決まり（統括役 12/15）＝別の口で合流させる案を出す
  const NOT_JOINED: Record<string, string> = {
    "app/lib/line-webhook-text.ts": "触らない決まり（統括役 12/15）・フォームの本線の新規登録は別の口で合流（案を統括役に）",
  };
  const files: string[] = [];
  const walk = (d: string) => {
    for (const x of readdirSync(d)) {
      if (x === "node_modules" || x === "__tests__" || x.startsWith(".")) continue;
      const p = join(d, x);
      if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(x)) files.push(p);
    }
  };
  walk(join(ROOT, "app"));
  const INSERT_RE = /from\(\s*["']property_customers["']\s*\)\s*\.(?:insert|upsert)\(/;
  const sites = files.filter((f) => INSERT_RE.test(readFileSync(f, "utf8").replace(/\s+/g, " ")));

  await t("INSERT の口を見つけられる（点検が空で通らない）", () => {
    assert.ok(sites.length >= 5, `見つけた口 ${sites.length}（5 以上のはず）: ${sites.map((f) => relative(ROOT, f)).join(", ")}`);
  });

  await t("どの INSERT の口も合流するか、名簿に理由がある", () => {
    const bad: string[] = [];
    for (const f of sites) {
      const rel = relative(ROOT, f).replace(/\\/g, "/");
      if (NOT_JOINED[rel]) continue;
      const src = readFileSync(f, "utf8");
      if (!/afterCustomerCreated\(|recordConditionHistory\(/.test(src)) bad.push(rel);
    }
    assert.deepEqual(bad, [], `合流していない INSERT の口: ${bad.join(", ")}`);
  });

  await t("直した3つの口は INSERT の後で afterCustomerCreated を呼ぶ（前ではない）", () => {
    for (const [rel, via] of [["app/lib/auto-customer-from-sent.ts", "auto_customer_from_sent"], ["app/api/property-customers/route.ts", "screen_new"], ["app/api/sync-from-screening/route.ts", "sync_screening"]] as const) {
      const src = readFileSync(join(ROOT, rel), "utf8").replace(/\s+/g, " ");
      const ins = src.search(INSERT_RE), call = src.indexOf(`afterCustomerCreated(`), viaAt = src.indexOf(`"${via}")`, call);
      assert.ok(ins >= 0 && call > ins, `${rel}: INSERT ${ins} → 合流 ${call}`);
      assert.ok(viaAt > call, `${rel}: 口の名前 ${via}`);
    }
  });

  await t("line-webhook-text.ts には手を入れていない（この直しを読まない）", () => {
    const src = readFileSync(join(ROOT, "app/lib/line-webhook-text.ts"), "utf8");
    assert.equal(/customer-created-tiers|afterCustomerCreated/.test(src), false);
  });

  // 自己点検: 合流しない口を1つ混ぜた時に、上の点検が止めること
  await t("自己点検: 合流の無い INSERT の口を見つける", () => {
    const fake = `const { data } = await db.from("property_customers").insert({ a: 1 }).select("id");`;
    assert.equal(INSERT_RE.test(fake.replace(/\s+/g, " ")) && !/afterCustomerCreated\(|recordConditionHistory\(/.test(fake), true);
  });

  console.log(`${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
