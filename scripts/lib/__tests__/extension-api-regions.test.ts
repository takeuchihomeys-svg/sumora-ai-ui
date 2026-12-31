// scripts/lib/__tests__/extension-api-regions.test.ts — 拡張が呼ぶ口の場所の名簿の試験（2026-12-24 作業員W2 #1633・KB 14097f34）
//   文言でなく形を見る: 倉庫の拡張が呼ぶ口は全部 sin1 か「iad1 に残す名簿」のどちらかに入る・名簿は sin1 と重ならない・
//   新しい口（どちらにも無い）は流れの点検の settings_reach の行が赤になる・道の寄せ方（?・/123・コメント・外の API）。
//   実行: npx tsx scripts/lib/__tests__/extension-api-regions.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EXTENSION_API_STAY_IAD1, extensionApiCalls, extensionApiPlacement, readExtensionApiPlacement, sin1RoutesOfVercelJson } from "../extension-api-regions";
import { judgeFlow, type FlowFacts } from "../improve-flow-bottlenecks";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`NG: ${name}`); throw e; } };
const ROOT = join(__dirname, "..", "..", "..");

// ① 倉庫の今（拡張 2.8.380 が本当に呼ぶ口 36・コメントにだけ出る4つは数えない）
const now = readExtensionApiPlacement(ROOT);
t("倉庫の拡張が呼ぶ口は全部、sin1 か iad1 に残す名簿のどちらかに入る（決まっていない口 0）", () => {
  assert.ok(now, "拡張のコードか vercel.json が読めない");
  assert.deepEqual(now!.unplaced, [], JSON.stringify(now!.unplaced));
  assert.equal(now!.sin1 + now!.stay, now!.total);
  assert.ok(now!.total >= 36, `口 ${now!.total}`);
});
t("残す名簿は sin1 と重ならない（食い違い 0）", () => assert.deepEqual(now!.stayButSin1, []));
const sin1 = sin1RoutesOfVercelJson(readFileSync(join(ROOT, "vercel.json"), "utf8"));
t("#1633 で移した8つの口は sin1（統括役の名簿の7つ＋名簿の外の seed-maps）", () => {
  for (const r of ["resolve-area", "resolve-search-conditions", "token-resolve", "evaluate-property", "customer-search-think", "property-pickups/complete", "property-pickups/prerender", "seed-maps"]) assert.ok(sin1.has(r), r);
});
t("統括役の移さない物（LINE・Blob・cron・感想）と、数えて残した3つ（compare-properties・merge-conditions・trim）は iad1 のまま", () => {
  for (const r of ["notify-group", "merge-pdfs", "blob-upload", "chrome-extension-feedback", "cron/auto-property-search", "cron/pickup-auto-complete", "compare-properties", "merge-conditions", "property-pickups/trim"]) {
    assert.ok(!sin1.has(r), `${r} が sin1`);
    assert.ok(EXTENSION_API_STAY_IAD1[r]?.trim(), `${r} の残すわけが無い`);
  }
});
t("#1481 の sin1 の口は減っていない（25 → 33）", () => assert.ok(sin1.size >= 33, `sin1 ${sin1.size}`));

// ② 道の寄せ方（悪い入力も）
const routes = new Set(["a", "a/b", "property-pickups", "property-pickups/talk"]);
const exists = (r: string) => routes.has(r);
t("一番長い頭に寄せる（/api/a/b/123 → a/b・/api/a/9 → a・?x= は落とす）", () => {
  const c = extensionApiCalls([{ name: "x.js", code: 'fetch(API + "/api/a/b/123"); fetch("/api/a/9"); fetch(`${B}/api/property-pickups/talk?x=1`);' }], exists);
  assert.deepEqual([...c.keys()], ["a", "a/b", "property-pickups/talk"]);
});
t("コメントの中の道・口のファイルが無い道（外の API・消えた口）は数えない・https:// は消さない", () => {
  const c = extensionApiCalls([{ name: "y.js", code: '// fetch("/api/a")\n/* "/api/a/b" */\nfetch("https://x.example.com/api/none"); fetch("https://sumora.example/api/property-pickups");' }], exists);
  assert.deepEqual([...c.keys()], ["property-pickups"]);
});
t("文字列の \"image/*\" や \"*/*\" の後ろの本当の呼び出しを落とさない（TS 向けのコメント除きで6つ落ちた形）", () => {
  const c = extensionApiCalls([{ name: "z.js", code: 'var acc = "image/*";\nfetch("/api/a");\nvar h = { Accept: "*/*" };\nfetch("/api/a/b");\n  /* 行の頭のコメント "/api/property-pickups" */\n' }], exists);
  assert.deepEqual([...c.keys()], ["a", "a/b"]);
});
t("新しい口（sin1 にも残す名簿にも無い）は決まっていない口に出る・呼ぶファイルも出す", () => {
  const c = extensionApiCalls([{ name: "p.js", code: 'fetch("/api/a"); fetch("/api/a/b")' }, { name: "q.js", code: 'fetch("/api/a")' }], exists);
  const p = extensionApiPlacement(c, new Set(["a/b"]), {});
  assert.deepEqual(p.unplaced, [{ route: "a", files: ["p.js", "q.js"] }]);
  assert.equal(p.sin1, 1); assert.equal(p.stay, 0); assert.equal(p.total, 2);
});
t("残す名簿にあるのに sin1 に書いた口は食い違いに出る", () => {
  const p = extensionApiPlacement(new Map([["a", ["p.js"]]]), new Set(["a"]), { a: "わけ" });
  assert.deepEqual(p.stayButSin1, ["a"]);
});

// ③ 流れの点検の行（新しい見張りでなく settings_reach の行に足した）
const base = { regionMiss: [], regionOk: 25, regionUnknown: [], noCtx: [] };
const st = (sr: unknown) => judgeFlow({ nowMs: Date.parse("2026-12-24T12:00:00Z"), settingsReach: sr } as unknown as FlowFacts).find((r) => r.id === "settings_reach")!;
t("決まっていない口があれば settings_reach が赤（口の名と呼ぶファイルを出す）", () => {
  const r = st({ ...base, extPlacement: { total: 41, sin1: 31, stay: 9, unplaced: [{ route: "new-thing", files: ["popup.js"] }], stayButSin1: [] } });
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("new-thing（popup.js）"), r.why);
});
t("名簿の食い違いも赤・全部決まっていれば緑で数を出す・読めなければ注だけ（赤にしない）・集めていなければ今まで通り", () => {
  assert.equal(st({ ...base, extPlacement: { total: 40, sin1: 31, stay: 9, unplaced: [], stayButSin1: ["notify-group"] } }).state, "bad");
  const g = st({ ...base, extPlacement: { total: 40, sin1: 31, stay: 9, unplaced: [], stayButSin1: [] } });
  assert.equal(g.state, "ok"); assert.ok(g.why.includes("拡張の口 40（sin1 31・iad1 に残す 9）"), g.why);
  const n = st({ ...base, extPlacement: null });
  assert.equal(n.state, "ok"); assert.ok(n.why.includes("読めなかった"), n.why);
  assert.equal(st(base).state, "ok");
});
t("点検の台本が拡張の口の場所を集めて渡している", () => {
  const src = readFileSync(join(ROOT, "scripts", "check-improve-flow.ts"), "utf8");
  assert.ok(src.includes("extPlacement: readExtensionApiPlacement(root)"));
});

console.log(`extension-api-regions ok ${ok}`);
