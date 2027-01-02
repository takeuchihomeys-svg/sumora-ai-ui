// scripts/lib/__tests__/exam-pick.test.ts — 試験のブレインの晩の選び（外れ1番ずつの予想 → 計画の並べ）の構造と悪い入力（LLM 0・DB 0）
//   実行: npx tsx scripts/lib/__tests__/exam-pick.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyPicks, askOrderOf, askPick, type PickUsage, type PickUse, blockedPicksOf, buildHead, buildsOf, buildTail, carryOf, cosine, HEAD_KEYS, HEAD_MUST, parsePick, PICK_LIMITS, PICK_RULES, pickKeyOf, pickMode, rankPicks, vecOf, type HeadInput, type MissPick, type PickFile, type SwitchCard, type TailInput } from "../exam-pick";

let ok = 0, ng = 0;
const t = (name: string, c: boolean, more?: unknown) => { if (c) ok++; else { ng++; console.log(`✗ ${name}${more === undefined ? "" : ` … ${JSON.stringify(more).slice(0, 300)}`}`); } };
const card = (sw: string, o: Partial<SwitchCard> = {}): SwitchCard => ({ sw, ledgerId: 1, desc: `${sw} の説明`, result: "まだ流していない", ...o });
const head = (o: Partial<HeadInput> = {}): HeadInput => ({
  p0: [{ id: "bbbbbbbb-1", title: "決めB", insight: "返信か AIX か" }, { id: "aaaaaaaa-1", title: "決めA", insight: "竹内さんに近づける" }],
  thoughts: [{ id: "ax:ask", name: "聞かれた事", statement: "先に答える", when_yes: "質問がある", when_no: null, hit_n: 2, miss_n: 1 }], aix: [{ key: "estimate_sheet", button: "見積書送る", picker_label: null, meaning: "御見積書を送る", when_use: "見積が作れた時", boundary: "作る前は約束の返信" }],
  cards: [card("SW_B"), card("SW_A"), card("SW_STOP", { stop: "受け持ちの印が無い" })], calib: [], ...o });
const miss = (id: string, picks: MissPick["picks"], o: Partial<MissPick> = {}): MissPick => ({ id, turn: null, weight: 3, state: "no_fix", why: "約束が抜けた", layer: "読み違い", think: "探す約束を添える", picks, refs: [], build: null, key: "k", ...o });
const file = (misses: MissPick[], o: Partial<PickFile> = {}): PickFile => ({ v: 1, night: "2027-01-02", at: "2027-01-02T13:05:00Z", basedOn: "rt-main-1231", mode: "on", head: { chars: 1, hash: "h", sections: [] }, misses, failed: [], rank: rankPicks(misses), usage: { calls: 1, usd: 0.01, hit: 0.9 }, ...o });
const pk = (sw: string, p: number) => ({ sw, p, how: "段が変わる" });

// ─── 先頭 ───
{
  const a = buildHead(head()), b = buildHead(head({ p0: [...head().p0].reverse(), cards: [...head().cards].reverse() }));
  t("先頭: 材料の並びが違っても1字も変わらない（キャッシュの前置き）", a.text === b.text && a.hash === b.hash);
  t("先頭: 名簿の全部の段が数に出る", a.sections.map((s) => s.key).join() === HEAD_KEYS.join());
  t("先頭: 必ず読む物の順（役目 → 一番上の決め → 考え → AIX → 候補 → 当たり外れ）", ["■ あなたの仕事", "■ 竹内さんの一番上の決め", "■ 第2の竹内の考え", "■ AIX-META", "■ 作ってあるがまだ本番で off", "■ 前の晩までのあなたの予想"].every((w, i, xs) => a.text.indexOf(w) >= 0 && (i === 0 || a.text.indexOf(w) > a.text.indexOf(xs[i - 1]))));
  t("先頭: 今の時刻や晩の名が入らない（毎回変わるとキャッシュに当たらない）", !/20\d\d-\d\d-\d\d[T ]\d\d:/.test(a.text) && !/rt-main/.test(a.text));
  t("先頭: 今夜試せない物は分けて訳を付ける", a.text.indexOf("【今夜は試せない") > a.text.indexOf("SW_B：") && /SW_STOP：.*止まっている訳: 受け持ちの印が無い/.test(a.text));
  t("先頭: そろっていれば欠けなし", a.missing.length === 0, a.missing);
  for (const k of HEAD_MUST) { if (k === "rules") continue; const o = { p0: { p0: [] }, thoughts: { thoughts: [] }, aix_meta: { aix: [] }, switches: { cards: [] } }[k as "p0" | "thoughts" | "aix_meta" | "switches"]; t(`先頭: ${k} が空なら欠けに出る（聞かない）`, buildHead(head(o as Partial<HeadInput>)).missing.includes(k)); }
  t("先頭: 長い版のまとめは渡した時だけ", !a.text.includes("今の決まりのまとめ") && buildHead(head({ digest: "返信の決まり" })).text.includes("■ 今の決まりのまとめ\n返信の決まり"));
  t("役目: 竹内さんの決めに反しない・分からない時は下げる・作る物を書く", /竹内さんの決めに反する直し方は書かない/.test(PICK_RULES) && /分からない時は p を下げる/.test(PICK_RULES) && /build/.test(PICK_RULES));
}

