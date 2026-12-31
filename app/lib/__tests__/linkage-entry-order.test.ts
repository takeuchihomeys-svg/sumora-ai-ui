// npx tsx app/lib/__tests__/linkage-entry-order.test.ts
// 2026-12-29 統括役（竹内さん 12/29 14時台「これちゃんとした配列にして」・KB P1 804474b2・5a831ec0・09dad6db・498e7800）:
//   入口の手の配列（linkage-map の ENTRY_ORDER）の構造を見る（順番・⓪ を読む・前の手だけ・輪・例外・実在）。文言の有無は見ない。
//   悪い配列（⓪ が先頭でない・⓪ を読まない手・後ろの手を読む・輪が閉じない・例外が無い・無い行）を点検が止める事も見る。
// 2026-12-29 16時台 統括役（竹内さん「AIX-METAとブレインの方が地図やツリーよりもさきやで／そうじゃないとちゃんとした判断できないので／そこからまたブレインにわたすなど」・KB P1 253a706b・
//   前の順の 804474b2・498e7800 は退役）: ② ブレインの読みが地図・木・ゴールより先・3つはブレインの読みを読む・指標の欄（出す数・当たりの物差し・渡さない門）・一手はブレインに戻す、を構造で見る。
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ENTRY_INDICATORS, ENTRY_ORDER, entryOrderProblems, formatEntryOrderMd, LINKAGE_MAP, type EntryStep, type EntryStepId } from "../linkage-map";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const root = join(__dirname, "..", "..", "..");
const clone = (): EntryStep[] => ENTRY_ORDER.map((s) => ({ ...s, reads: [...s.reads], files: [...s.files], rows: [...s.rows], ...(s.indicator ? { indicator: { ...s.indicator } } : {}) }));
const at = (x: EntryStep[], id: string) => { const i = x.findIndex((s) => s.id === id); assert.ok(i >= 0, `配列に ${id} が無い`); return i; };
const has = (ps: string[], re: RegExp) => assert.ok(ps.some((p) => re.test(p)), `点検が止めない: ${re}（出た物: ${ps.join(" / ") || "なし"}）`);

t("本物の配列は点検で問題 0", () => {
  assert.deepEqual(entryOrderProblems(ENTRY_ORDER), []);
});

t("順番: ⓪ AIX-META の RAG が先頭・①〜⑤ は 498e7800 の順・一手・⑥ 書き戻しが最後", () => {
  // 2026-12-29 16時台 統括役（253a706b）: ② ブレインの読みが地図と木より先・一手はブレインに戻す・書き戻しは ⑦
  assert.deepEqual(ENTRY_ORDER.map((s) => s.id), ["aixmeta_rag", "situation", "brain_read", "map_pos", "tree", "goal", "check_order", "act", "aixmeta_writeback"]);
  assert.deepEqual(ENTRY_ORDER.map((s) => s.no), ["⓪", "①", "②", "③", "④", "⑤", "⑥", "一手", "⑦"]);
});

t("AIX-META とブレインの読みが地図・木より先・3つの指標はブレインの読みを読む・一手はブレインの読みと3つの数を読む（ブレインに戻す・253a706b）", () => {
  const ids = ENTRY_ORDER.map((s) => s.id), br = ids.indexOf("brain_read");
  assert.ok(br > 0 && br < ids.indexOf("map_pos") && br < ids.indexOf("tree") && br < ids.indexOf("goal"));
  assert.deepEqual([...ENTRY_INDICATORS], ["map_pos", "tree", "goal"]);
  for (const id of ENTRY_INDICATORS) assert.ok(ENTRY_ORDER.find((s) => s.id === id)!.reads.includes("brain_read"), `${id} がブレインの読みを読まない`);
  const act = ENTRY_ORDER.find((s) => s.id === "act")!;
  const want: EntryStepId[] = ["brain_read", ...ENTRY_INDICATORS];
  assert.ok(want.every((r) => act.reads.includes(r)));
});

t("指標の3つは出す数・当たりの物差し・渡さない門を持ち、ほかの手は指標の欄を持たない", () => {
  for (const s of ENTRY_ORDER) {
    if (ENTRY_INDICATORS.includes(s.id)) assert.ok(s.indicator && s.indicator.serves && s.indicator.ruler && s.indicator.gate, `${s.no} に指標の欄が無い`);
    else assert.equal(s.indicator, undefined, `${s.no} は指標の手でないのに欄がある`);
  }
});

t("悪い配列を止める: ブレインの読みが無い・地図の後ろ・地図がブレインの読みを読まない・一手が木の数を読まない・門が空・指標でない手に欄", () => {
  const a = clone().filter((s) => s.id !== "brain_read");
  has(entryOrderProblems(a), /ブレインの読みの手が無い/);
  const b = clone(); const ib = at(b, "brain_read"), im = at(b, "map_pos"); [b[ib], b[im]] = [b[im], b[ib]];
  has(entryOrderProblems(b), /ブレインの読みより前にある/);
  const c = clone(); const ic = at(c, "map_pos"); c[ic].reads = c[ic].reads.filter((r) => r !== "brain_read");
  has(entryOrderProblems(c), /③ .*ブレインの読みを読まない/);
  const d = clone(); const id = at(d, "act"); d[id].reads = d[id].reads.filter((r) => r !== "tree");
  has(entryOrderProblems(d), /一手がブレインの読みと地図・木・ゴールの数を読まない/);
  const e = clone(); const ie = at(e, "tree"); e[ie].indicator = { ...e[ie].indicator!, gate: " " };
  has(entryOrderProblems(e), /④ .*指標の欄/);
  const f = clone(); const iff = at(f, "situation"); f[iff].indicator = { serves: "x", ruler: "y", gate: "z" };
  has(entryOrderProblems(f), /指標の手でないのに/);
});

