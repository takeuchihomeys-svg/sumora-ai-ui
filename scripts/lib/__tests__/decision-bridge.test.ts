// scripts/lib/__tests__/decision-bridge.test.ts — 夜の決めの数えの台帳の行の無い決めを柱3 の束にする決まりの試験（台帳 #1881 ②④・KB 931ffc7f）
import assert from "node:assert/strict";
import { decisionBundles, decisionBundleHead, decisionBundleTitle, decisionBundleNext, floatingTotal, BRIDGE_TOP, DECISION_BRIDGE_HEAD, type BridgeInput } from "../decision-bridge";
import { bridgeInputsOf, decisionBridgeLine } from "../decision-bridge-run";
import { IMPROVE_FLOW_BOTTLENECKS, MECHANISM_PARTS, type FlowFacts } from "../improve-flow-bottlenecks";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const I = (kbId: string | null, days: number | null, ledger: number[] = [], x: Partial<BridgeInput> = {}): BridgeInput => ({ kbId, title: `【決定】決め ${kbId ?? "記憶"}`, days, ledger, ...x });

t("宙に浮いた決め＝台帳の行が1本も無く設計知見の id のある物・古い順・止めの向きの★と記憶の決めは入れない・0 の分けも返す", () => {
  const bs = decisionBundles({
    not_built: [I("aaaaaaaa-1", 3), I("bbbbbbbb-1", 30), I(null, 50)],
    built_off: [I("cccccccc-1", 10, [1844]), I("dddddddd-1", 5), I("eeeeeeee-1", 40, [], { offHint: true })],
    partial: [I("ffffffff-1", 2, [1700])],
  });
  assert.deepEqual(bs.map((b) => [b.kind, b.all, b.floating.map((x) => x.id8)]), [
    ["not_built", 3, ["bbbbbbbb", "aaaaaaaa"]],
    ["built_off", 3, ["dddddddd"]],
    ["partial", 1, []],
  ]);
  assert.equal(floatingTotal(bs), 3);
  assert.equal(bs[0].floating[0].title, "決め bbbbbbbb-1", "題の【…】は外す");
});

t("束の題は毎晩同じ頭（重ねない）・件数を題に（柱の並べが数える）・next は古い順の上位と、やる事3つ", () => {
  const b = decisionBundles({ not_built: Array.from({ length: BRIDGE_TOP + 3 }, (_, i) => I(`${String(i).padStart(8, "0")}-x`, 100 - i)), built_off: [], partial: [] })[0];
  const title = decisionBundleTitle(b);
  assert.ok(title.startsWith(decisionBundleHead("not_built")));
  assert.ok(title.startsWith(DECISION_BRIDGE_HEAD));
  assert.match(title, /決め 15本のうち台帳の行の無い 15本/);
  const nx = decisionBundleNext(b, "12/27 02:00");
  assert.match(nx, /^\[12\/27 02:00 夜の数え・#1881 ②\] 台帳の行の無い決め 15本（古い順）: 00000000（100日）/);
  assert.match(nx, /・ほか 3本｜やる事: 1本ずつ ①作る物がある/);
  assert.match(nx, /札「決まりだけ」/); assert.match(nx, /kb-retire/);
});

t("夜の数えの結果から入力を作る: 作っていない物は作った日から日数・止めたままは数えの日数・台帳の行はそのまま", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  const inp = bridgeInputsOf({
    notBuilt: [{ d: { kbId: "aaaaaaaa-1", title: "決め A", createdAt: "2026-12-20T12:00:00Z" }, v: { ledger: [] } }],
    offByAge: [{ d: { kbId: "bbbbbbbb-1", title: "決め B" }, v: { ledger: [12], offHint: true }, days: 9 }],
    partial: [],
  }, now);
  assert.deepEqual(inp.not_built[0], { kbId: "aaaaaaaa-1", title: "決め A", days: 6, ledger: [], offHint: undefined });
  assert.deepEqual(inp.built_off[0], { kbId: "bbbbbbbb-1", title: "決め B", days: 9, ledger: [12], offHint: true });
  assert.match(decisionBridgeLine({ floating: 2, byKind: { not_built: 1, built_off: 1, partial: 0 }, created: [1900], updated: [], closed: [] }), /台帳の行の無い決め 2本（作っていない 1・作ったまま off 1・一部だけ 0）を柱3 の束に（作った 1: #1900/);
});

t("流れの点検 decision_floating: 0＝緑・1本でも＝赤・2日より古い＝赤（止まっている）・無い＝？／部品③ に結ぶ", () => {
  const now = Date.parse("2026-12-27T00:30:00Z");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "decision_floating")!;
  const f = (x: Partial<FlowFacts>) => ({ nowMs: now, ...x }) as FlowFacts;
  assert.equal(row.ledgerItem, 1881);
  assert.equal(row.judge(f({ decisionFloating: null })).state, "unknown");
  assert.equal(row.judge(f({ decisionFloating: { value: 0, n: 1850, day: "2026-12-27" } })).state, "ok");
  const b = row.judge(f({ decisionFloating: { value: 120, n: 1850, day: "2026-12-27" } }));
  assert.equal(b.state, "bad"); assert.match(b.why, /台帳の行の無い決め 120本（決め 1850本のうち/);
  assert.match(row.judge(f({ decisionFloating: { value: 0, n: 1850, day: "2026-12-23" } })).why, /から止まっている/);
  assert.ok(MECHANISM_PARTS.find((p) => p.no === "③")!.rows.includes("decision_floating"));
});

console.log(`decision-bridge（決めの台帳への橋）: ok ${ok}`);