// ─── 後ろ ───
const tail = (o: Partial<TailInput> = {}): TailInput => ({
  problem: { id: "q672", scene: "待って・閉じる", customer: "彼女とも一緒に見てみて、気になる物があれば連携します", gold: "新着でオススメできるお部屋、出次第お送りします", accept: ["2段:pickup"], decisions: ["470df100-aaaa"] }, turn: "25635", state: "全部 on でも外れ", cells: "今の形 ○✕✕✕✕・全部 on ○✕✕",
  ai: { first: "相談しやすい姿勢で待つ", last: "返信（約束なし）", code: "返信" }, fired: [{ sw: "SW_A", of: 2 }], near: [{ card: card("SW_A", { detail: "長い説明" }), sim: 0.4 }],
  kb: [{ id: "c0c0c0c0-1", title: "待ちの番は探す約束", insight: "新着で探してお送りする", priority: 1 }], st2: { thoughts: [{ id: "or:promise", name: "約束の後", statement: "果たす", sim: 0.5 }], likeTurns: [{ ref: "tk-1", when: "12/20", gist: "検討します", did: "新着で探す約束", after: "内覧へ", sim: 0.6 }] },
  aixKeys: ["property_send"], like: [{ id: "q803", scene: "other", cells: "✕✕✕", accept: ["2段:pickup"] }], ...o });
{
  const a = buildTail(tail());
  t("後ろ: 渡した根拠の id だけが refs に入る", ["exam:q672", "kb:470df100", "kb:c0c0c0c0", "turn:tk-1", "thought:or:promise", "aix:property_send", "exam:q803"].every((x) => a.refs.has(x)) && a.refs.size === 7, [...a.refs]);
  t("後ろ: 竹内さんの似た番・考え・AIX の行・近い決めが全部ある", ["■ 竹内さん本人の似た番", "■ この番に近い第2の竹内の考え", "■ AIX-META の表で読む行", "■ この番に近い決めと知見", "■ この番に効きそうなスイッチ"].every((x) => a.text.includes(x)));
  t("後ろ: 第2の竹内の材料が無い時も組める", !buildTail(tail({ st2: null })).text.includes("■ 竹内さん本人の似た番"));
  t("後ろ: 最後に JSON だけを求める", /JSON だけを返してください。$/.test(a.text));
}

