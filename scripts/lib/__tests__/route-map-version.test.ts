// scripts/lib/__tests__/route-map-version.test.ts — 地図の版・印の無い表の確かめ・表どうしの食い違い・版ごとに分ける（#1726・#1721・LLM 0・DB 0）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MAIN_ROUTE, ROUTE_BRANCHES, ROUTE_NODES } from "../../../app/lib/apply-route-map";
import {
  MAP_PIN_FILES, MAP_VERSION_RE, NO_MAP_VERSION, currentMapVersion, currentMapVocab, groupByMapVersion, mapDriftOf, mapVersionOf, mapVocabOf, oneMapVersionOf, pinNameOf,
  tableMapCheckOf, tableMapVersionOf, tableVocabVersionOf, type MapTurnLike,
} from "../route-map-version";
import { STATIONS, runLineOf, summarizeFit, type FitRow } from "../fit-loop";
import { fitLoopVerdict } from "../fit-loop-files";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };

// 小さな地図（説明の文や腕も持たせる＝版に入らない事を見る）
const nodes = () => ({
  inquiry: { name: "問い合わせ", signals: "初めて", aim: ["信用を頂く"], next: { label: "ご挨拶", aix: ["condition_hearing"] }, nextNode: "hearing" },
  hearing: { name: "条件ヒアリング", signals: "条件", aim: ["条件を聞き出す"], next: { label: "ピックアップ", aix: ["property_send"] }, nextNode: "won" },
  won: { name: "成約", signals: "成約", aim: [], next: { label: "（先）", aix: [] as string[] }, nextNode: null },
} as Record<string, { name: string; signals: string; aim: string[]; next: { label: string; aix: string[] }; nextNode: string | null; arms?: unknown[]; altNext?: { aix: string[] } }>);
const branches = () => ({
  silent: { name: "音信不通", meaning: "返事が止まった", next: { label: "追客", aix: ["follow_up"] } },
  declined: { name: "お断り", meaning: "断られた", next: { label: "受け止める", aix: [] as string[] } },
} as Record<string, { name: string; meaning: string; next: { label: string; aix: string[] } }>);
const MAIN = ["inquiry", "hearing"];

t("語の並び: 駅は本線の順→ほかは id の順・分かれ道は id の順・配列は写し", () => {
  const n = nodes();
  const v = mapVocabOf(n, branches(), MAIN);
  assert.deepEqual(v.stations.map((s) => s[0]), ["inquiry", "hearing", "won"]);
  assert.deepEqual(v.branches.map((b) => b[0]), ["declined", "silent"]);
  assert.deepEqual(v.stations[0], ["inquiry", "問い合わせ", ["condition_hearing"], "hearing", []]);
  n.inquiry.next.aix.push("x");
  assert.deepEqual(v.stations[0][2], ["condition_hearing"], "元の地図を後で触っても語は変わらない（写し）");
});

t("版: 同じ語なら同じ・駅の名／候補／次の駅／駅の追加／分かれ道の追加で変わる", () => {
  const base = mapVersionOf(mapVocabOf(nodes(), branches(), MAIN));
  assert.match(base, MAP_VERSION_RE);
  assert.equal(mapVersionOf(mapVocabOf(nodes(), branches(), MAIN)), base);
  const ch = (f: (n: ReturnType<typeof nodes>, b: ReturnType<typeof branches>) => void, main = MAIN) => { const n = nodes(), b = branches(); f(n, b); return mapVersionOf(mapVocabOf(n, b, main)); };
  assert.notEqual(ch((n) => { n.hearing.name = "条件の聞き取り"; }), base, "駅の名");
  assert.notEqual(ch((n) => { n.inquiry.next.aix = ["condition_hearing", "greeting"]; }), base, "駅の候補");
  assert.notEqual(ch((n) => { n.inquiry.next.aix = ["condition_hearing", "greeting"]; }), ch((n) => { n.inquiry.next.aix = ["greeting", "condition_hearing"]; }), "候補の並びも語のうち（1つ目が主）");
  assert.notEqual(ch((n) => { n.hearing.nextNode = "inquiry"; }), base, "次の駅");
  assert.notEqual(ch((n) => { n.inquiry.altNext = { aix: ["estimate_sheet"] }; }), base, "脇道の候補");
  assert.notEqual(ch((n) => { n.viewing_arrange_invited = { name: "内覧調整（誘った・日はまだ）", signals: "", aim: [], next: { label: "", aix: ["meeting_place"] }, nextNode: null }; }), base, "駅の追加（中の段を駅にした時）");
  assert.notEqual(ch((_n, b) => { b.viewing_lapsed = { name: "内覧が流れた", meaning: "", next: { label: "", aix: [] } }; }), base, "分かれ道の追加");
  assert.notEqual(ch(() => {}, ["hearing", "inquiry"]), base, "本線の順");
});

