// 2026-12-26 作業員W2（台帳 #1769）: 判断の記録の欄の辞書と、その時の把握（grasp）
// 実行: npx tsx app/lib/__tests__/grasp-dictionary.test.ts
// 見る物（構造）: 辞書の欄の決まり・本番の 85 の鍵が全部ある・書く所の走査で辞書に無い鍵／辞書にだけある鍵が無い・同じ鍵を2つの書く所が書く時は clash がある・
//   悪い入力（辞書に無い鍵を書く・衝突）を止める・本文と名前が grasp に漏れない・番の窓（束を読んだ・送信より前）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CONCERN_TOPICS, CUSTOMER_INTENT_SET, DIGEST_FIELDS, DIGEST_SINCE, DIGEST_WRITERS, EMOTION_CAP, EMOTION_SET, EMOTION_SET_OLD, GRASP_DICT_VERSION, GRASP_FIELDS, digestDictSummary, digestFieldOf, digestFromSelected,
  digestKeysInSource, digestWriterRegion, graspFieldsOf, graspOfTurn, graspSelectOf, undocumentedKeys, type GraspDecision,
} from "../grasp-dictionary";
import { GRASP_LEAF_JA } from "../grasp-linkage";
import { LEGACY_EMOTION_CHOICES, MINDSET_STATES, mindsetEmotionLabel, type CustomerMindset } from "../customer-mindset";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log(`ok - ${name}`); } catch (e) { fail++; console.log(`NG - ${name}\n   ${(e as Error).message}`); } };
const ROOT = join(__dirname, "..", "..", "..");

// 12/26 01時の本番の brain_decision_logs.digest に出た鍵（85）と、コードにだけある鍵（23）。消したら止まる
const PROD_KEYS = "ac ad aix al am ar cb cdv ci ck cm co concern cond cp cs cw dc dir dm dp drop ds dv emo emoF emoSrc fa fc fl fs hc hes intent itm la li lp ltc mcl mg mh mif mk mks mm mpr ms msm mtk nl nop odn odp op or pp pr prop q rc rdir rk rl rp rst rv rw sg shift shr sig sn st ta tb tc td timeline tm ts tt tw ver zc".split(" ");
const CODE_ONLY_KEYS = "nd pa cf tl mp dr dpr fg cpf ppf bpn abd dct obc mx ds0 tr tf jbr cxw ls lsm ld noe sxt mtt aat cmb ht rfs rft rfa".split(" "); // 2026-12-26 統括役: noe（W1 #1789・本番に出る前）を足した・12/28 W1 #1964: sxt（駅の想定の読みの時間・既定 off）・12/28 W2 #2025 ②: aat（AIX の後のテンプレの名前・既定 off）・#2025 ③: cmb（組の表の選び・aat と同じスイッチ・既定 off）

t("欄の決まり: 鍵と名前は1つずつ・名前は snake_case・意味と出どころと読む所がある・in は札と数の形だけ・part は取り出し方・out は理由", () => {
  const keys = DIGEST_FIELDS.map((f) => f.key), names = DIGEST_FIELDS.map((f) => f.name);
  assert.equal(new Set(keys).size, keys.length, "鍵が重なっている");
  assert.equal(new Set(names).size, names.length, "名前が重なっている");
  for (const f of DIGEST_FIELDS) {
    assert.match(f.name, /^[a-z][a-z0-9_]*$/, `${f.key} の名前`);
    assert.ok(f.ja && f.meaning && f.from && f.reads, `${f.key} の ja・meaning・from・reads`);
    assert.match(f.since, /^(2026-\d\d-\d\d|コード)$/, `${f.key} の since`);
    assert.ok(Number.isInteger(f.seen) && f.seen >= 0, `${f.key} の seen`);
    assert.equal(f.since === "コード", f.seen === 0, `${f.key}: 本番に出ていない欄だけ since=コード`);
    if (f.leaf) assert.ok(f.leaf in GRASP_LEAF_JA, `${f.key} の葉`);
    if (f.grasp === "out") assert.ok(f.why, `${f.key}: out には理由`);
    if (f.grasp === "part") assert.ok(f.pick && f.why, `${f.key}: part には取り出し方と理由`);
    if (f.grasp === "in") { assert.ok(["label", "labels", "code", "number", "flag"].includes(f.kind), `${f.key}: in は札と数だけ（${f.kind}）`); assert.equal(f.pick, undefined, `${f.key}: in は取り出し方を持たない`); }
    if (f.kind === "text" || f.kind === "object" || f.kind === "time") assert.notEqual(f.grasp, "in", `${f.key}: 文・物・時刻はそのまま入れない`);
  }
  assert.ok(GRASP_FIELDS.every((f) => f.grasp !== "out"));
});