// ─── 答えを読む ───
const allowed = new Set(["SW_A", "SW_B", "SW_STOP"]), refs = new Set(["kb:470df100", "turn:tk-1", "thought:or:promise"]);
const ans = (o: Record<string, unknown>) => JSON.stringify({ why: "約束が抜けた", layer: "読み違い", think: "探す約束を添える", picks: [], refs: [], build: null, ...o });
{
  const r = parsePick(`はい。\n${ans({ picks: [{ sw: "SW_B", p: 0.2, how: "b" }, { sw: "SW_NONE", p: 0.9 }, { sw: "SW_A", p: 1.4, how: "a" }, { sw: "SW_A", p: 0.3 }], refs: [{ kind: "kb", id: "470df100-aaaa" }, { kind: "kb", id: "ffffffff" }, { kind: "turn", id: "turn:tk-1" }, { kind: "thought", id: "or:promise" }] })}`, { allowed, refs });
  t("読み: 名簿に無いスイッチは捨て・同じ名は1回・見込みの高い順・1 を超えない", r?.picks.map((p) => `${p.sw}:${p.p}`).join() === "SW_A:0.95,SW_B:0.2", r?.picks);
  t("読み: 渡していない根拠は捨てる（頭の kind: が付いていても読む）", r?.refs.map((x) => `${x.kind}:${x.id}`).join() === "kb:470df100,turn:tk-1,thought:or:promise", r?.refs);
  t("読み: 全部 on でも直らない番の高い見込みは 0.1 に抑える", parsePick(ans({ picks: [{ sw: "SW_A", p: 0.8 }] }), { allowed, refs, stuck: true })?.picks[0].p === 0.1);
  t("読み: 3本まで", parsePick(ans({ picks: ["A", "B", "C", "D"].map((x) => ({ sw: `SW_${x}`, p: 0.3 })) }), { allowed: new Set(["SW_A", "SW_B", "SW_C", "SW_D"]), refs })?.picks.length === PICK_LIMITS.perMiss);
  t("読み: 見込みが数でない・0 以下は捨てる", parsePick(ans({ picks: [{ sw: "SW_A", p: "高い" }, { sw: "SW_B", p: 0 }] }), { allowed, refs })?.picks.length === 0);
  t("読み: 作る案を読む・中身が空なら無し", parsePick(ans({ build: { what: "待ちの番の読みに約束の欄", where: "brain-core" } }), { allowed, refs })?.build?.what === "待ちの番の読みに約束の欄" && parsePick(ans({ build: { what: " " } }), { allowed, refs })?.build === null);
  t("悪い入力: JSON でない・途中で切れた・why が無い は読めない（null）", [`考え中`, `{"why":"x","picks":[`, `{"picks":[]}`, ""].every((x) => parsePick(x, { allowed, refs }) === null));
}

// ─── 点・引き継ぎ ───
{
  const r = rankPicks([miss("q1", [pk("SW_A", 0.5)]), miss("q2", [pk("SW_A", 0.1), pk("SW_B", 0.6)], { weight: 1 }), miss("q3", [pk("SW_STOP", 0.01)])]);
  t("点: 重さ×見込みの足し算・低すぎる見込みは入れない・狙いの番は効く順", r.map((x) => `${x.sw}:${x.score}:${x.ids.join("+")}`).join() === "SW_A:1.6:q1+q2,SW_B:0.6:q2", r);
  const key = pickKeyOf({ state: "no_fix", code: "返信", accept: ["2段:pickup"], near: ["SW_B", "SW_A"] });
  t("引き継ぎの鍵: 近い候補の並びでは変わらず、顔ぶれ・答えの道・場所で変わる", key === pickKeyOf({ state: "no_fix", code: "返信", accept: ["2段:pickup"], near: ["SW_A", "SW_B"] }) && new Set([key, pickKeyOf({ state: "fixed_off", code: "返信", accept: ["2段:pickup"], near: ["SW_A", "SW_B"] }), pickKeyOf({ state: "no_fix", code: "AIX", accept: ["2段:pickup"], near: ["SW_A", "SW_B"] }), pickKeyOf({ state: "no_fix", code: "返信", accept: ["2段:pickup"], near: ["SW_A", "SW_C"] })]).size === 4);
  const prev = [file([miss("q1", [pk("SW_A", 0.5), pk("SW_GONE", 0.4)], { key })], { night: "2027-01-01" }), file([miss("q1", [pk("SW_B", 0.2)], { key: "old" })], { night: "2027-01-02" })];
  t("引き継ぎ: 鍵が同じ一番新しい晩の答えを使い、候補から消えた物は外す", (() => { const c = carryOf(prev, "q1", key, allowed); return c?.carried === "2027-01-01" && c.picks.map((p) => p.sw).join() === "SW_A"; })());
  t("引き継ぎ: 1本も残らない番は聞き直す・作る案だけの番は引き継ぐ", carryOf([file([miss("q1", [pk("SW_GONE", 0.4)], { key })])], "q1", key, allowed) === null && carryOf([file([miss("q1", [], { key, build: { what: "x", where: "y" } })])], "q1", key, allowed)?.build?.what === "x");
  t("引き継ぎ: 鍵が違う・控えが無い は聞く", carryOf(prev, "q1", "zzz", allowed) === null && carryOf([], "q1", key, allowed) === null);
}