t("版: 説明の文（signals・label・aim・meaning）と腕（arms）では変わらない＝文の言い直しで表を分けない", () => {
  const base = mapVersionOf(mapVocabOf(nodes(), branches(), MAIN));
  const n = nodes(), b = branches();
  n.inquiry.signals = "言い直した"; n.inquiry.next.label = "言い直した"; n.inquiry.aim = ["関係をつなぐ"]; n.hearing.arms = [{ id: "a", trigger: "turn" }];
  b.silent.meaning = "言い直した"; b.silent.next.label = "言い直した";
  assert.equal(mapVersionOf(mapVocabOf(n, b, MAIN)), base);
});

t("今の地図: 版の形・語は ROUTE_NODES／ROUTE_BRANCHES／MAIN_ROUTE から・内覧予定と内覧後の腕（80ae74d26）を外しても同じ版", () => {
  const v = currentMapVersion();
  assert.match(v, MAP_VERSION_RE);
  assert.equal(v, mapVersionOf(mapVocabOf(ROUTE_NODES, ROUTE_BRANCHES, MAIN_ROUTE)));
  const cur = currentMapVocab();
  assert.equal(cur.stations.length, Object.keys(ROUTE_NODES).length);
  assert.equal(cur.branches.length, Object.keys(ROUTE_BRANCHES).length);
  const noArms = Object.fromEntries(Object.entries(ROUTE_NODES).map(([k, n]) => { const { arms: _a, ...rest } = n as typeof n & { arms?: unknown }; return [k, rest]; }));
  assert.ok(Object.values(ROUTE_NODES).some((n) => (n as { arms?: unknown[] }).arms?.length), "今の地図には腕のある駅がある（この試験の前提）");
  assert.equal(mapVersionOf(mapVocabOf(noArms as typeof ROUTE_NODES, ROUTE_BRANCHES, MAIN_ROUTE)), v, "腕は版に入らない＝腕を足す前に作った表（12/25 03:20）も今の版");
});

t("当てはめの輪の駅の一覧（fit-loop STATIONS）は今の地図の本線（申込・審査を除く）と id も名も同じ＝地図の駅が変われば止まる", () => {
  const main = MAIN_ROUTE.filter((k) => k !== "applying");
  assert.deepEqual(STATIONS.map(([k]) => k), [...main], "駅の id と並び（地図の駅が変わったら STATIONS を地図に合わせ、比べの表は版ごとに分かれる）");
  for (const [k, name] of STATIONS) assert.equal(name, ROUTE_NODES[k as keyof typeof ROUTE_NODES].name, `駅の名 ${k}`);
});

// 表の番
const turn = (i: number, o: Partial<MapTurnLike> = {}): MapTurnLike => ({ conv: `c${i % 3}`, at: new Date(Date.parse("2026-10-01T00:00:00Z") + i * 3_600_000).toISOString(), station: "inquiry", stationName: "問い合わせ", branch: null, branchName: null, mapNext: ["condition_hearing"], ...o });
const V = mapVocabOf(nodes(), branches(), MAIN);

t("印の無い表の確かめ: 駅・分かれ道の id と名が語と同じなら ok・名の欄が空の行は id だけ見る", () => {
  const xs = [turn(1), turn(2, { station: "hearing", stationName: "条件ヒアリング", branch: "silent", branchName: "音信不通" }), turn(3, { stationName: null }), turn(4, { station: null, stationName: null })];
  const c = tableMapCheckOf(xs, V);
  assert.equal(c.ok, true, JSON.stringify(c));
  assert.equal(c.stations, 2); assert.equal(c.branches, 1);
});

t("印の無い表の確かめ: 地図に無い駅・名の違う駅・地図に無い分かれ道・名の違う分かれ道を拾う", () => {
  const xs = [turn(1), turn(2, { station: "viewing_arrange_invited", stationName: "内覧調整（誘った）" }), turn(3, { station: "hearing", stationName: "条件の聞き取り" }),
    turn(4, { branch: "lapsed", branchName: "流れた" }), turn(5, { branch: "silent", branchName: "返事が止まった" })];
  const c = tableMapCheckOf(xs, V);
  assert.equal(c.ok, false);
  assert.deepEqual(c.unknownStation, ["viewing_arrange_invited"]);
  assert.deepEqual(c.stationNameDiff, ["hearing"]);
  assert.deepEqual(c.unknownBranch, ["lapsed"]);
  assert.deepEqual(c.branchNameDiff, ["silent"]);
});