t("本番の 85 の鍵とコードにだけある 28 の鍵が全部辞書にある（本番は seen>0・コードだけは seen=0・12/28 W1 #1964 で sxt を足して 24→25・#2004 ④ で mtt を足して 25→26・W2 #2025 ② で aat を足して 26→27・③ で cmb を足して 27→28）", () => {
  assert.equal(PROD_KEYS.length, 85);
  assert.equal(CODE_ONLY_KEYS.length, 32); // 2026-12-31 4時台 W1 #2003 L2 の4段目: rfa（判断する道の答え・BRAIN_ROUTE_FIT 既定 off）で 31→32／2026-12-29 W1 #2064 F: ht（お客様の型・記録だけ）・#2064 案2: rfs（② の読みの駅と決まりの駅・BRAIN_READ_FIRST 既定 off）・3案: rft（② に足した ms・3案とも既定 off）
  for (const k of PROD_KEYS) { const f = digestFieldOf(k); assert.ok(f, `辞書に無い本番の鍵 ${k}`); assert.ok(f!.seen > 0, `${k} の seen`); }
  for (const k of CODE_ONLY_KEYS) { const f = digestFieldOf(k); assert.ok(f, `辞書に無いコードの鍵 ${k}`); assert.equal(f!.seen, 0, `${k} の seen`); }
  assert.equal(DIGEST_FIELDS.length, PROD_KEYS.length + CODE_ONLY_KEYS.length, "辞書の欄＝本番＋コードだけ");
  const s = digestDictSummary();
  assert.deepEqual([s.fields, s.inProd, s.codeOnly], [117, 85, 32]);
  assert.equal(s.grasp, s.graspIn + s.graspPart);
});

t("書く所の走査: どの書く所も範囲が取れる・書いている鍵は全部辞書にある・辞書の鍵は全部どこかが書いている・2つの書く所が書く鍵には clash がある", () => {
  const per = new Map<string, Set<string>>();
  for (const w of DIGEST_WRITERS) {
    const text = readFileSync(join(ROOT, w.file), "utf8");
    const r = digestWriterRegion(text, w);
    assert.ok(r, `${w.file} に「${w.anchor}」が無い（書く所が動いた＝DIGEST_WRITERS を直す）`);
    const ks = digestKeysInSource(r!);
    assert.ok(ks.length > 0, `${w.file} の鍵が0`);
    assert.deepEqual(undocumentedKeys(ks), [], `${w.file} が辞書に無い鍵を書いている（辞書に1行足す・版を上げる）`);
    for (const k of ks) { if (!per.has(k)) per.set(k, new Set()); per.get(k)!.add(w.file); }
  }
  const stale = DIGEST_FIELDS.map((f) => f.key).filter((k) => !per.has(k));
  assert.deepEqual(stale, [], "辞書にあるのに書く所が無い鍵（書く所が消えた＝retired を書くか DIGEST_WRITERS を足す）");
  const multi = [...per].filter(([, fs]) => fs.size > 1).map(([k]) => k).sort();
  assert.deepEqual(multi.filter((k) => !digestFieldOf(k)?.clash), [], "2つの書く所が同じ鍵を書くのに clash が無い");
  assert.deepEqual(multi, ["fs", "rp", "tt"], "12/26 の衝突は fs・rp・tt の3つ");
});

