// scripts/lib/root-cause-ruler.ts の試験（2026-12-25 作業員W1・台帳 #1722）＋ scripts/root-cause-diff.ts の形（DB なし・文は作った文）
// 実行: npx tsx scripts/lib/__tests__/root-cause-ruler.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { firstRaw, genNoteOf, lastRawOf, otherRuler, rawVersionsOf, rulerCompare, rulerCompareLines, verdictsOfRuler, type CmpTurn } from "../root-cause-ruler";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };

// ── rawGen の版の読み ──
t("最初の版: 1つの文はそのまま", firstRaw(" あ。い。 ") === "あ。い。" && firstRaw(null) === null && firstRaw("") === null);
t("最初の版: 版の配列は [0]", firstRaw(JSON.stringify(["一回目", "二回目"])) === "一回目");
t("全部の版: 版の配列は全部（古い順）", JSON.stringify(rawVersionsOf(JSON.stringify(["一回目", "二回目", "三回目"]))) === JSON.stringify(["一回目", "二回目", "三回目"]));
t("全部の版: 1つの文は1つ・無い物は空", JSON.stringify(rawVersionsOf(" あ。 ")) === JSON.stringify(["あ。"]) && rawVersionsOf(null).length === 0 && rawVersionsOf("").length === 0);
t("全部の版: 文でない物が混ざる配列は最初の版の読みの1つ", JSON.stringify(rawVersionsOf(JSON.stringify(["一回目", 2]))) === JSON.stringify(["一回目"]) && JSON.stringify(rawVersionsOf("[]")) === JSON.stringify(["[]"]));
// ── 跡の無い差の番の数のメモ（文を残さない）──
{ const T = { draft: "あいうえお。かきくけこ。", rawGenAll: ["あいうえお。", "さしすせそ。たちつてと。"], exitEdits: [{ exit: "validateAndClean", removed: ["消えた文"], added: [] }, { exit: "validateAndClean", removed: [], added: [] }, { exit: "enforceOpening", removed: [], added: [] }] };
  const g = genNoteOf(T, [{ key: "read:x" }], [{ key: "final:unknown_exit:other_draft" }]);
  t("数のメモ: 跡の無い差が無い番は残さない", genNoteOf(T, [{ key: "read:x" }], [{ key: "F02" }]) === null && genNoteOf(T) === null);
  t("数のメモ: 今の鍵（final:unknown_exit）・書き手の書き直しでも残す", genNoteOf(T, [{ key: "final:unknown_exit" }]) !== null && genNoteOf(T, [{ key: "gen:writer_rewrite" }]) !== null);
  t("数のメモ: 版の数・長さ・重なり（小数2桁）・出口の名前は1つずつ", !!g && g.n === 2 && g.dl === T.draft.length && JSON.stringify(g.rl) === JSON.stringify([6, 12]) && g.dc.length === 2 && g.dc[0] > 0 && g.dc[0] < 1 && g.dc[1] === 0 && Number.isInteger(g.dc[0] * 100) && JSON.stringify(g.ee) === JSON.stringify(["validateAndClean", "enforceOpening"]), g);
  t("数のメモ: 文を持たない（鍵は n・dl・rl・dc・ee だけ・消えた文の中身を写さない）", !!g && JSON.stringify(Object.keys(g)) === JSON.stringify(["n", "dl", "rl", "dc", "ee"]) && !JSON.stringify(g).includes("消えた文") && !JSON.stringify(g).includes("あいう"));
  t("数のメモ: 版の無い番は 0", JSON.stringify(genNoteOf({ draft: "あ", exitEdits: [] }, [{ key: "final:unknown_exit" }])) === JSON.stringify({ n: 0, dl: 1, rl: [], dc: [], ee: [] }));
}
// ── 写しの番から欲しい物差しの層を取り出す（reply-miss-chain --rc-ruler）──
{ const A = [{ layer: "final", key: "final:unknown_exit" }], B = [{ layer: "gen", key: "gen:writer_rewrite" }];
  t("物差しの読み: 主が欲しい物差しなら verdicts", verdictsOfRuler({ verdicts: A, cmp: { ruler: "next", verdicts: B } }, "now", "now") === A);
  t("物差しの読み: 主と違えば cmp", verdictsOfRuler({ verdicts: A, cmp: { ruler: "next", verdicts: B } }, "next", "now") === B);
  t("物差しの読み: 主と同じ物差しの cmp（壊れた写し）は読まない", verdictsOfRuler({ verdicts: A, cmp: { ruler: "now", verdicts: B } }, "now", "now") === A);
  t("物差しの読み: cmp の無い番（違わなかった）は verdicts", verdictsOfRuler({ verdicts: A }, "next", "now") === A);
  t("物差しの読み: cmp の物差しが欲しい物と違う（壊れた写し）は cmp を使わない", verdictsOfRuler({ verdicts: A, cmp: { ruler: "now", verdicts: B } }, "next", "now") === A);
  t("物差しの読み: 主が next の写しから now を読む・verdicts の無い番は空", verdictsOfRuler({ verdicts: B, cmp: { ruler: "now", verdicts: A } }, "now", "next") === A && verdictsOfRuler<{ layer: string }>({}, "now", "now").length === 0);
}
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
{ const rw = rulerCompare([{ verdicts: [{ layer: "final", key: "final:unknown_exit" }], cmp: { ruler: "next", verdicts: [{ layer: "gen", key: "gen:writer_rewrite" }] } }], "now");
  t("比べ: 書き手の書き直しは分けに『rewrite（書き手・層 gen）』で並べる・鍵の移りにも出る", rw.unknownSplit.get("rewrite（書き手・層 gen）") === 1 && rw.moves.get("final:final:unknown_exit → gen:gen:writer_rewrite") === 1 && rw.layerOther.get("gen") === 1);
  t("比べ: 今の物差しの gen の鍵は分けに入れない", !rulerCompare([{ verdicts: [{ layer: "gen", key: "gen:writer_rewrite" }], cmp: { ruler: "next", verdicts: [{ layer: "final", key: "final:unknown_exit:after_gen" }] } }], "now").unknownSplit.has("rewrite（書き手・層 gen）")); }
