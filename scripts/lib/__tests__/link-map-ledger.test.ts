// scripts/lib/__tests__/link-map-ledger.test.ts — 連携の地図の上位の線を台帳の行に結び、効きを次の朝に数える（#797・純関数＋書く口・LLM 0・DB 0）
// 実行: npx tsx scripts/lib/__tests__/link-map-ledger.test.ts
// 2026-12-25 作業員W2（台帳 #797・統括役の完了の条件「毎朝の上位3つが次の朝までに台帳の行（持ち主つき）になり、つないだ線の効きを試験か見張りで確かめている」）:
//   形（繰り返しの中の分かれ道＋合流）を構造で止める: 分かれ道の順（前の朝の印 → この口の行 → スイッチの行 → 題にスイッチ名 → 題に鍵 → 作る）・閉じた行は重ねない・
//   効きの7つの分け（届いた／印なし／切れたまま／閉じたのに切れたまま／つないで閉じた／つながない訳で閉じた／地図に無い）・この口の行だけ自動で閉じる・
//   閉じても印を残す（戻りを拾う）・同じ一言は2度書かない・12/24 晩の上位3の形（#1221・#1565・#696）・self-improve の口（全部の回・--write・止める env・頁読み）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  mapFileUsable, topLinesOf, hasWord, lineKeysOf, tagIdsOf, tagSwitchesOf, matchLedgerRow, noteOfLine, ownTitleOf, planLinkMapLedger, writeLinkMapLedger, linkMapLedgerLines, linkMapCoreRows,
  NOTE_TAG, EFFECT_TAG, OWN_HEAD, CUT_STATUS, STATION_OF_STATUS, STATUS_JA, EFFECT_JA, TOP_N, LINK_MAP_LEDGER_KB,
  type MapFile, type MapLineLite, type LedgerLite, type LinkPlan,
} from "../link-map-ledger";
import { mergeNextStep, titleHeadOf, HEAD_MIN_CHARS } from "../ledger-dedup";