t("悪い入力の自己点検: 辞書に無い鍵を書く書く所・同じ鍵を書く2つ目の書く所を止める", () => {
  const fake = [
    "export function fakeDigest(meta: Record<string, unknown>) {",
    "  const out: Record<string, unknown> = {};",
    "  (out as Record<string, unknown>).zz9 = meta.x;",
    "  out.qq7 = 1;",
    "  ...(meta.y ? { qq8: 1 } : {}),",
    "  if (out.zz9 === 1) out.intent = \"x\";",
    "  return out;",
    "}",
    "export function after() {",
    "  (out as Record<string, unknown>).nope = 1;",
    "}",
  ].join("\r\n");
  const r = digestWriterRegion(fake, { file: "fake.ts", anchor: "export function fakeDigest(", until: "fn", note: "fake" });
  assert.ok(r && !r.includes("nope"), "関数の終わりで止まる（CRLF でも）");
  const ks = digestKeysInSource(r!);
  assert.deepEqual(undocumentedKeys(ks), ["qq7", "qq8", "zz9"]);
  assert.ok(ks.includes("intent") && !ks.includes("nope"));
  // 2つ目の書く所が intent（clash なし）を書く＝衝突として止まる
  assert.equal(digestFieldOf("intent")?.clash, undefined);
  assert.deepEqual(digestKeysInSource("  update({ digest: { ...dg, rdir, rst, zz1 } })"), ["rdir", "rst", "zz1"]);
  assert.deepEqual(digestKeysInSource("  update({ digest: { ...(row.digest ?? {}), rp } })"), ["rp"]);
  assert.deepEqual(digestKeysInSource("    mg: (() => { return g ? { p: g.property, pt: g.point, s: g.solve, q: g.quote } : null; })(),"), ["mg", "q"], "mg の中の p・pt・s は鍵ではない");
  assert.deepEqual(digestKeysInSource("  ...(cacheWarm ? { cw: compactCacheWarm(cacheWarm, cacheWarmModeNow, h ?? null) } : {}),"), ["cw"], "呼び出しの引数を鍵にしない");
});

// 本文・名前の見本（作り物）。grasp に1字も出てはいけない
const NAME = "テスト荘101号室", BODY = "本文ダミー";
const leakyDigest = (): Record<string, unknown> => ({
  ts: "2026-12-20T01:00:00Z", intent: "question", q: [`${NAME}は空いていますか${BODY}`, "初期費用は？"], concern: `費用:${NAME}の家賃`, cond: "rent_change", hes: "thinking",
  emo: "前向き", aix: null, prop: NAME, sig: "soft", dir: `${NAME}を勧める${BODY}`, timeline: `${BODY}3月`, shift: "decision", drop: BODY, tc: "1:r0p1a0n0",
  la: "property_send", ds: "rule", rw: "a→b@rule", dm: 1, nd: "dh:x", pa: `${BODY}|s`, tl: BODY, ci: `ack|h|${NAME}|a1`, hc: "ax:x", cm: `other|ln,cp|st4|m`, rk: "s0/1", dr: "x",
  dpr: "due:x", dp: "d:複数の依頼", rl: "cp,wr", fc: `promise_make:check|${NAME}`, tt: "m1s1", fg: "c2", tm: "single:R", or: "judge>writer", al: "T9/d:judge", co: "T5|ack",
  itm: "1.0|2.0|1", mpr: "mp-v2|s", cpf: "a", ppf: "r", bpn: "viewing_arrange", abd: "reply", dct: "a+b", msm: "a:property_send", mtk: "k1,k2", obc: "abcd1234",
  cb: "T9|p:answer|m:2", fl: "m:10-0|viewing_flow|f:-|p:-|n:-|?:", fa: "x:y", dv: "4/4|8/10", mh: "2/2", td: "約0/1", tb: "sonnet", rp: "keep", mp: BODY,
  fs: "sent_ignored,shorter", cf: "stage", lp: NAME, ltc: "1:r0p1a0n0", zc: true, op: `${NAME}様、お世話になっております`, ms: "急いでいる|-|-|-",
  mg: { p: NAME, pt: "費用", s: "a", q: BODY }, shr: "x:1|2ms", mif: "期限なし", nl: "お礼・了承・質問", cw: { on: false, r: "below_threshold", n: 1, th: 3, m: "shadow", h: "abc" },
  emoF: "急いでいる", emoSrc: "brain", rv: { p: "返信", s: "返信（手打ち）", m: "diff", w: "takeuchi", g: "forward", x: NAME }, sg: "proposing", mx: [BODY],
  mm: [`${NAME}の募集状況`], mk: ["vacancy_status"], mks: true, pr: { n: 2, asks: 1, asked: 0, convey: 1, dropped: 0, toConfirm: 1, mismatch: 0, noItem: false, h: { x: NAME }, pulled: { y: NAME } },
  ad: { pick: "viewing_invite/通常", brain: "property_send/normal", changed: true, sb: "promise", why: `${NAME}の理由`, cf: NAME, also: [NAME], cands: ["a", "b", "c"], mode: "shadow" },
  am: { want: NAME, why: BODY, topic: NAME }, ac: { answer: "promise", key: null, cands: ["a"], why: [NAME], note: BODY, mode: "shadow" }, rc: "promise",
  dc: { before: "1:r0p1a0n0", topics: [NAME] }, ver: { sw: "1b545e72" }, nop: "timeout", tw: true, pp: true,
  cdv: { v: "v1", p: "reply", r: 1, c: [NAME, "x"], mp: 1, dk: null, n: "pickup", b: null, sc: "ack", o: [`${NAME}の約束`], sg: { q: NAME }, t: 0 },
  ds0: "rule", cp: "proposing", cs: `${NAME}${BODY}`, st: `${NAME}${BODY}`, jbr: { u: BODY }, mcl: { o: 1, p: NAME }, cxw: 1,
  sn: { tw: 1, tv: 0, se: 2, ch: 1, oi: 0, ou: 1, po: 1, ao: 0, cf: 0, x: NAME }, ls: "a,b", lsm: "m", ar: "proposing|brought_property|-|v1", ld: "e:1|p:0|d:0|k:1",
  odp: "1|check|0", odn: "0|0|0", ck: `closed|募集状況|3|${NAME}`, ta: [`vacancy:${NAME}`, `t:${BODY}の話`, "procedure"], li: BODY, tr: `property|${NAME}|q||`, tf: "a×b",
  rdir: "promise", rst: "hold",
});