const lines = rulerCompareLines(out, "now");
t("行: 見出し・層ごとの今→次・鍵の移り・分け", /書いた物差し now → もう一方 next/.test(lines[0]) && lines.some((l) => /^ {2}final {8}2 → {4}3$/.test(l)) && lines.some((l) => /鍵が移った差 3: /.test(l)) && lines.some((l) => /unknown_exit の分け（差の数）: regen 1/.test(l)), lines);
t("行: 移りが無ければ「鍵が移った差 0」・分けが無ければ「なし」", rulerCompareLines([{ verdicts: [{ layer: "gen", key: "gen:x" }] }], "now").some((l) => /鍵が移った差 0$/.test(l)) && rulerCompareLines([{ verdicts: [{ layer: "gen", key: "gen:x" }] }], "now").some((l) => /分け（差の数）: なし$/.test(l)));
// 自己点検（悪い入力）: cmp の差の数が違う番（壊れた写し）でも数えは落ちない・余った差は移りに数えない
t("壊れた写し（cmp の差が少ない）でも落ちない", (() => { try { const x = rulerCompare([{ verdicts: [{ layer: "final", key: "a" }, { layer: "read", key: "b" }], cmp: { ruler: "next", verdicts: [{ layer: "final", key: "c" }] } }], "now"); return [...x.moves.values()].reduce((a, b) => a + b, 0) === 1; } catch { return false; } })());

// ── 台本の形（scripts/root-cause-diff.ts を文字で読む・DB なし）──
const src = readFileSync(join(__dirname, "..", "..", "root-cause-diff.ts"), "utf8");
t("台本: 最初の版の読みは lib から（台本の中に firstRaw の関数を持たない）", /import \{ firstRaw, genNoteOf, lastRawOf, otherRuler, rawVersionsOf, rulerCompareLines, type GenNote \} from "\.\/lib\/root-cause-ruler"/.test(src) && !/function firstRaw\(/.test(src));
t("台本: 全部の版を番に渡す（下書きの元の版を選ぶ）", /rawGenAll: rawVersionsOf\(r\.raw\)/.test(src));
t("台本: 跡の無い差の番に数のメモ（両方の物差しの鍵で決める・あれば写しへ）", /const gv = genNoteOf\(t, res\.verdicts, alt\.verdicts\);/.test(src) && /\.\.\.\(gv \? \{ gv \} : \{\}\) \};/.test(src));
t("台本: 写しに主の物差しを書く（reply-miss-chain が cmp と読み分ける）", /JSON\.stringify\(\{ day, from, to, n, nT, spent, ruler, (?:aixGreeting: greet, )?turns: out, eyes \}, null, 1\)/.test(src)); // 12/27 W2 #1665: 外した AIX【内覧挨拶】の数の欄を許す（有無は aix-greeting-as-reply.test.ts が見る）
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
