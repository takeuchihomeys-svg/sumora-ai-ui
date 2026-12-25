// scripts/lib/root-cause-ruler.ts の試験（2026-12-25 作業員W1・台帳 #1722）＋ scripts/root-cause-diff.ts の形（DB なし・文は作った文）
// 実行: npx tsx scripts/lib/__tests__/root-cause-ruler.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { firstRaw, lastRawOf, otherRuler, rulerCompare, rulerCompareLines, type CmpTurn } from "../root-cause-ruler";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };

// ── rawGen の版の読み ──
t("最初の版: 1つの文はそのまま", firstRaw(" あ。い。 ") === "あ。い。" && firstRaw(null) === null && firstRaw("") === null);
t("最初の版: 版の配列は [0]", firstRaw(JSON.stringify(["一回目", "二回目"])) === "一回目");
t("最初の版: 文でない配列はそのまま（前の読みと同じ）", firstRaw("[1,2]") === "[1,2]" && firstRaw("[壊れた") === "[壊れた");
t("最後の版: 版の配列は最後と数", JSON.stringify(lastRawOf(JSON.stringify(["一回目", "二回目", "三回目"]))) === JSON.stringify({ last: "三回目", n: 3 }));
t("最後の版: 1つの文は同じ文で1", JSON.stringify(lastRawOf("あ。")) === JSON.stringify({ last: "あ。", n: 1 }) && JSON.stringify(lastRawOf(null)) === JSON.stringify({ last: null, n: 0 }));
t("最後の版: 文と文でない物が混ざる配列は最初の版の読みに落とす", JSON.stringify(lastRawOf(JSON.stringify(["一回目", 2]))) === JSON.stringify({ last: "一回目", n: 1 }));
t("最後の版: 空の配列は最初の版の読み（文字のまま）", lastRawOf("[]").n === 1 && lastRawOf("[]").last === "[]");
t("もう一方の物差し", otherRuler("now") === "next" && otherRuler("next") === "now");

// ── 比べの数 ──
const out: CmpTurn[] = [
  // 今は unknown_exit・次は台帳 F02（鍵だけ移る）
  { verdicts: [{ layer: "final", key: "final:unknown_exit" }, { layer: "read", key: "read:missing_answer" }], cmp: { ruler: "next", verdicts: [{ layer: "final", key: "F02" }, { layer: "read", key: "read:missing_answer" }] } },
  // 今は unknown_exit・次は regen に分かれる
  { verdicts: [{ layer: "final", key: "final:unknown_exit" }], cmp: { ruler: "next", verdicts: [{ layer: "final", key: "final:unknown_exit:regen" }] } },
  // 物差しで変わらない番（cmp なし）
  { verdicts: [{ layer: "gen", key: "gen:dropped_next" }] },
  // 今は読み違い・次は出口へ移る（層が変わる）
  { verdicts: [{ layer: "read", key: "read:missing_next" }], cmp: { ruler: "next", verdicts: [{ layer: "final", key: "exit:keep_brain_key" }] } },
];
const c = rulerCompare(out, "now");
t("層の数（今）: final 2・read 2・gen 1", c.layerMain.get("final") === 2 && c.layerMain.get("read") === 2 && c.layerMain.get("gen") === 1, [...c.layerMain]);
t("層の数（次）: final 3・read 1・gen 1", c.layerOther.get("final") === 3 && c.layerOther.get("read") === 1 && c.layerOther.get("gen") === 1, [...c.layerOther]);
t("鍵の移り 3（同じ差の鍵だけ・変わらない差は数えない）", [...c.moves.values()].reduce((a, b) => a + b, 0) === 3 && c.moves.get("final:final:unknown_exit → final:F02") === 1 && c.moves.get("read:read:missing_next → final:exit:keep_brain_key") === 1, [...c.moves]);
t("次の物差しの unknown_exit の分け（今で書いた時は cmp から）", c.unknownSplit.get("regen") === 1 && c.unknownSplit.size === 1);
t("違った番 3", c.changedTurns === 3);
// 次で書いた時（cmp は今）: 分けは書いた側（verdicts）から数える
const outNext: CmpTurn[] = [{ verdicts: [{ layer: "final", key: "final:unknown_exit:after_gen" }], cmp: { ruler: "now", verdicts: [{ layer: "final", key: "final:unknown_exit" }] } }, { verdicts: [{ layer: "final", key: "final:unknown_exit:other_draft" }] }];
const cn = rulerCompare(outNext, "next");
t("次で書いた時の分けは verdicts から（cmp の無い番も）", cn.unknownSplit.get("after_gen") === 1 && cn.unknownSplit.get("other_draft") === 1 && cn.main === "next" && cn.other === "now");
const lines = rulerCompareLines(out, "now");
t("行: 見出し・層ごとの今→次・鍵の移り・分け", /書いた物差し now → もう一方 next/.test(lines[0]) && lines.some((l) => /^ {2}final {8}2 → {4}3$/.test(l)) && lines.some((l) => /鍵が移った差 3: /.test(l)) && lines.some((l) => /unknown_exit の分け（差の数）: regen 1/.test(l)), lines);
t("行: 移りが無ければ「鍵が移った差 0」・分けが無ければ「なし」", rulerCompareLines([{ verdicts: [{ layer: "gen", key: "gen:x" }] }], "now").some((l) => /鍵が移った差 0$/.test(l)) && rulerCompareLines([{ verdicts: [{ layer: "gen", key: "gen:x" }] }], "now").some((l) => /分け（差の数）: なし$/.test(l)));
// 自己点検（悪い入力）: cmp の差の数が違う番（壊れた写し）でも数えは落ちない・余った差は移りに数えない
t("壊れた写し（cmp の差が少ない）でも落ちない", (() => { try { const x = rulerCompare([{ verdicts: [{ layer: "final", key: "a" }, { layer: "read", key: "b" }], cmp: { ruler: "next", verdicts: [{ layer: "final", key: "c" }] } }], "now"); return [...x.moves.values()].reduce((a, b) => a + b, 0) === 1; } catch { return false; } })());