t("本文と名前は grasp に1字も出ない（文の欄は out か数・有る無し・札の部分だけ）", () => {
  const g = graspFieldsOf(leakyDigest());
  const s = JSON.stringify(g);
  assert.ok(!s.includes(NAME) && !s.includes("テスト荘"), `名前が漏れた: ${s.slice(0, 300)}`);
  assert.ok(!s.includes(BODY), "本文が漏れた");
  for (const f of DIGEST_FIELDS.filter((x) => x.grasp === "out")) assert.ok(!(f.name in g), `out の ${f.key} が入った`);
  for (const k of Object.keys(g)) assert.ok(GRASP_FIELDS.some((f) => f.name === k), `辞書の名前でない ${k}`);
});

t("取り出し: 札と数の形（aix の null は reply・2択の古い印 tc=true と fast_slow の物は入れない・懸念は12の話題だけ）", () => {
  const g = graspFieldsOf(leakyDigest());
  assert.equal(g.customer_intent, "question");
  assert.equal(g.brain_move, "reply", "aix の null＝返信");
  assert.equal(g.questions_n, 2);
  assert.equal(g.concern_topic, "費用");
  assert.equal(g.has_property, true);
  assert.equal(g.has_timeline, true);
  assert.equal(g.ask_routes, "1:r0p1a0n0");
  assert.equal(g.intake_scene, "ack|h");
  assert.equal(g.conductor_scene, "other");
  assert.equal(g.focus, "promise_make:check");
  assert.equal(g.brief, "T9|p:answer");
  assert.equal(g.check_tag, "closed|募集状況|3");
  assert.deepEqual(g.asks_about, ["vacancy", "t", "procedure"]);
  assert.equal(g.flow_signals, "sent_ignored,shorter");
  assert.equal(g.feeling_table, "m:10-0|viewing_flow|f:-|p:-|n:-|?:");
  assert.deepEqual(g.aix_desk, { pick: "viewing_invite/通常", brain: "property_send/normal", changed: true, sb: "promise", n_cands: 3 });
  assert.deepEqual(g.aix_consult, { answer: "promise", n_cands: 1 });
  assert.equal(g.aix_missing, true);
  assert.deepEqual(g.priority_counts, { n: 2, asks: 1, asked: 0, convey: 1, dropped: 0, toConfirm: 1, mismatch: 0, noItem: false });
  assert.deepEqual(g.situation_counts, { tw: 1, tv: 0, se: 2, ch: 1, oi: 0, ou: 1, po: 1, ao: 0, cf: 0 });
  assert.deepEqual(g.last_review, { p: "返信", s: "返信（手打ち）", m: "diff", w: "takeuchi", g: "forward" });
  assert.deepEqual(g.conductor_decision, { v: "v1", p: "reply", r: 1, n: "pickup", sc: "ack", mp: 1, n_cands: 2, n_open: 1 });
  assert.deepEqual(g.material_missing_keys, ["vacancy_status"]);
  assert.equal(g.two_choice, true);
  assert.equal(g.route, "proposing|brought_property|-|v1");
  const old = graspFieldsOf({ tc: true, fs: { mode: "fast" }, concern: "家賃以外:語", fl: "m:10-0|気持ち|f:-", aix: "property_send", q: "形が違う" });
  assert.equal(old.ask_routes, undefined, "tc=true（2択の古い印）は入れない");
  assert.equal(old.flow_signals, undefined, "fast_slow の物は入れない");
  assert.equal(old.concern_topic, undefined, "12の話題に無い topic は入れない");
  assert.equal(old.feeling_table, undefined, "ASCII でない表の行は入れない");
  assert.equal(old.brain_move, "property_send");
  assert.equal(old.questions_n, undefined);
  assert.ok(CONCERN_TOPICS.includes("ペット駐車場"));
  assert.deepEqual(graspFieldsOf({}), {}, "鍵の無い欄は入れない（aix も）");
  assert.deepEqual(graspFieldsOf(null), {});
});

