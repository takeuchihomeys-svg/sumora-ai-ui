// npx tsx app/lib/__tests__/linkage-entry-order.test.ts
// 2026-12-29 統括役（竹内さん 12/29 14時台「これちゃんとした配列にして」・KB P1 804474b2・5a831ec0・09dad6db・498e7800）:
//   入口の手の配列（linkage-map の ENTRY_ORDER）の構造を見る（順番・⓪ を読む・前の手だけ・輪・例外・実在）。文言の有無は見ない。
//   悪い配列（⓪ が先頭でない・⓪ を読まない手・後ろの手を読む・輪が閉じない・例外が無い・無い行）を点検が止める事も見る。
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ENTRY_ORDER, entryOrderProblems, formatEntryOrderMd, LINKAGE_MAP, type EntryStep } from "../linkage-map";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const root = join(__dirname, "..", "..", "..");
const clone = (): EntryStep[] => ENTRY_ORDER.map((s) => ({ ...s, reads: [...s.reads], files: [...s.files], rows: [...s.rows] }));
const has = (ps: string[], re: RegExp) => assert.ok(ps.some((p) => re.test(p)), `点検が止めない: ${re}（出た物: ${ps.join(" / ") || "なし"}）`);

t("本物の配列は点検で問題 0", () => {
  assert.deepEqual(entryOrderProblems(ENTRY_ORDER), []);
});

t("順番: ⓪ AIX-META の RAG が先頭・①〜⑤ は 498e7800 の順・一手・⑥ 書き戻しが最後", () => {
  assert.deepEqual(ENTRY_ORDER.map((s) => s.id), ["aixmeta_rag", "situation", "map_pos", "tree", "goal", "check_order", "act", "aixmeta_writeback"]);
  assert.deepEqual(ENTRY_ORDER.map((s) => s.no), ["⓪", "①", "②", "③", "④", "⑤", "一手", "⑥"]);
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
  const x = clone(); x[2].reads = x[2].reads.filter((r) => r !== "aixmeta_rag");
  has(entryOrderProblems(x), /② .*⓪ の答えを読まない/);
});

t("悪い配列を止める: 後ろの手を読む（木がその先を読む）", () => {
  const x = clone(); x[3].reads = [...x[3].reads, "goal"];
  has(entryOrderProblems(x), /③ が後ろの手 goal/);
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
  has(entryOrderProblems(a), /最後が ⑥/);
  const b = clone(); b.splice(3, 0, { ...b[2] });
  has(entryOrderProblems(b), /同じ手が2回/);
  const c = clone(); c[1].rows = ["conductor.no_such_row"];
  has(entryOrderProblems(c), /LINKAGE_MAP に無い/);
  assert.deepEqual(entryOrderProblems([]), ["配列が空"]);
});

t("人が読む md: 手ごとに1行・⓪ は前の番の ⑥ を読む・届いていない手の数", () => {
  const md = formatEntryOrderMd();
  const rows = md.split("\n").filter((l) => /^\| (⓪|①|②|③|④|⑤|一手|⑥) \|/.test(l));
  assert.equal(rows.length, ENTRY_ORDER.length);
  assert.match(rows[0], /前の番の ⑥/);
  const open = ENTRY_ORDER.filter((s) => s.gap).length;
  assert.ok(md.includes(`届いていない手 ${open}/${ENTRY_ORDER.length}`));
});

console.log(`${n} tests ok`);
