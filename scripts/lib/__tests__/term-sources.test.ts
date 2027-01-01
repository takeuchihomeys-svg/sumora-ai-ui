// npx tsx scripts/lib/__tests__/term-sources.test.ts
// 2027-01-01 作業員W1（台帳 #2248 ③・KB 76e13454）: 同じ言葉で出どころの違う数の名簿と、報告の数の点検（純関数・作った文だけ・DB 0・LLM 0）
//   見る物（構造）: 名簿の定義の元（anchor の字）がコードに実在する／出どころの名が無い数に名前を出す／同じ言葉で違う数が並べば出どころごとに並べる
//   （01/01 夜の 210 と 222）／別の数を挟んだ名は付けない／割合は数にしない／名簿の引き方（言葉・言い換え・出どころの名）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nearestSourceOf, sourceMentionsOf, sourceWarnsOf, termSourceEntryOf, TERM_SOURCES } from "../term-sources";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok ${n} ${name}`); };
const ROOT = join(__dirname, "..", "..", "..");

t("名簿の定義の元（anchor）がコードに実在する・出どころの名と tags が重ならない", () => {
  for (const e of TERM_SOURCES) {
    assert.ok(e.sources.length >= 2, `${e.word}: 出どころは2つ以上（1つなら名簿に要らない）`);
    const names = new Set<string>();
    for (const s of e.sources) {
      const src = readFileSync(join(ROOT, s.file), "utf8");
      assert.ok(src.includes(s.anchor), `${s.name}: ${s.file} に「${s.anchor}」が無い（名簿が古い）`);
      assert.ok(!names.has(s.name)); names.add(s.name);
      assert.ok(s.tags.length && s.def.length > 10);
    }
    const tagOwner = new Map<string, string>();
    for (const s of e.sources) for (const tg of s.tags) { assert.ok(!tagOwner.has(tg), `tag ${tg} が2つの出どころに`); tagOwner.set(tg, s.name); }
  }
});

t("01/01 夜の型: 出どころの無い 210 と 222 は両方に名前を出し、割れも出す", () => {
  const w = sourceWarnsOf("- 作ったまま off 210 と出た\n- 別の所では作ったまま off 222");
  assert.deepEqual(w.map((x) => x.kind), ["no_source", "no_source", "split"]);
  assert.ok(w[0].text.includes("出どころは 3つ") && w[0].text.includes("core:off_backlog＝") && w[0].text.includes("台帳 built_off＝"));
  assert.ok(w[2].text.includes("210・222") && w[2].text.includes("210＝出どころ無し"));
});

t("出どころが書いてあれば no_source を出さず、割れは出どころごとに並べる", () => {
  const w = sourceWarnsOf("作ったまま off 210（core:off_backlog・朝）\n台帳の作ったまま off 223（今）\n決めの作ったまま off 378");
  assert.deepEqual(w.map((x) => x.kind), ["split"]);
  assert.ok(w[0].text.includes("210＝core:off_backlog") && w[0].text.includes("223＝台帳 built_off") && w[0].text.includes("378＝core:decision_built_off"), w[0].text);
});

t("別の数を挟んだ名は付けない（210（物差し）・222（台帳））", () => {
  const ms = sourceMentionsOf("作ったまま off 210（物差し）・222（台帳）");
  assert.equal(ms.length, 1);
  assert.equal(ms[0].value, 210);
  assert.equal(ms[0].source, null, "222 の後の「台帳」を 210 に付けない");
  const e = TERM_SOURCES[0];
  const ln = "台帳 222・作ったまま off 210";
  const at = ln.indexOf("210");
  assert.equal(nearestSourceOf(ln, at, at + 3, e.sources), null, "前の名も間に 222 があれば付けない");
});

t("「台帳」だけの字は出どころにしない（台帳の外の待ち行列…作ったまま off 210 の実物の形）", () => {
  const ms = sourceMentionsOf("台帳の外の待ち行列を数えた（作ったまま off 210・行の無い決め 135）");
  assert.deepEqual(ms.map((m) => [m.value, m.source]), [[210, null]]);
  assert.deepEqual(sourceMentionsOf("作ったまま off 222（台帳）").map((m) => m.source), ["台帳 built_off"]);
});

t("割合・言葉の無い数は拾わない・言い換え（off 残り・built_off）も同じ言葉", () => {
  assert.deepEqual(sourceMentionsOf("作ったまま off 48.1%"), []);
  assert.deepEqual(sourceMentionsOf("残り 210"), []);
  assert.deepEqual(sourceMentionsOf("強化できない訳の地図: 作ったまま off・試験の断り・連携の4つの数"), [], "並びの後ろの数は拾わない（01/01 の始めの表示の実物の形）");
  assert.deepEqual(sourceMentionsOf("作ったまま off の数も 210・作ったまま off は約 222").map((m) => m.value), [210, 222]);
  const ms = sourceMentionsOf("off 残り 210・台帳 built_off 223");
  assert.deepEqual(ms.map((m) => [m.value, m.source]), [[210, "core:off_backlog"], [223, "台帳 built_off"]]);
  assert.deepEqual(sourceWarnsOf("off 残り 210").map((w) => w.kind), [], "1つで出どころ付き＝何も出さない");
});

t("名簿の引き方: 言葉・言い換え・出どころの名", () => {
  assert.equal(termSourceEntryOf("作ったまま off")?.word, "作ったまま off");
  assert.equal(termSourceEntryOf("built_off")?.word, "作ったまま off");
  assert.equal(termSourceEntryOf("core:decision_built_off")?.word, "作ったまま off");
  assert.equal(termSourceEntryOf("no_plan"), null);
});

console.log(`term-sources: ${n} 件 OK`);