const MS = Date.parse("2026-12-20T03:00:00Z"), MIN = 60_000, H = 3_600_000;
const dec = (id: string, createdMs: number, msgMs: number | null, digest: Record<string, unknown> | null = { intent: "question", aix: null }): GraspDecision => ({ id, createdMs, msgMs, digest });
t("番の窓: 束のお客様の通を読み・送信より前に作られた一番新しい判断（前の束だけ＝stale・送信の後だけ＝late・無い＝none・digest の前＝before_digest）", () => {
  const turnAt = MS, send = MS + 30 * MIN;
  const ds = [
    dec("prev", MS - 2 * H, MS - 2 * H - MIN), // 前の束を読んだ
    dec("a", MS + 2 * MIN, MS + MIN, { intent: "question", aix: "property_send" }),
    dec("b", MS + 20 * MIN, MS + 10 * MIN, { intent: "desire", aix: null }), // 一番新しい（読んだ通が後）
    dec("late", MS + 40 * MIN, MS + 25 * MIN, { intent: "decision", aix: "x" }), // 送信の後に作った＝入れない
    dec("nodg", MS + 25 * MIN, MS + 24 * MIN, null), // digest が無い
  ];
  const r = graspOfTurn(ds, turnAt, send);
  assert.equal(r.why, "ok");
  assert.equal(r.cell?.id, "b");
  assert.equal(r.cell?.n, 2, "束を読んで送信より前の判断は a と b");
  assert.equal(r.cell?.lag_min, 10);
  assert.equal(r.cell?.msg_at, new Date(MS + 10 * MIN).toISOString());
  assert.equal(r.cell?.v, GRASP_DICT_VERSION);
  assert.deepEqual(r.cell?.f, { customer_intent: "desire", brain_move: "reply" });
  assert.equal(graspOfTurn([ds[0], ds[3]], turnAt, send).why, "late", "束を読んだ判断が送信の後だけ");
  assert.equal(graspOfTurn([ds[0]], turnAt, send).why, "stale", "前の束の判断だけ（24時間の内）");
  assert.equal(graspOfTurn([dec("old", MS - 3 * 24 * H, MS - 3 * 24 * H)], turnAt, send).why, "none");
  assert.equal(graspOfTurn([], turnAt, send).why, "none");
  assert.equal(graspOfTurn(ds, turnAt, Number.NaN).why, "no_send");
  assert.equal(graspOfTurn(ds, Date.parse("2026-09-01T00:00:00Z"), Date.parse(DIGEST_SINCE) - 1).why, "before_digest");
  // 読んだ通の時刻が無い行は作った時刻で窓に入れる
  const noTs = graspOfTurn([dec("c", MS + 5 * MIN, null)], turnAt, send);
  assert.equal(noTs.cell?.id, "c");
  assert.equal(noTs.cell?.msg_at, null);
  // 束の最初の1秒前までは同じ束（表の turn_at と通の時刻のずれ）
  assert.equal(graspOfTurn([dec("edge", MS + MIN, MS - 500)], turnAt, send).cell?.id, "edge");
});