let pass = 0, fail = 0;
let chain: Promise<void> = Promise.resolve();
function t(name: string, fn: () => void | Promise<void>) {
  chain = chain.then(async () => { try { await fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`); } });
}
const h = (s: string) => { chain = chain.then(() => { console.log(s); }); };

const NOW = Date.parse("2026-12-25T22:00:00Z"); // 12/26 7:00 JST
const AT = "2026-12-25T13:08:55.384Z"; // 12/25 22:08 JST（9時間前）
const line = (id: string, status: string, switches: string[] = [], reach: MapLineLite["reach"] = null, kind?: string): MapLineLite =>
  ({ id, kind: kind ?? (id.startsWith("kb:") ? "decision" : id.startsWith("conductor:") ? "conductor" : "material"), name: `${id} の名前`, status, why: `${id} の訳`, switches, reach });
const mapOf = (rows: MapLineLite[], topIds: string[], o: Partial<MapFile> = {}): MapFile =>
  ({ at: AT, small: false, days: 7, turns: 176, rows, summary: { top: topIds.map((id) => { const r = rows.find((x) => x.id === id)!; return { id, kind: r.kind, name: r.name, status: r.status, why: r.why, score: 5 }; }) }, ...o });
const row = (id: number, title: string, stage = "todo", o: Partial<LedgerLite> = {}): LedgerLite => ({ id, title, stage, owner: "作業員W2", switch_name: null, next_step: null, ...o });

// 12/24 晩の上位3の形（本物の地図の id とスイッチ・台帳の行の題の形）
const R1224 = [
  line("kb:560e73c8", "off", ["BRAIN_PRIORITY_KB_SITUATION"], { n: 176, hit: 0, rate: 0 }),
  line("kb:900059a6", "off", ["FAR_MOVE_IN_CONTACT"], null),
  line("conductor:aix_desk", "off", ["AIX_DESK_COMMAND"], { n: 176, hit: 56, rate: 0.318 }),
  line("conductor:compose_plan", "not_reached", ["COMPOSE_SENTENCE_PLAN"], { n: 176, hit: 0, rate: 0 }),
  line("conductor:brain", "live", [], { n: 176, hit: 170, rate: 0.97 }),
];
const L1224 = [
  row(696, "統括の受け持ち 訴求: 使うが欠け（conductor.aix_desk）", "todo", { owner: "統括役" }),
  row(1221, "BRAIN_PRIORITY_KB_SITUATION: 2026-12-01 作業員L（#902）: 竹内さんの決め（P1）を状況で引く", "built_off", { switch_name: "BRAIN_PRIORITY_KB_SITUATION" }),
  row(1565, "決めが届かない 20123（q665）: 入居が1年先の時期をもう伝えた物件 AIX の後のお礼だけの番で、AI が新着の約束を足す（決め 900059a6 を前の通で果たした事が番の状況に届かない）", "todo", { owner: "作業員W1" }),
  row(1700, "brain-core の読みの量を測る（統括の役 brain の材料）", "todo"),
];

h("控えと上位");
t("控えが使えるか: 無い・時刻なし・36時間より古い・昼の小さい読みは使わない（台帳に触れない）・9時間前は使う", () => {
  assert.equal(mapFileUsable(null, NOW).ok, false);
  assert.equal(mapFileUsable({ rows: [], summary: { top: [] } }, NOW).ok, false);
  const stale = mapFileUsable(mapOf(R1224, [], { at: "2026-12-24T09:00:00Z" }), NOW);
  assert.equal(stale.ok, false); assert.match((stale as { why: string }).why, /古い/);
  const small = mapFileUsable(mapOf(R1224, [], { small: true }), NOW);
  assert.equal(small.ok, false); assert.match((small as { why: string }).why, /小さい読み/);
  const ok = mapFileUsable(mapOf(R1224, []), NOW);
  assert.equal(ok.ok, true); assert.ok((ok as { ageH: number }).ageH > 8 && (ok as { ageH: number }).ageH < 10);
});
t("上位 n 本: top の順・つながっていない線だけ・同じ線は1回・地図の行のスイッチと届きを付ける", () => {
  const m = mapOf(R1224, ["kb:560e73c8", "kb:560e73c8", "conductor:brain", "kb:900059a6", "conductor:aix_desk", "conductor:compose_plan"]);
  const top = topLinesOf(m);
  assert.deepEqual(top.map((x) => x.id), ["kb:560e73c8", "kb:900059a6", "conductor:aix_desk"]);
  assert.equal(TOP_N, 3);
  assert.deepEqual(top[0].switches, ["BRAIN_PRIORITY_KB_SITUATION"]);
  assert.deepEqual(top[2].reach, { n: 176, hit: 56, rate: 0.318 });
  assert.equal(topLinesOf(m, 4)[3].id, "conductor:compose_plan");
  for (const s of CUT_STATUS) assert.ok(STATION_OF_STATUS[s], `つながっていない状態 ${s} に持ち場がある`);
});

h("鍵と印");
t("語の当て方: 前後が英数字・_ なら当てない（AIX_DESK_COMMAND は AIX_DESK_COMMAND_X に当たらない・aix_desk は aix_desk_cards に当たらない）", () => {
  assert.equal(hasWord("統括の受け持ち 訴求: 使うが欠け（conductor.aix_desk）", "conductor.aix_desk"), true);
  assert.equal(hasWord("AIX_DESK_COMMAND_X を足す", "AIX_DESK_COMMAND"), false);
  assert.equal(hasWord("cron aix_desk_cards の網", "aix_desk"), false);
  assert.equal(hasWord("決め 900059a6 を前の通で", "900059a6"), true);
  assert.equal(hasWord("x900059a6", "900059a6"), false);
  assert.equal(hasWord("", "A"), false); assert.equal(hasWord("A", ""), false);
});
t("線の鍵: 統括の役は conductor.<鍵>／conductor:<鍵> だけ（裸の brain は brain-core の題に当てない）・決めは id8・材料はスイッチ名", () => {
  assert.deepEqual(lineKeysOf(line("conductor:brain", "off")).titleKeys, ["conductor.brain", "conductor:brain"]);
  assert.deepEqual(lineKeysOf(line("kb:560e73c8", "off", ["A_B", "A_B", " "])).titleKeys, ["560e73c8"]);
  assert.deepEqual(lineKeysOf(line("kb:560e73c8", "off", ["A_B", "A_B", " "])).switches, ["A_B"]);
  assert.deepEqual(lineKeysOf(line("sw:ACK_SOFT_NEXT", "off", ["ACK_SOFT_NEXT"])).titleKeys, ["ACK_SOFT_NEXT"]);
  assert.equal(matchLedgerRow(line("conductor:brain", "not_reached"), L1224), null, "brain-core の題に当てない");
});
t("印: 次の一手の「連携の地図の上位 <id>」を全部・効きの一言（連携の地図の効き）は数えない・同じ id は1回", () => {
  const ns = `12/26 ${EFFECT_TAG} kb:aaaa1111: 線が生きている／前: 12/25 ${NOTE_TAG} kb:560e73c8（off・X）: …／前: ${NOTE_TAG} conductor:aix_desk（off）／${NOTE_TAG} kb:560e73c8（off）`;
  assert.deepEqual(tagIdsOf(ns), ["kb:560e73c8", "conductor:aix_desk"]);
  assert.deepEqual(tagIdsOf(null), []);
  assert.deepEqual(tagIdsOf(noteOfLine(line("sw:ACK_SOFT_NEXT", "off", ["ACK_SOFT_NEXT"]))), ["sw:ACK_SOFT_NEXT"]);
});
t("一言と題: 同じ線・同じ状態なら毎朝同じ一言（mergeNextStep が2度書かない）・状態が変われば別の一言・この口の題の頭は12字以上で線ごとに違う", () => {
  const a = noteOfLine(R1224[0]), b = noteOfLine({ ...R1224[0] });
  assert.equal(a, b);
  assert.notEqual(noteOfLine({ ...R1224[0], status: "not_reached" }), a);
  const once = mergeNextStep("前の一手", a, "12/26")!;
  assert.equal(mergeNextStep(once, a, "12/27"), null);
  const t1 = titleHeadOf(ownTitleOf(R1224[1])), t2 = titleHeadOf(ownTitleOf(R1224[3]));
  assert.equal(t1, `${OWN_HEAD}kb:900059a6`);
  assert.ok(t1.length >= HEAD_MIN_CHARS && t2.length >= HEAD_MIN_CHARS && t1 !== t2);
});

h("分かれ道（行に結ぶ）");
t("12/24 晩の上位3: #1221（スイッチの行）・#1565（題に決めの id）・#696（題に conductor.aix_desk）＝3つとも重ねる・作らない", () => {
  const m = mapOf(R1224, ["kb:560e73c8", "kb:900059a6", "conductor:aix_desk"]);
  const p = planLinkMapLedger({ map: m, rows: L1224 });
  assert.deepEqual(p.items.map((x) => [x.line.id, x.action, x.rowId, x.by]), [["kb:560e73c8", "merge", 1221, "switch"], ["kb:900059a6", "merge", 1565, "key"], ["conductor:aix_desk", "merge", 696, "key"]]);
  assert.deepEqual(p.items.map((x) => x.owner), ["作業員W2", "作業員W1", "統括役"], "重ねる行は行の持ち主のまま");
});
t("分かれ道の順: 前の朝の印 → この口の行 → スイッチの行 → 題にスイッチ名 → 同じスイッチの印 → 題に鍵（先の物があれば後の物に行かない）", () => {
  const l = line("kb:12345678", "off", ["SW_ONE"]);
  const rows = [
    row(10, "決め 12345678 の話", "todo"),
    row(9, "別の線の行", "todo", { next_step: `12/25 ${NOTE_TAG} conductor:other（off・SW_ONE・SW_X）: …` }),
    row(11, "SW_ONE の段を上げる", "todo"),
    row(12, "別の題", "built_off", { switch_name: "SW_ONE" }),
    row(13, `${OWN_HEAD}kb:12345678（off・SW_ONE）名前`, "todo", { owner: "統括役" }),
    row(14, "別の題2", "building", { next_step: `12/25 ${NOTE_TAG} kb:12345678（off・SW_ONE）: …` }),
  ];
  const at = (n: number) => { const m = matchLedgerRow(l, rows.slice(0, n)); return [m?.row.id, m?.by]; };
  assert.deepEqual(at(6), [14, "tag"]);
  assert.deepEqual(at(5), [13, "own"]);
  assert.deepEqual(at(4), [12, "switch"]);
  assert.deepEqual(at(3), [11, "switch_in_title"]);
  assert.deepEqual(at(2), [9, "tag_switch"]);
  assert.deepEqual(at(1), [10, "key"]);
  assert.equal(matchLedgerRow(l, []), null);
});
t("印のスイッチ: 印の（状態・スイッチ…）からスイッチ名だけ（状態・スイッチなしは入れない）", () => {
  assert.deepEqual(tagSwitchesOf(`12/26 ${NOTE_TAG} conductor:aix_desk（off・AIX_DESK_COMMAND）: …／前: ${NOTE_TAG} kb:11112222（届かず・SW_A・SW_B・SW_C）`), ["AIX_DESK_COMMAND", "SW_A", "SW_B", "SW_C"]);
  assert.deepEqual(tagSwitchesOf(`${NOTE_TAG} kb:11112222（道なし・スイッチなし）`), []);
  assert.deepEqual(tagSwitchesOf(noteOfLine(line("conductor:x", "off", ["OFF_SW"]))), ["OFF_SW"]);
  assert.deepEqual(tagSwitchesOf(`${EFFECT_TAG} kb:11112222: 線が生きている`), []);
});
t("同じ朝の寄せ: 先の上位が重ねた行（#696）に、同じスイッチの後の上位（sw:AIX_DESK_COMMAND）も寄る・作る行が同じスイッチなら1行に join", () => {
  const rs = [...R1224, line("sw:AIX_DESK_COMMAND", "off", ["AIX_DESK_COMMAND"])];
  const p = planLinkMapLedger({ map: mapOf(rs, ["conductor:aix_desk", "sw:AIX_DESK_COMMAND"]), rows: L1224 });
  assert.deepEqual(p.items.map((x) => [x.action, x.rowId, x.by]), [["merge", 696, "key"], ["merge", 696, "tag_switch"]]);
  const two = [line("kb:d0000001", "off", ["SAME_SW"]), line("sw:SAME_SW", "off", ["SAME_SW"]), line("kb:d0000003", "off", ["OTHER_SW"])];
  const q = planLinkMapLedger({ map: mapOf(two, ["kb:d0000001", "sw:SAME_SW", "kb:d0000003"]), rows: [], ownerOf: () => "統括役" });
  // 作る行の題にスイッチ名が入る（ownTitleOf）ので、同じ朝の後の上位は「題にスイッチ名」で寄る
  assert.deepEqual(q.items.map((x) => [x.action, x.joinRank ?? null, x.by]), [["create", null, null], ["join", 1, "switch_in_title"], ["create", null, null]]);
  assert.match(linkMapLedgerLines(q, null, AT)[2], /上位1 と同じ行（題にスイッチ名）（--write で書く）$/);
  // 台帳にある行は今朝の計画の行より先（台帳の行があればそちら）
  const r2 = planLinkMapLedger({ map: mapOf(two, ["kb:d0000001", "sw:SAME_SW"]), rows: [row(50, "SAME_SW の段", "on")] });
  assert.deepEqual(r2.items.map((x) => [x.action, x.rowId]), [["merge", 50], ["merge", 50]]);
});
t("閉じた行（done・dropped）には重ねない・同じ分け方の中は動いている段（building → todo → built_off → on）・同じ段は古い id", () => {
  const l = line("sw:SW_TWO", "off", ["SW_TWO"]);
  assert.equal(matchLedgerRow(l, [row(1, "x", "done", { switch_name: "SW_TWO" }), row(2, "y", "dropped", { switch_name: "SW_TWO" })]), null);
  const rs = [row(5, "a", "on", { switch_name: "SW_TWO" }), row(4, "b", "built_off", { switch_name: "SW_TWO" }), row(9, "c", "todo", { switch_name: "SW_TWO" }), row(7, "d", "todo", { switch_name: "SW_TWO" })];
  assert.equal(matchLedgerRow(l, rs)?.row.id, 7);
  assert.equal(matchLedgerRow(l, [...rs, row(30, "e", "building", { switch_name: "SW_TWO" })])?.row.id, 30);
  assert.equal(matchLedgerRow(l, rs.slice(0, 2))?.row.id, 4);
});
t("無い線は作る: 題はこの口の頭・持ち主は持ち場（off／no_path＝統括役・not_reached＝作業員W1）を ownerOf に通す", () => {
  const m = mapOf([line("kb:aaaa0001", "off", ["X_ONE"]), line("conductor:compose_plan", "not_reached", ["COMPOSE_SENTENCE_PLAN"]), line("kb:aaaa0003", "no_path")], ["kb:aaaa0001", "conductor:compose_plan", "kb:aaaa0003"]);
  const seen: string[] = [];
  const p = planLinkMapLedger({ map: m, rows: [], ownerOf: (o) => { seen.push(o); return o === "作業員W1" ? "作業員W1" : "統括役"; } });
  assert.deepEqual(p.items.map((x) => [x.action, x.owner]), [["create", "統括役"], ["create", "作業員W1"], ["create", "統括役"]]);
  assert.deepEqual(seen, ["統括役", "作業員W1", "統括役"]);
  assert.ok(p.items.every((x) => titleHeadOf(x.title) === `${OWN_HEAD}${x.line.id}`));
  // ownerOf が今いない名前を統括役に読み替える形（live-owner の表が古い枝）でも統括役に落ちる
  assert.equal(planLinkMapLedger({ map: m, rows: [], ownerOf: () => "統括役" }).items[1].owner, "統括役");
});

h("効き（次の朝）");
const tagged = (id: number, lineId: string, stage: string, own = false, extra = ""): LedgerLite =>
  row(id, own ? `${OWN_HEAD}${lineId}（off・X）名前` : `人の行 ${id}`, stage, { next_step: `12/25 ${NOTE_TAG} ${lineId}（off・X）: …${extra}` });
t("7つの分け: 届いた／印なし／切れたまま／閉じたのに切れたまま（done だけ）／つないで閉じた／つながない訳で閉じた（dropped は赤にしない）／地図に無い", () => {
  const rows = [
    line("kb:e0000001", "live", ["S1"], { n: 100, hit: 20 }), line("kb:e0000002", "code", ["S2"]), line("kb:e0000003", "off", ["S3"]),
    line("kb:e0000004", "off", ["S4"]), line("kb:e0000005", "partial", ["S5"], { n: 100, hit: 3 }), line("kb:e0000006", "off", ["S6"]),
    line("kb:e0000008", "live", ["S8"], { n: 100, hit: 0 }),
  ];
  const led = [tagged(1, "kb:e0000001", "todo"), tagged(2, "kb:e0000002", "todo"), tagged(3, "kb:e0000003", "todo"), tagged(4, "kb:e0000004", "done"),
    tagged(5, "kb:e0000005", "done"), tagged(6, "kb:e0000006", "dropped"), tagged(7, "kb:e0000007", "todo"), tagged(8, "kb:e0000008", "todo")];
  const p = planLinkMapLedger({ map: mapOf(rows, []), rows: led });
  assert.deepEqual(p.effects.map((e) => [e.rowId, e.verdict]), [[1, "connected"], [2, "unmeasured"], [3, "still_cut"], [4, "closed_but_cut"], [5, "closed_ok"], [6, "dropped"], [7, "gone"], [8, "unmeasured"]]);
  assert.equal(Object.keys(EFFECT_JA).length, 7);
  // 人の行は閉じない（一言だけ）・地図に無い線は人の行には書かない
  assert.deepEqual(p.closes, []);
  assert.deepEqual(p.effectNotes.map((e) => e.id), [1, 2, 8]);
  assert.match(p.effectNotes[0].note, new RegExp(`^${EFFECT_TAG} kb:e0000001: 線が生きている（届き 20/100番）→ つないだなら閉じてよい`));
  assert.deepEqual(tagIdsOf(p.effectNotes.map((e) => e.note).join("／")), [], "効きの一言は印に数えない");
});
t("この口の行だけ自動で閉じる: 印の線が全部届いた時だけ（1本でも切れていれば一言だけ）・地図に無い線はこの口の行に一言", () => {
  const rows = [line("kb:f0000001", "live", ["S1"], { n: 50, hit: 5 }), line("kb:f0000002", "off", ["S2"])];
  const own1 = tagged(21, "kb:f0000001", "todo", true);
  const own2 = { ...tagged(22, "kb:f0000001", "todo", true), next_step: `${NOTE_TAG} kb:f0000001（off）／${NOTE_TAG} kb:f0000002（off）` };
  const own3 = tagged(23, "kb:f0000009", "todo", true);
  const p = planLinkMapLedger({ map: mapOf(rows, []), rows: [own1, own2, own3] });
  assert.deepEqual(p.closes.map((c) => c.id), [21]);
  assert.match(p.closes[0].why, /届き 5\/50番/);
  assert.deepEqual(p.effectNotes.map((e) => e.id), [22, 23]);
  assert.match(p.effectNotes[1].note, /地図に無い/);
});
t("今朝の上位に入った線（つながっていない）は効きで閉じない＝上位の重ねと効きは食い違わない", () => {
  const rows = [line("kb:c0000001", "off", ["SC"])];
  const p = planLinkMapLedger({ map: mapOf(rows, ["kb:c0000001"]), rows: [tagged(31, "kb:c0000001", "todo", true)] });
  assert.deepEqual(p.items.map((x) => [x.action, x.rowId, x.by]), [["merge", 31, "tag"]]);
  assert.deepEqual(p.closes, []);
  assert.deepEqual(p.effects.map((e) => e.verdict), ["still_cut"]);
});

h("書く口（偽の DB）");
type FakeRow = { id: number; next_step: string | null; stage?: string };
function fakeSb(rows: Map<number, FakeRow>, o: { failInsert?: boolean; failRead?: number } = {}) {
  const log = { updates: [] as Array<Record<string, unknown>>, inserts: [] as Array<Record<string, unknown>>, events: [] as Array<Record<string, unknown>>, reads: 0 };
  let nextId = 9000;
  const sb = {
    from(table: string) {
      return {
        select(_c: string) {
          let id = -1;
          const q = { eq(_k: string, v: number) { id = v; return q; }, limit(_n: number) { log.reads++; const r = rows.get(id); if (o.failRead === id) return Promise.resolve({ data: null, error: { message: "読めない" } }); return Promise.resolve({ data: r ? [{ id: r.id, next_step: r.next_step }] : [], error: null }); } };
          return q;
        },
        update(patch: Record<string, unknown>) { return { eq(_k: string, v: number) { log.updates.push({ id: v, ...patch }); const r = rows.get(v); if (r) Object.assign(r, patch); return Promise.resolve({ error: null }); } }; },
        insert(r: Record<string, unknown>) {
          if (table === "work_item_events") { log.events.push(r); return Promise.resolve({ error: null }); }
          return { select(_c: string) { return { single() { if (o.failInsert) return Promise.resolve({ data: null, error: { message: "入れられない" } }); const id = nextId++; log.inserts.push({ id, ...r }); rows.set(id, { id, next_step: String(r.next_step), stage: String(r.stage) }); return Promise.resolve({ data: { id }, error: null }); } }; } };
        },
      };
    },
  };
  return { sb, log };
}
t("重ねる: next_step の頭に一言（前の一手は「／前:」で残す）・2回目の朝は同じ一言を書かない（skipped）", async () => {
  const m = mapOf(R1224, ["kb:560e73c8", "kb:900059a6", "conductor:aix_desk"]);
  const p = planLinkMapLedger({ map: m, rows: L1224 });
  const db = new Map<number, FakeRow>([[1221, { id: 1221, next_step: "【12/10 夜の一括】" }], [1565, { id: 1565, next_step: "12/24 W1 が読んだ" }], [696, { id: 696, next_step: null }]]);
  const { sb, log } = fakeSb(db);
  const r1 = await writeLinkMapLedger(sb as never, p, NOW);
  assert.deepEqual([...r1.merged].sort((a, b) => a - b), [696, 1221, 1565]);
  assert.equal(r1.created.length, 0); assert.equal(r1.failed, 0);
  assert.match(String(db.get(1221)!.next_step), new RegExp(`^12/26 ${NOTE_TAG} kb:560e73c8（off・BRAIN_PRIORITY_KB_SITUATION）.*／前: 【12/10 夜の一括】$`));
  assert.ok(String(db.get(696)!.next_step).startsWith(`12/26 ${NOTE_TAG} conductor:aix_desk`));
  const r2 = await writeLinkMapLedger(sb as never, p, NOW + 86_400_000);
  assert.deepEqual([r2.merged.length, r2.skipped, r2.failed], [0, 3, 0]);
  assert.equal(log.updates.length, 3, "2回目は書かない");
  assert.equal(log.events.length, 0, "重ねる時は assign の記録を足さない");
});
t("作る: origin=found_gap・todo・持ち主・kb_ids・次の一手に印（次の朝に印で見つかる）・assign の記録・入れられない時は failed", async () => {
  const m = mapOf([line("kb:aaaa0001", "off", ["X_ONE"])], ["kb:aaaa0001"]);
  const p = planLinkMapLedger({ map: m, rows: [], ownerOf: () => "統括役" });
  const db = new Map<number, FakeRow>();
  const { sb, log } = fakeSb(db);
  const r = await writeLinkMapLedger(sb as never, p, NOW);
  assert.deepEqual(r.created, [{ id: 9000, lineId: "kb:aaaa0001" }]);
  const ins = log.inserts[0];
  assert.deepEqual([ins.origin, ins.stage, ins.owner, ins.area], ["found_gap", "todo", "統括役", "連携"]);
  assert.deepEqual(ins.kb_ids, [...LINK_MAP_LEDGER_KB]);
  assert.deepEqual(tagIdsOf(String(ins.next_step)), ["kb:aaaa0001"]);
  assert.match(String(ins.done_definition), /自動で閉じる/);
  assert.equal(log.events.length, 1); assert.match(String(log.events[0].note), /#797/);
  // 次の朝: 作った行は印でも題の頭でも同じ線に当たる（もう1行作らない）
  const next = planLinkMapLedger({ map: m, rows: [{ id: 9000, title: String(ins.title), stage: "todo", owner: "統括役", switch_name: null, next_step: String(ins.next_step) }] });
  assert.deepEqual(next.items.map((x) => [x.action, x.rowId, x.by]), [["merge", 9000, "tag"]]);
  const bad = await writeLinkMapLedger(fakeSb(new Map(), { failInsert: true }).sb as never, p, NOW);
  assert.deepEqual([bad.created.length, bad.failed], [0, 1]);
});
t("join の書き: 1行だけ作り、寄せた上位の一言も次の一手に入れる（両方の線が created に入る・次の朝は両方とも印で同じ行）", async () => {
  const two = [line("kb:d0000001", "off", ["SAME_SW"]), line("sw:SAME_SW", "off", ["SAME_SW"])];
  const m = mapOf(two, ["kb:d0000001", "sw:SAME_SW"]);
  const q = planLinkMapLedger({ map: m, rows: [], ownerOf: () => "統括役" });
  const db = new Map<number, FakeRow>();
  const { sb, log } = fakeSb(db);
  const r = await writeLinkMapLedger(sb as never, q, NOW);
  assert.equal(log.inserts.length, 1);
  assert.deepEqual(r.created, [{ id: 9000, lineId: "kb:d0000001" }, { id: 9000, lineId: "sw:SAME_SW" }]);
  assert.deepEqual(tagIdsOf(String(log.inserts[0].next_step)).sort(), ["kb:d0000001", "sw:SAME_SW"]);
  assert.match(String(log.events[0].note), /上位1・2/);
  assert.deepEqual(linkMapCoreRows(q, r)[0], { metric: "core:link_map_top_owned", value: 2, n: 2 });
  const next = planLinkMapLedger({ map: m, rows: [{ id: 9000, title: String(log.inserts[0].title), stage: "todo", owner: "統括役", switch_name: null, next_step: String(log.inserts[0].next_step) }] });
  assert.deepEqual(next.items.map((x) => [x.action, x.rowId, x.by]), [["merge", 9000, "tag"], ["merge", 9000, "tag"]]);
});
t("閉じる: この口の行で線が届いたら done・前の次の一手（印）は残す＝線が切れ直したら次の朝に「閉じたのに切れたまま」で拾う", async () => {
  const l1 = line("kb:b0000001", "off", ["SB"]);
  const created = planLinkMapLedger({ map: mapOf([l1], ["kb:b0000001"]), rows: [], ownerOf: () => "統括役" });
  const db = new Map<number, FakeRow>();
  const { sb, log } = fakeSb(db);
  await writeLinkMapLedger(sb as never, created, NOW);
  const own: LedgerLite = { id: 9000, title: String(log.inserts[0].title), stage: "todo", owner: "統括役", switch_name: null, next_step: db.get(9000)!.next_step };
  // 2日目: 線が届いた
  const live = mapOf([{ ...l1, status: "live", reach: { n: 80, hit: 9 } }], []);
  const p2 = planLinkMapLedger({ map: live, rows: [own] });
  assert.deepEqual(p2.closes.map((c) => c.id), [9000]);
  const r2 = await writeLinkMapLedger(sb as never, p2, NOW + 86_400_000);
  assert.deepEqual(r2.closed, [9000]);
  const up = log.updates.find((u) => u.id === 9000 && u.stage === "done")!;
  assert.ok(up && String(up.next_step).includes("点検で線が届いた") && String(up.next_step).includes("／前: "));
  assert.deepEqual(tagIdsOf(String(up.next_step)), ["kb:b0000001"], "閉じても印が残る");
  assert.ok(log.events.some((e) => e.to_stage === "done"));
  // 3日目: 線が切れ直した → 赤
  const p3 = planLinkMapLedger({ map: mapOf([l1], []), rows: [{ ...own, stage: "done", next_step: String(up.next_step) }] });
  assert.deepEqual(p3.effects.map((e) => e.verdict), ["closed_but_cut"]);
  assert.match(linkMapLedgerLines(p3, null, AT).join("\n"), /🔴 閉じたのに切れたまま 1（#9000 kb:b0000001）/);
});
t("読めない行は failed に数えて他を続ける", async () => {
  const m = mapOf(R1224, ["kb:560e73c8", "kb:900059a6"]);
  const p = planLinkMapLedger({ map: m, rows: L1224 });
  const db = new Map<number, FakeRow>([[1221, { id: 1221, next_step: "a" }], [1565, { id: 1565, next_step: "b" }]]);
  const r = await writeLinkMapLedger(fakeSb(db, { failRead: 1221 }).sb as never, p, NOW);
  assert.deepEqual([r.merged, r.failed], [[1565], 1]);
});

h("朝の1枚と芯の行");
t("朝の行: 見出しは「### 芯:」（並べ直しの節）・上位ごとに行と分かれ道・効きの7つ・書いた後は一言を足した／もうある・作れなければ 🔴", () => {
  const m = mapOf(R1224, ["kb:560e73c8", "kb:900059a6", "conductor:aix_desk"]);
  const p = planLinkMapLedger({ map: m, rows: L1224 });
  const ls = linkMapLedgerLines(p, null, AT);
  assert.match(ls[0], /^### 芯: 連携の地図の上位3の台帳（#797・地図 12-25 22:08/);
  assert.equal(ls[1], "- 上位1 kb:560e73c8（off・BRAIN_PRIORITY_KB_SITUATION）→ #1221 作業員W2（built_off・スイッチの行）");
  assert.equal(ls[3], "- 上位3 conductor:aix_desk（off・AIX_DESK_COMMAND）→ #696 統括役（todo・題に鍵）");
  assert.match(ls[4], /印のある行はまだ無い/);
  const done = linkMapLedgerLines(p, { merged: [1221], created: [], closed: [], noted: [], skipped: 2, failed: 1 }, AT);
  assert.match(done[1], /・一言を足した）$/); assert.match(done[2], /・一言はもうある）$/);
  assert.match(done.at(-1)!, /🔴 台帳に書けなかった 1件/);
  const c = planLinkMapLedger({ map: mapOf([line("kb:aaaa0001", "off")], ["kb:aaaa0001"]), rows: [] });
  assert.match(linkMapLedgerLines(c, null, AT)[1], /行を作る 統括役（--write で書く）$/);
  assert.match(linkMapLedgerLines(c, { merged: [], created: [], closed: [], noted: [], skipped: 0, failed: 1 }, AT)[1], /🔴 行を作れなかった/);
  assert.match(linkMapLedgerLines(planLinkMapLedger({ map: mapOf([], []), rows: [] }), null, null)[1], /つながっていない線なし/);
  assert.ok(Object.values(STATUS_JA).length === 7);
});
t("芯の行: core:link_map_top_owned＝上位のうち行がある本数（作る行は書いた後だけ数える）・core:link_map_closed_but_cut", () => {
  const m = mapOf([...R1224, line("kb:aaaa0001", "off")], ["kb:560e73c8", "kb:aaaa0001", "conductor:aix_desk"]);
  const p: LinkPlan = planLinkMapLedger({ map: m, rows: L1224 });
  assert.deepEqual(linkMapCoreRows(p, null), [{ metric: "core:link_map_top_owned", value: 2, n: 3 }, { metric: "core:link_map_closed_but_cut", value: 0, n: 0 }]);
  assert.equal(linkMapCoreRows(p, { merged: [], created: [{ id: 1, lineId: "kb:aaaa0001" }], closed: [], noted: [], skipped: 0, failed: 0 })[0].value, 3);
  assert.equal(linkMapCoreRows(p, { merged: [], created: [], closed: [], noted: [], skipped: 0, failed: 1 })[0].value, 2, "作れなかった行は数えない");
});

h("self-improve の口（ソースの形・\\r?\\n で分ける）");
t("全部の回だけ（doChecks && doCore）・止める LINK_MAP_LEDGER=off・書くのは flag(\"write\") の時だけ・開いた行は頁読み（.range）・重点の型の台帳の後・芯の行に足す", () => {
  const si = readFileSync(join(__dirname, "..", "..", "self-improve.ts"), "utf8").split(/\r?\n/);
  const at = (re: RegExp) => si.findIndex((l) => re.test(l));
  const gate = at(/doChecks && doCore && .*LINK_MAP_LEDGER/);
  assert.ok(gate > 0, "口がある");
  assert.ok(at(/doChecks && doCore && .*POINTER_KIND_LEDGER/) < gate, "重点の型の台帳の後");
  const body = si.slice(gate, gate + 25).join("\n");
  assert.match(body, /flag\("write"\) \? await lm\.writeLinkMapLedger/);
  assert.match(body, /fetchAllRowsResult<[^>]+>\(\(a, b\) => sb\.from\("work_items"\)\.select\("id,title,stage,owner,switch_name"\)\.not\("stage", "in", "\(done,dropped\)"\)\.order\("id"\)\.range\(a, b\)/);
  assert.doesNotMatch(body, /\.limit\((?:[2-9]\d{3}|1\d{3}\d*|[1-9]\d{4,})\)/, "1,000超の limit を使わない");
  assert.match(body, /coreRows\.push\(\.\.\.lm\.linkMapCoreRows\(plan, res\)\)/);
  assert.match(body, /ownerOf: \(o\) => currentOwnerOf\(o\)/);
  assert.match(body, /mapFileUsable\(mj, now\)/);
});

chain.then(() => {
  console.log(`\n${pass} ok / ${fail} fail`);
  if (fail) process.exit(1);
});