// ── 台本の形（scripts/root-cause-diff.ts を文字で読む・DB なし）──
const src = readFileSync(join(__dirname, "..", "..", "root-cause-diff.ts"), "utf8");
t("台本: 最初の版の読みは lib から（台本の中に firstRaw の関数を持たない）", /import \{ firstRaw, lastRawOf, otherRuler, rulerCompareLines \} from "\.\/lib\/root-cause-ruler"/.test(src) && !/function firstRaw\(/.test(src));
t("台本: 書く物差しは既定 now", /arg\("ruler", "now"\)/.test(src) && /RULER_ARG !== "now" && RULER_ARG !== "next"/.test(src));
t("台本: 両方の物差しを同じ番に当てる", /readTurn\(t, L, items \?\? undefined, \{ ruler \}\)/.test(src) && /readTurn\(t, L, items \?\? undefined, \{ ruler: other \}\)/.test(src));
t("台本: cmp は違う番だけ・ラベルだけ（why を写さない）", /\.\.\.\(differs \? \{ cmp: \{ ruler: other, verdicts: alt\.verdicts\.map\(\(\{ part, kind, layer, key \}\) => \(\{ part, kind, layer, key \}\)\) \} \} : \{\}\)/.test(src));
t("台本: 版の数と最後の版を番に渡す", /rawGenLast: lastRawOf\(r\.raw\)\.last, rawGenVersions: lastRawOf\(r\.raw\)\.n/.test(src));
t("台本: 物差しの比べを出す", /rulerCompareLines\(out, ruler\)/.test(src));
t("台本: 書く行の ruler は書いた物差しの名前（次は RULER_NEXT_NAME）", (src.match(/ruler: ruler === "next" \? RULER_NEXT_NAME : RULER/g) ?? []).length === 2 && !/ruler: RULER \}/.test(src) && !/ruler: RULER,/.test(src));
t("台本: --to は読むだけ（--write・--backfill・本番の写しの置き場を断る）", /TO_ARG && \(WRITE \|\| BACKFILL \|\| CACHE === CACHE_DEFAULT \|\| !Number\.isFinite\(Date\.parse\(TO_ARG\)\)\)/.test(src) && /const end = TO_ARG \? Date\.parse\(TO_ARG\) : Date\.now\(\);/.test(src));
t("台本: --to の写しの名前は窓の終わりの日（晩の名前で上書きしない）", /`\$\{BACKFILL \? "past" : "recent"\}-\$\{TO_ARG \? to\.slice\(0, 10\) : day\}\.json`/.test(src));
t("台本: 昼の重い読みは今まで通り断る（--small だけ）", /if \(h >= 8 && h < 22 && !has\("small"\)\)/.test(src));
t("台本: 数える番は書いた物差しの verdicts（cmp で数えない）", /for \(const v of o\.verdicts\) \{/.test(src) && !/for \(const v of o\.cmp/.test(src));

console.log(`root-cause-ruler: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