t("読む所: select は grasp に入れる欄だけ（out の文の欄は取らない）・行から digest の形に戻す（取った欄は null も入れる）", () => {
  const sel = graspSelectOf();
  assert.ok(sel.includes("g_intent:digest->intent") && sel.includes("g_emoF:digest->emoF"));
  for (const k of ["dir", "li", "st", "cs", "mg", "op", "lp", "mm", "drop", "ts"]) assert.ok(!sel.includes(`digest->${k},`) && !sel.endsWith(`digest->${k}`), `out の ${k} を取っている`);
  assert.equal(sel.split(", ").length, GRASP_FIELDS.length);
  const d = digestFromSelected({ g_intent: "chat", g_aix: null, id: 1 });
  assert.equal(d.intent, "chat");
  assert.ok("aix" in d && d.aix === null);
  assert.equal(graspFieldsOf(d).brain_move, "reply");
  assert.equal(Object.keys(d).length, GRASP_FIELDS.length);
});

// 2026-12-31 作業員W2（台帳 #2148・統括役 12/31 13時台の OK「案A」）: 値の組（set・任意の欄）。値の例（values）は今まで通りで、組の中にあればよい。
//   意図の組は brain-core の enum の門（CUSTOMER_INTENTS）と出力の型（customer_intent の字・2か所）と同じ7つ（brain-core は読むだけ・1字も変えない）。
//   写し（grasp-reread の INTENT_LABELS・save-reply-example の CUSTOMER_INTENTS）も同じ組か止める＝どこかが札を足したら辞書の組も足す
const wordsOf = (s: string): string[] => [...s.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
const sorted = (xs: readonly string[]): string[] => [...xs].sort();
t("値の組（#2148）: 組は札1つの欄だけ・空でなく重なりなし・正本の場所つき・値の例は組か旧の札の中（#2147）・意図の組は brain-core の門と型と写しの7つと同じ", () => {
  const withSet = DIGEST_FIELDS.filter((f) => f.set !== undefined);
  assert.ok(withSet.some((f) => f.key === "intent"), "意図の欄に組が無い");
  for (const f of withSet) {
    assert.equal(f.kind, "label", `${f.key}: 組は札1つの欄だけ`);
    assert.ok(f.set!.length > 0 && new Set(f.set).size === f.set!.length, `${f.key}: 組が空か重なっている`);
    assert.ok(!!f.setFrom && f.setFrom.trim().length > 0, `${f.key}: 組の正本の場所が無い`);
    // 2026-12-31 #2147: 値の例は組か旧の札の中（気持ちの値の例には旧の4択の 前向き・普通・不安 がある）
    for (const v of (f.values ?? "").split("・").filter(Boolean)) assert.ok(f.set!.includes(v) || (f.setOld ?? []).includes(v), `${f.key}: 値の例 ${v} が組にも旧の札にも無い`);
    // #2147: 旧の札は空でなく重なりなし・組と重ならない／字数は1以上の整数
    if (f.setOld !== undefined) assert.ok(f.setOld.length > 0 && new Set(f.setOld).size === f.setOld.length && f.setOld.every((o) => !f.set!.includes(o)), `${f.key}: 旧の札が空か重なっているか組と重なる`);
    if (f.setCap !== undefined) assert.ok(Number.isInteger(f.setCap) && f.setCap >= 1, `${f.key}: 字数が1以上の整数でない`);
  }
  assert.ok(DIGEST_FIELDS.filter((f) => f.set === undefined).every((f) => f.setOld === undefined && f.setCap === undefined), "組の無い欄に旧の札か字数がある（#2147）");
  assert.equal(digestFieldOf("intent")!.set, CUSTOMER_INTENT_SET);
  assert.equal(CUSTOMER_INTENT_SET.length, 7);
  const core = readFileSync(join(ROOT, "app/lib/brain-core.ts"), "utf8");
  const gate = /const CUSTOMER_INTENTS = new Set\(\[([^\]]*)\]\)/.exec(core);
  assert.ok(gate, "brain-core の CUSTOMER_INTENTS が見つからない（字が動いた＝この試験の読みを直す）");
  assert.deepEqual(sorted(wordsOf(gate![1])), sorted(CUSTOMER_INTENT_SET), "brain-core の門と辞書の組が違う");
  const types = [...core.matchAll(/customer_intent\?: ((?:"[a-z_]+" \| )+)null;/g)].map((m) => sorted(wordsOf(m[1])));
  assert.ok(types.length >= 1, "brain-core の customer_intent の型が見つからない");
  for (const ty of types) assert.deepEqual(ty, sorted(CUSTOMER_INTENT_SET), "brain-core の出力の型と辞書の組が違う");
  const reread = /export const INTENT_LABELS = \[([^\]]*)\] as const;/.exec(readFileSync(join(ROOT, "scripts/lib/grasp-reread.ts"), "utf8"));
  assert.ok(reread, "grasp-reread の INTENT_LABELS が見つからない");
  assert.deepEqual(sorted(wordsOf(reread![1])), sorted(CUSTOMER_INTENT_SET), "grasp-reread の写しと辞書の組が違う");
  const sre = /const CUSTOMER_INTENTS = new Set\(\[([^\]]*)\]\)/.exec(readFileSync(join(ROOT, "app/api/save-reply-example/route.ts"), "utf8"));
  assert.ok(sre, "save-reply-example の CUSTOMER_INTENTS が見つからない");
  assert.deepEqual(sorted(wordsOf(sre![1])), sorted(CUSTOMER_INTENT_SET), "save-reply-example の写しと辞書の組が違う");
  // 悪い入力: 1つ欠けた組・1つ多い組は正本と違うと分かる（突き合わせ自体が効く）
  assert.notDeepEqual(sorted(wordsOf(gate![1]).filter((w) => w !== "consultation")), sorted(CUSTOMER_INTENT_SET));
  assert.notDeepEqual(sorted([...wordsOf(gate![1]), "other"]), sorted(CUSTOMER_INTENT_SET));
});