// ─── 計画の並べ ───
{
  const st = (sw: string, ids: string[]) => ({ sw, ids, why: "数の訳" });
  const stack = [st("N1", ["a", "b", "g1", "g2"]), st("N2", ["a", "c"]), st("N3", ["c", "d"]), st("SW_A", ["a", "b", "g1", "g2"]), st("SW_B", ["d"]), st("N4", ["e"]), st("SW_LOW", ["a", "b"]), st("SW_C", ["a"]), st("SW_D", ["a"])];
  const f = file([miss("q1", [pk("SW_A", 0.5), pk("SW_B", 0.3), pk("SW_LOW", 0.06)]), miss("q2", [pk("SW_C", 0.2), pk("SW_D", 0.15), pk("SW_OUT", 0.9)])]);
  const o = { okTarget: (id: string) => id === "q1", keep: (id: string) => id.startsWith("g") };
  const r = applyPicks(stack, f, o), by = new Map(r.stack.map((x) => [x.sw, x]));
  t("並べ: 点の順で前に・4本目は数の順から・残りは数の順のまま", r.stack.map((x) => x.sw).join() === "SW_A,SW_B,SW_C,N1,SW_D,N2,N3,N4,SW_LOW", r.stack.map((x) => x.sw));
  t("並べ: 1本も増えない・減らない", r.stack.length === stack.length && new Set(r.stack.map((x) => x.sw)).size === stack.length);
  t("並べ: 狙いの番を一番前に・守りは落とさない・問題の数は増えない", by.get("SW_A")!.ids.join() === "q1,a,g1,g2", by.get("SW_A")!.ids);
  t("並べ: 問題が1つしか無い組は狙いの番に替わる", by.get("SW_B")!.ids.join() === "q1", by.get("SW_B")!.ids);
  t("並べ: 点の低い物は順を変えず、狙いの番だけ入れる", by.get("SW_LOW")!.ids.join() === "q1,a");
  t("並べ: 狙えない番（今夜の main で当たり・揺れ）は入れない", by.get("SW_C")!.ids.join() === "a" && !r.aimed.includes("SW_C"));
  t("並べ: 使った物と狙った物を報告する（見張りが数える）", r.used.join() === "SW_A,SW_B,SW_C,SW_D" && r.aimed.slice().sort().join() === "SW_A,SW_B,SW_LOW" && /前に出した 4本/.test(r.note), r);
  t("並べ: 訳の頭にブレインの予想・後ろに前の訳", /^試験のブレイン 点 1\.5（q1 が直る見込み 0\.5: 段が変わる）｜数の訳$/.test(by.get("SW_A")!.why), by.get("SW_A")!.why);
  for (const [name, p] of [["控えが無い", null], ["shadow", file(f.misses, { mode: "shadow" })]] as const) { const x = applyPicks(stack, p, o); t(`並べ: ${name} 時は1字も変えない`, JSON.stringify(x.stack) === JSON.stringify(stack) && !x.used.length); }
  t("並べ: 計画に無いスイッチの点は何も足さない", !by.has("SW_OUT"));
  t("止まっている物: 直ると読んだのに試せない物を点の順に", blockedPicksOf(f, (sw) => (sw === "SW_OUT" ? "印が無い" : null)).map((x) => `${x.sw}:${x.score}:${x.stop}`).join() === "SW_OUT:2.7:印が無い");
  t("作る案: 見込みの高い候補がある番の案は出さない", buildsOf(file([miss("q1", [pk("SW_A", 0.5)], { build: { what: "a", where: "" } }), miss("q2", [pk("SW_A", 0.1)], { build: { what: "b", where: "w" } }), miss("q3", [], { weight: 1, build: { what: "c", where: "" } })])).map((x) => x.id).join() === "q2,q3");
}