t("⓪ より後の手は全部 ⓪ の答えを読み、読むのは前の手だけ", () => {
  ENTRY_ORDER.forEach((s, i) => {
    if (i === 0) return;
    assert.ok(s.reads.includes("aixmeta_rag"), `${s.no} が ⓪ を読まない`);
    for (const r of s.reads) assert.ok(ENTRY_ORDER.findIndex((x) => x.id === r) < i, `${s.no} が後ろの ${r} を読む`);
  });
});

t("輪: ⓪ が読むのは前の番の ⑥ だけ・⓪ に例外がある", () => {
  assert.deepEqual([...ENTRY_ORDER[0].reads], ["aixmeta_writeback"]);
  assert.ok((ENTRY_ORDER[0].fallback ?? "").length > 0);
});

t("今の本番の所（ファイル）と連携の地図の行が実在する", () => {
  const ids = new Set(LINKAGE_MAP.map((r) => r.id));
  for (const s of ENTRY_ORDER) {
    assert.ok(s.files.length > 0, `${s.no} にファイルが無い`);
    for (const f of s.files) assert.ok(existsSync(join(root, f)), `${s.no} のファイル ${f} が無い`);
    for (const r of s.rows) assert.ok(ids.has(r), `${s.no} の行 ${r} が LINKAGE_MAP に無い`);
  }
});

t("悪い配列を止める: ⓪ が先頭でない", () => {
  const x = clone(); const [a, b] = [x[0], x[1]]; x[0] = b; x[1] = a;
  has(entryOrderProblems(x), /先頭が ⓪/);
});

t("悪い配列を止める: ⓪ を読まない手（地図の位置）", () => {
  const x = clone(); const i = at(x, "map_pos"); x[i].reads = x[i].reads.filter((r) => r !== "aixmeta_rag");
  has(entryOrderProblems(x), /③ .*⓪ の答えを読まない/);
});

t("悪い配列を止める: 後ろの手を読む（木がその先を読む）", () => {
  const x = clone(); const i = at(x, "tree"); x[i].reads = [...x[i].reads, "goal"];
  has(entryOrderProblems(x), /④ が後ろの手 goal/);
});

t("悪い配列を止める: 輪が閉じていない・⓪ が今の番の手を読む・例外が無い", () => {
  const a = clone(); a[0].reads = [];
  has(entryOrderProblems(a), /輪が閉じていない/);
  const b = clone(); b[0].reads = ["aixmeta_writeback", "act"];
  has(entryOrderProblems(b), /⓪ が今の番の手 act/);
  const c = clone(); delete c[0].fallback;
  has(entryOrderProblems(c), /例外/);
});

t("悪い配列を止める: 最後が書き戻しでない・同じ手が2回・無い行・空", () => {
  const a = clone(); a.pop();
  has(entryOrderProblems(a), /最後が ⑦/);
  const b = clone(); b.splice(3, 0, { ...b[2] });
  has(entryOrderProblems(b), /同じ手が2回/);
  const c = clone(); c[1].rows = ["conductor.no_such_row"];
  has(entryOrderProblems(c), /LINKAGE_MAP に無い/);
  assert.deepEqual(entryOrderProblems([]), ["配列が空"]);
});

t("人が読む md: 手ごとに1行・⓪ は前の番の ⑦ を読む・指標の手の表に3行・届いていない手の数", () => {
  const md = formatEntryOrderMd();
  const rows = md.split("\n").filter((l) => /^\| (⓪|①|②|③|④|⑤|⑥|一手|⑦) \|/.test(l));
  assert.equal(rows.length, ENTRY_ORDER.length);
  assert.match(rows[0], /前の番の ⑦/);
  assert.ok(md.includes("### 指標の手"));
  const ind = md.split("\n").filter((l) => /^\| (③|④|⑤) [^|]+ \| /.test(l));
  assert.equal(ind.length, ENTRY_INDICATORS.length);
  const open = ENTRY_ORDER.filter((s) => s.gap).length;
  assert.ok(md.includes(`届いていない手 ${open}/${ENTRY_ORDER.length}`));
});

// 2026-12-30 作業員W2（#2108・統括役の答え 12/30 9時台）: 判断の前に網を読む道（網の種類を持つ行）は ③。⓪ は前の番の書き戻しだけを読む手（今の番の駅と細かい状態で並べ直す物を置かない）
t("判断の前に網を読む道（網の種類を持つ行）は全部 ③ 地図の位置の行・ほかの手には置かない・凍結の read.route_substate も ③ に残す", () => {
  const mp = ENTRY_ORDER.find((s) => s.id === "map_pos");
  assert.ok(mp, "③ が無い");
  const net = LINKAGE_MAP.filter((r) => (r.subNet ?? []).length > 0).map((r) => r.id);
  assert.deepEqual(net, ["read.substate_chain", "read.substate_fact", "read.substate_near"], "網を読む道は3行（12/30）");
  for (const id of [...net, "read.route_substate"]) {
    assert.ok(mp.rows.includes(id), `③ に ${id} が無い`);
    for (const s of ENTRY_ORDER) if (s.id !== "map_pos") assert.ok(!s.rows.includes(id), `${s.no} に ${id}（③ の行）`);
  }
});

console.log(`${n} tests ok`);