// 2026-12-31 作業員W2（台帳 #2147・統括役 12/31 14時台の OK）: 気持ち（emo）の組・旧の札・作る所が切る字数。正本は app/lib/customer-mindset.ts の
//   MINDSET_STATES と mindsetEmotionLabel（辞書は import しない＝ここで作る所の出す物の全部と突き合わせる）。字数は mindsetEmotionLabel の slice と brain-layers の digest の emo の字
const capHeadOf = (s: string, cap: number): string => Array.from(s).slice(0, cap).join("");
/** 作る所 mindsetEmotionLabel の出す物の全部（12種×不安なし・不安あり前向き・不安あり後ろ向き） */
const emotionOutsOf = (): string[] => {
  const axs: Array<CustomerMindset["anxiety"]> = [null, { target: "その他", direction: "前向き" }, { target: "審査", direction: "後ろ向き" }];
  const outs = new Set<string>();
  for (const state of MINDSET_STATES) for (const anxiety of axs) {
    const v = mindsetEmotionLabel({ state, anxiety, hesitation: null, decideGap: null });
    if (v) outs.add(v);
  }
  return [...outs];
};
/** 組が作る所の出す物と同じか（出す物は組の札か、組の札1つの字数の頭＝切れ／組の札は全部、そのままか切れた形で出る） */
const setMatchesOuts = (set: readonly string[], cap: number, outs: readonly string[]): boolean =>
  outs.every((o) => set.includes(o) || set.filter((c) => Array.from(c).length > cap && capHeadOf(c, cap) === o).length === 1)
  && set.every((c) => outs.includes(c) || (Array.from(c).length > cap && outs.includes(capHeadOf(c, cap))));