t("表の版: 印があれば印（今と同じ／違う）・無ければ確かめて今の版・合わなければ表の語の札 t…（今の版と混ぜない）", () => {
  const cur = mapVersionOf(V);
  const ok = [turn(1), turn(2, { station: "hearing", stationName: "条件ヒアリング" })];
  const s1 = tableMapVersionOf({ mapVersion: cur }, ok, V);
  assert.equal(s1.how, "stamp"); assert.equal(s1.v, cur); assert.equal(s1.same, true);
  const s2 = tableMapVersionOf({ mapVersion: "m00000000" }, ok, V);
  assert.equal(s2.how, "stamp"); assert.equal(s2.v, "m00000000"); assert.equal(s2.same, false); assert.ok(s2.note.includes(cur), s2.note);
  const c = tableMapVersionOf({}, ok, V);
  assert.equal(c.how, "check"); assert.equal(c.v, cur); assert.equal(c.same, true);
  assert.equal(tableMapVersionOf({ mapVersion: "壊れた" }, ok, V).how, "check", "形の合わない印は印と見なさない");
  assert.equal(tableMapVersionOf(null, ok, V).how, "check");
  const bad = [turn(1, { station: "viewing_arrange_invited", stationName: "内覧調整（誘った）" })];
  const tb = tableMapVersionOf({}, bad, V);
  assert.equal(tb.how, "table"); assert.match(tb.v, /^t[0-9a-f]{8}$/); assert.notEqual(tb.v, cur); assert.equal(tb.same, false);
  assert.ok(tb.note.includes("viewing_arrange_invited"), tb.note);
  assert.equal(tableVocabVersionOf(bad), tb.v);
  assert.equal(tableVocabVersionOf([...bad].reverse()), tb.v, "番の並びに依らない");
});

t("表どうしの食い違い: 同じ番（会話＋時刻）だけで駅・分かれ道・候補の変化を数え、駅の移りを多い順に", () => {
  const before = [turn(1), turn(2), turn(3), turn(4, { station: "hearing" }), turn(9)];
  const after = [
    turn(1),
    turn(2, { station: "viewing_arrange_invited" }),
    turn(3, { station: "viewing_arrange_invited", mapNext: ["meeting_place"] }),
    turn(4, { station: "hearing", branch: "silent" }),
    turn(5),
  ];
  const d = mapDriftOf(before, after);
  assert.equal(d.common, 4, "片方にしか無い番（9 と 5）は数えない");
  assert.equal(d.changed, 3); assert.equal(d.station, 2); assert.equal(d.branch, 1); assert.equal(d.next, 1);
  assert.deepEqual(d.moves, [{ move: "inquiry→viewing_arrange_invited", n: 2 }]);
  const same = mapDriftOf(before, before);
  assert.equal(same.changed, 0); assert.equal(same.common, 5);
});

t("版ごとに分ける: 最初に出た順・欄の無い行は「版の欄なし」の組・1晩の版を1つに（混ざれば mixed:）", () => {
  const g = groupByMapVersion([{ mapV: "m1" }, { mapV: null }, { mapV: "m2" }, { mapV: "m1" }, {}]);
  assert.deepEqual(g.map((x) => [x.mapV, x.items.length]), [["m1", 2], [NO_MAP_VERSION, 2], ["m2", 1]]);
  assert.equal(oneMapVersionOf([]), null);
  assert.equal(oneMapVersionOf([null, undefined, ""]), null);
  assert.equal(oneMapVersionOf(["m1", "m1", null]), "m1");
  assert.equal(oneMapVersionOf(["m2", "m1"]), "mixed:m1+m2");
});

t("固定の写し: 置き場の名は <版>-<表を作った JST の日>・写すファイルは表の4つ", () => {
  assert.equal(pinNameOf("m1234abcd", "2026-12-24T18:20:14.602Z"), "m1234abcd-20261225", "UTC 18:20 は JST 翌日 03:20");
  assert.equal(pinNameOf("m1234abcd", "壊れた"), "m1234abcd-nodate");
  assert.deepEqual([...MAP_PIN_FILES], ["turns.jsonl", "convs.jsonl", "summary.json", "turn-outcomes.jsonl"]);
});