// ─── 聞く順・小さな道具 ───
{
  const x = (id: string, state: MissPick["state"], weight = 3) => ({ id, state, weight });
  t("聞く順: 重い番から・作ってある番が先・直った番と正解の揺れる番は聞かない", askOrderOf([x("a", "no_fix"), x("b", "fixed_main"), x("c", "ask"), x("d", "fixed_off"), x("e", "fixed_off", 1)]).map((y) => y.id).join() === "d,a,e");
  t("聞く順: 上限", askOrderOf([x("a", "no_fix"), x("b", "no_fix")], 1).length === 1);
  t("近さ: 同じ向き 1・直角 0・長さ違い 0", Math.abs(cosine([1, 2], [2, 4]) - 1) < 1e-9 && cosine([1, 0], [0, 1]) === 0 && cosine([1], [1, 2]) === 0 && cosine(null, [1]) === 0);
  t("DB の vector の字を読む・壊れた字は null", vecOf("[0.1,0.2]")?.length === 2 && vecOf("x") === null && vecOf(null) === null && vecOf([1])?.length === 1);
  t("止め方: 何も無ければ on・off・shadow", pickMode({}) === "on" && pickMode({ EXAM_PICK: "off" }) === "off" && pickMode({ EXAM_PICK: "shadow" }) === "shadow" && pickMode({ EXAM_PICK: "on" }) === "on");
}

// ─── 1番を聞く（使った数は本文が空の回も数える） ───
void (async () => {
  const U: PickUsage = { input_tokens: 1000, output_tokens: 9000, cache_read_input_tokens: 100_000 }, use0 = (): PickUse => ({ calls: 0, usd: 0, hit: 0, miss: 0, empty: 0 });
  const run = async (texts: Array<string | null>, o: Partial<{ maxUsd: number; now: number; endAt: number; usd: number }> = {}) => {
    const use = use0(), asked: string[] = [];
    const r = await askPick<{ v: string }>(async (e, onUsage) => { asked.push(e); onUsage(U); return texts[asked.length - 1] ?? null; }, (s) => (s === "読める" ? { v: s } : null),
      { use, maxUsd: o.maxUsd ?? 1, endAt: o.endAt ?? 10, usdOf: () => o.usd ?? 0.02, now: () => o.now ?? 0 });
    return { use, asked: asked.join(), r: "value" in r ? "読めた" : r.why };
  };
  const a = await run(["読める"]), b = await run([null, "読める"]), c = await run([null, null]), d = await run([null, "読める"], { maxUsd: 0.02 }), e = await run(["読める"], { now: 11 }), f = await run(["崩れ", "読める"]);
  t("聞く: 1回で読めれば1回だけ・額と当たりを数える", a.r === "読めた" && a.asked === "high" && a.use.calls === 1 && a.use.hit === 100_000 && a.use.miss === 1000 && Math.abs(a.use.usd - 0.02) < 1e-9, a);
  t("聞く: 本文が空の回も額と回数に入る（前の形は 0 と数えた）", b.r === "読めた" && b.asked === "high,low" && b.use.calls === 2 && b.use.empty === 1 && Math.abs(b.use.usd - 0.04) < 1e-9, b);
  t("聞く: 空の回で上限に届いたら2回目は聞かない", d.r === "額の上限" && d.asked === "high", d);
  t("聞く: 2回とも空・時間切れ・形の崩れ", c.r === "答えが読めない（2回）" && c.use.empty === 2 && e.r === "時間の上限" && e.asked === "" && f.r === "読めた" && f.use.empty === 0, { c, e, f });
  const src = readFileSync(join(__dirname, "..", "..", "exam-pick.ts"), "utf8");
  t("台本: 使った数は onAutoUsage から足し、中の記録も1回ずつ残す", /onAutoUsage: \(x\) => \{ onUsage\(x\.usage\); try \{ recordAltUsageAuto\(x\); \}/.test(src) && src.split("await callDeepSeek(").length === 2);

  console.log(`exam-pick: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