t("気持ちの組（#2147）: 組＝作る所の出す物の全部（切れは組の札1つの頭）・字数は作る所の字と同じ・旧の札は組と重ならず旧の7択の残りと旧の4択を持つ・切れは1つに決まる・emoF には組を付けない", () => {
  const emo = digestFieldOf("emo")!;
  assert.equal(emo.set, EMOTION_SET);
  assert.equal(emo.setOld, EMOTION_SET_OLD);
  assert.equal(emo.setCap, EMOTION_CAP);
  assert.equal(digestFieldOf("emoF")!.set, undefined, "emoF は作る所 customer-emotion-fill に言葉の仮の札があり組が違う＝付けない");
  const outs = emotionOutsOf();
  assert.ok(outs.length >= MINDSET_STATES.length, "作る所の出す物が読めない");
  assert.ok(setMatchesOuts(EMOTION_SET, EMOTION_CAP, outs), `組と作る所の出す物が違う: ${outs.filter((o) => !EMOTION_SET.includes(o)).join("・")}`);
  assert.ok(outs.includes("先に取られる不安(前") && !outs.includes("先に取られる不安(前向き)"), "作る所が10字で切る（切れの元・#2167 で直したらこの試験と組を見直す）");
  // 字数＝作る所の字（mindsetEmotionLabel の slice 2つ・brain-layers の digest の emo）
  const cm = readFileSync(join(ROOT, "app/lib/customer-mindset.ts"), "utf8");
  const fn = /export function mindsetEmotionLabel\([^)]*\)[^{]*\{([\s\S]*?)\n\}/.exec(cm);
  assert.ok(fn, "customer-mindset の mindsetEmotionLabel が見つからない");
  const caps = [...fn![1].matchAll(/\.slice\(0, (\d+)\)/g)].map((m) => Number(m[1]));
  assert.equal(caps.length, 2, "mindsetEmotionLabel の slice の数が動いた（この試験の読みを直す）");
  for (const c of caps) assert.equal(c, EMOTION_CAP, "mindsetEmotionLabel の字数と辞書の字数が違う");
  const bl = /emo: str\(meta\.customer_emotion, (\d+)\)/.exec(readFileSync(join(ROOT, "app/lib/brain-layers.ts"), "utf8"));
  assert.ok(bl, "brain-layers の digest の emo の字数が見つからない");
  assert.equal(Number(bl![1]), EMOTION_CAP, "digest の emo の字数と辞書の字数が違う");
  // 旧の札: 組と重ならない・旧の7択（CUSTOMER_MINDSET=off の時）の残りと旧の4択（10/09 より前の本番・最後は 10/06）を持つ
  assert.ok(EMOTION_SET_OLD.every((o) => !EMOTION_SET.includes(o)));
  for (const l of LEGACY_EMOTION_CHOICES.split("/")) assert.ok(EMOTION_SET.includes(l) || EMOTION_SET_OLD.includes(l), `旧の7択の ${l} が組にも旧の札にも無い`);
  for (const l of ["前向き", "普通", "不安", "冷めかけ"]) assert.ok(EMOTION_SET_OLD.includes(l), `旧の4択の ${l} が旧の札に無い`);
  // 切れは1つに決まる（字数より長い組の札の頭は組の札どうしで重ならず、組にも旧の札にも無い）
  const heads = EMOTION_SET.filter((c) => Array.from(c).length > EMOTION_CAP).map((c) => capHeadOf(c, EMOTION_CAP));
  assert.equal(new Set(heads).size, heads.length, "切れの頭が重なる");
  for (const h of heads) assert.ok(!EMOTION_SET.includes(h) && !EMOTION_SET_OLD.includes(h), `切れの頭 ${h} が組か旧の札にある`);
  // 悪い入力: 1つ欠けた組・切れの元の札が欠けた組・字数のずれ・作る所に無い札の多い組は違うと分かる
  assert.ok(!setMatchesOuts(EMOTION_SET.filter((s) => s !== "興味が薄い"), EMOTION_CAP, outs));
  assert.ok(!setMatchesOuts(EMOTION_SET.filter((s) => s !== "先に取られる不安(前向き)"), EMOTION_CAP, outs));
  assert.ok(!setMatchesOuts(EMOTION_SET, 9, outs));
  assert.ok(!setMatchesOuts([...EMOTION_SET, "刺さってる"], EMOTION_CAP, outs));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