t("当てはめの輪: 行の版が晩の表と晩の1行に届き、流れの点検の1行にも出る（欄の無い古い行は —）", () => {
  const row = (mapV: string | null | undefined): FitRow => ({
    v: "v", sys: "s", night: "2026-12-25", group: "fit", conv: "c1", n: 1, at: "2026-10-01T00:00:00Z", step: "P0", blocks: [], model: "m", ok: false, err: "parse", ms: 1,
    usage: { in: 1, cached: 0, out: 1, reasoning: 0 }, usd: 0.001, ans: null, truth: { act: "reply:answer", picker: null, aim: [], scene: null, station: null }, score: null,
    ...(mapV === undefined ? {} : { mapV }),
  });
  const s = summarizeFit([row("m1234abcd"), row("m1234abcd")], { night: "2026-12-25", at: "2026-12-25T13:00:00Z" });
  assert.equal(s.mapV, "m1234abcd");
  assert.equal(runLineOf(s).mapV, "m1234abcd");
  assert.equal(summarizeFit([row("m1"), row("m2")], { night: "n", at: "a" }).mapV, "mixed:m1+m2");
  assert.equal(summarizeFit([row(undefined)], { night: "n", at: "a" }).mapV, null, "欄の無い古い行");
  const NOW = Date.parse("2026-12-25T14:00:00Z");
  const last = { ...runLineOf(s), at: new Date(NOW - 3_600_000).toISOString(), turns: 120, calls: 480, head: { P0: { kind1: 30, kind3: 60, button1: 20, bp1: 10, path1: 70 } } };
  assert.ok(fitLoopVerdict({ last, runs: 1 }, NOW).why.includes("地図の版 m1234abcd"));
  const { mapV: _m, ...old } = last;
  assert.ok(fitLoopVerdict({ last: old, runs: 1 }, NOW).why.includes("地図の版 —"));
});

// 台本の形（ソースを読む試験は \r?\n で切る＝合流の写し・毎晩の写しは CRLF・統括役 12/25 6e56238d4）
const src = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");
t("台本: 表を作る台本が版の印を押し、前の表との食い違いを数える", () => {
  const b = src("full-record-turns.ts");
  assert.ok(/mapVersion: currentMapVersion\(\)/.test(b), "summary に印");
  assert.ok(/mapDrift: mapDriftOf\(old, now\)/.test(b), "前の表との食い違い");
  assert.ok(/split\(\/\\r\?\\n\/\)/.test(b.split(/\r?\n/).find((l) => l.includes("const old = readFileSync(cmpPath")) ?? ""), "前の表の読みは CRLF でも切れる");
});
t("台本: 比べ（A0/A1・A2〜A7）と当てはめの輪が表の版を見出し・出力に書き、輪は行に版・同じ晩の続きで版が変われば止める", () => {
  const vc = src("rag-vector-compare.ts"), mc = src("rag-map-compare.ts"), fl = src("fit-loop.ts");
  for (const [name, s] of [["rag-vector-compare", vc], ["rag-map-compare", mc], ["fit-loop", fl]] as const) {
    assert.ok(/tableMapVersionOf\(summary, turns, currentMapVocab\(\)\)/.test(s), `${name}: 表の版を確かめる`);
    assert.ok(/地図の版 \$\{(tb\.)?map\.v\}/.test(s), `${name}: 見出しに版`);
  }
  assert.ok(/A2A7-\$\{jstDay\(snapshotMs\)\}-\$\{map\.v\}\.json/.test(vc), "A2〜A7 の出力の名に版");
  assert.ok(/A0A1-.*-\$\{map\.v\}\.json/.test(mc), "A0/A1 の出力の名に版");
  assert.ok(/mapV: tb\.map\.v/.test(fl), "輪の行に版");
  assert.ok(/今夜の行は地図の版/.test(fl), "同じ晩の続きで版が変われば止める");
  assert.ok(/groupByMapVersion\(lines\)/.test(fl), "--trend は版ごとに分ける");
  assert.ok(/function pin\(\)/.test(vc) && /MAP_PIN_FILES/.test(vc) && /pin\.json/.test(vc), "--pin で固定の写し");
  assert.ok(!/createClient|from\("/.test(vc.slice(vc.indexOf("function pin()"), vc.indexOf("function pin()") + 1500)), "写しは DB を読まない");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
