// scripts/lib/__tests__/grasp-reread.test.ts — 読み直しの道具（台帳 #2081 (d)・作業員W2 12/30・既定 off）の純関数と台本の形の試験
// 実行: npx tsx scripts/lib/__tests__/grasp-reread.test.ts（LLM も DB も使わない・作り物の文だけ）
//   ①brain-core の字の写し（同じ字が1回ずつ・1つ消えれば点検が落ちる・指示に写しと気持ちの項目・段のスイッチで気持ちの選択肢が変わらない・指紋）
//   ②材料の切り目（msg_at の通まで・無ければ判断の時刻・読めなければ送らない）③候補（欄・層・駅・時刻・会話ごと2番・新しい順）
//   ④送る文（並べ直し・画像とファイルは決まった字・12通・600字・★・伏せ・申込の名残は全部の通で・審査の事情・最後の通）
//   ⑤答えを札に（許可リスト・段の直し・気持ちの部品・旧の字）⑥比べ（気持ちの12種・向きの印・1段違い・迷いなし・同じ鍵は後ろ）
//   ⑦効き（Brier の手計算・学ぶ側から確かめの会話を除く・買う合図の無い行は買う合図の学びから除く）⑧結末の印 ⑨費用と上限 ⑩送り先の守り（名札）
//   ⑪台本の形（夜だけ・入口→YUMA→守り→表→指紋→門→上限→fetch→答えのモデル→finally・fetch は1か所・答えの文を残さない・DB に書かない）と変異
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MINDSET_GAP_NEAR_RULE, MINDSET_STATES, mindsetFreshOutputItem } from "../../../app/lib/customer-mindset";
import { OPENAI_DEFAULT_MODEL } from "../../../app/lib/llm-alt-provider";
import { PLAIN_REPLY_ACTION, frsWriterModelOf, plainRouteCheck } from "../plain-reply-control";
import {
  BRAIN_DEFS, GRASP_REREAD_ACTION, GRASP_REREAD_MAX_USD, GRASP_REREAD_MSGS, GRASP_REREAD_MSG_CHARS, GRASP_REREAD_SRC, GRASP_REREAD_VERSION, REREAD_COMPARE,
  brainDefNeedles, compareOf, graspIdOf, labelBrierOf, parseRereadAnswer, periodOf, realFieldsOf, rereadAgreeOf, rereadCandidatesOf, rereadCapOf, rereadCutoffOf,
  rereadEffectOf, rereadMsgsOf, rereadPromptOf, rereadReserveUsd, rereadScoreLines, rereadScoreOf, rereadSkipLine, rereadSysFingerprint, rereadSystemOf, rereadUserOf,
  rereadByNodeOf, REREAD_NO_NODE, REREAD_NODE_MIN_N,
  stateOf, tableRowOutcomeOf,
  type RealFields, type RereadCandIn, type RereadFields, type RereadMsg, type RereadMsgRow, type RereadPick, type RereadResultRow, type RereadTrain,
} from "../grasp-reread";

let n = 0;
const t = (name: string, f: () => void) => { try { f(); n++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const ROOT = join(__dirname, "..", "..", "..");
const norm = (s: string) => s.replace(/\r\n/g, "\n");
const BRAIN = norm(readFileSync(join(ROOT, "app", "lib", "brain-core.ts"), "utf8"));
const CLI = norm(readFileSync(join(ROOT, "scripts", "grasp-reread.ts"), "utf8"));
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
/** 最初の1か所だけ置き換える（置き換えの字の $ を読まない） */
const rep1 = (s: string, a: string, b: string) => { const i = s.indexOf(a); return i < 0 ? s : s.slice(0, i) + b + s.slice(i + a.length); };

// ─── ① brain-core の字の写し ─────────────────────────────────────────────────
/** 写しの字が brain-core に1回ずつあるか（無い・2回以上の鍵を返す） */
const driftOf = (brain: string) => brainDefNeedles().filter(({ needle }) => count(brain, needle) !== 1).map(({ key }) => key);
t("brain-core の字の写し: 鍵ごとの字が brain-core に1回ずつある（brain-core の字が変われば落ちる）", () => {
  assert.equal(brainDefNeedles().length, Object.keys(BRAIN_DEFS).length);
  assert.deepEqual(driftOf(BRAIN), []);
});
t("brain-core の字の写し（変異）: 1つ消す・1字変える・2回にする と点検が落ちる", () => {
  for (const { key, needle } of brainDefNeedles()) {
    assert.deepEqual(driftOf(rep1(BRAIN, needle, "")), [key], `${key} を消す`);
    const mid = Math.floor(needle.length / 2);
    assert.deepEqual(driftOf(rep1(BRAIN, needle, `${needle.slice(0, mid)}＃${needle.slice(mid + 1)}`)), [key], `${key} の1字を変える`);
    assert.deepEqual(driftOf(rep1(BRAIN, needle, `${needle}\n${needle}`)), [key], `${key} を2回にする`);
  }
});
t("指示: 写しの字を全部・気持ちの項目（既定の段の字）・12種の気持ちを含み、毎回同じ字（会話の中身は入らない）", () => {
  const sys = rereadSystemOf();
  for (const [k, v] of Object.entries(BRAIN_DEFS)) assert.ok(sys.includes(v), k);
  assert.ok(sys.includes(mindsetFreshOutputItem({})));
  for (const s of MINDSET_STATES) assert.ok(sys.includes(s), s);
  assert.equal(sys, rereadSystemOf());
  assert.ok(sys.includes("JSON のみ") && sys.includes("★"));
});
t("気持ちの項目: MINDSET_GAP_NEAR_ONLY が on でも足されるのは decide_gap の決まりだけ（12種の選択肢は同じ）・旧の7択は CUSTOMER_MINDSET=off の時だけ", () => {
  const off = mindsetFreshOutputItem({}), on = mindsetFreshOutputItem({ MINDSET_GAP_NEAR_ONLY: "on" });
  assert.ok(on.includes(MINDSET_GAP_NEAR_RULE) && !off.includes(MINDSET_GAP_NEAR_RULE));
  assert.equal(on.replace(MINDSET_GAP_NEAR_RULE, ""), off);
  assert.ok(off.includes(MINDSET_STATES.join("/")) && on.includes(MINDSET_STATES.join("/")));
  assert.ok(mindsetFreshOutputItem({ CUSTOMER_MINDSET: "off" }).startsWith(`"emotion"`));
});
t("指紋: 指示の字の sha1 の頭12字（回す時に番の表の指紋と比べる）", () => {
  const fp = rereadSysFingerprint();
  assert.match(fp, /^[0-9a-f]{12}$/);
  assert.equal(fp, createHash("sha1").update(rereadSystemOf()).digest("hex").slice(0, 12));
});
t("版と印: 印は reread@版（本物の読み grasp と混ぜない）・名札は exam_grasp_reread・上限は $1", () => {
  assert.equal(GRASP_REREAD_SRC, `reread@${GRASP_REREAD_VERSION}`);
  assert.ok(GRASP_REREAD_SRC.startsWith("reread@"));
  assert.equal(GRASP_REREAD_ACTION, "exam_grasp_reread");
  assert.equal(GRASP_REREAD_MAX_USD, 1);
});

// ─── ② 材料の切り目 ─────────────────────────────────────────────────────
t("材料の切り目: msg_at の通まで（+1ms＝その通を含む）・無ければ判断の時刻・どちらも読めなければ null", () => {
  assert.deepEqual(rereadCutoffOf({ msg_at: "2026-12-01T01:00:00.000Z", at: "2026-12-01T01:05:00.000Z" }), { ms: Date.parse("2026-12-01T01:00:00.000Z") + 1, from: "msg_at" });
  assert.deepEqual(rereadCutoffOf({ msg_at: null, at: "2026-12-01T01:05:00.000Z" }), { ms: Date.parse("2026-12-01T01:05:00.000Z"), from: "at" });
  assert.equal(rereadCutoffOf({ msg_at: "読めない", at: "2026-12-01T01:05:00.000Z" })?.from, "at");
  for (const bad of [null, undefined, "x", 3, [], [{ at: "2026-12-01T01:05:00.000Z" }], {}, { at: "no" }, { msg_at: 5, at: 6 }]) assert.equal(rereadCutoffOf(bad), null, JSON.stringify(bad));
});
t("判断の id: grasp.id の字だけ（空・無い・形が違えば null）", () => {
  assert.equal(graspIdOf({ id: "abc" }), "abc");
  for (const bad of [null, {}, { id: "" }, { id: 3 }, ["abc"], "abc"]) assert.equal(graspIdOf(bad), null, JSON.stringify(bad));
});

// ─── ③ 候補 ───────────────────────────────────────────────────────────
const F = { customer_intent: "question", emotion: "普通の依頼", hesitancy: null, purchase_signal: "soft", checkpoint_stage: "proposing", stage_now: "proposing", mindset: "普通の依頼|||" };
const iso = (day: number, h = 0) => new Date(Date.UTC(2026, 11, day, h)).toISOString();
const G = (id: string, msgAt: string | null, at: string | null, f: Record<string, unknown> = F) => ({ id, at, msg_at: msgAt, f });
const C = (conv: string, day: number, over: Partial<RereadCandIn> = {}): RereadCandIn =>
  ({ key: `${conv.slice(0, 8)}|${iso(day)}`, conv, at: iso(day), grasp: G(`g-${conv.slice(0, 4)}-${day}`, iso(day, 1), iso(day, 2)), mode: "fresh", node: "proposing", ...over });
t("候補: 読み・5つの欄・今回の層・申込の後の駅・時刻を見て、新しい順に会話ごと2番まで（外した番は会話の2番を使わない）", () => {
  const A = "aaaaaaaa-1", B = "bbbbbbbb-1";
  const rows: RereadCandIn[] = [
    C(A, 1), C(A, 2), C(A, 3), C(A, 4, { grasp: G("g-a-4", iso(4, 1), iso(4, 2), { ...F, mindset: null }) }),
    C(B, 5, { grasp: null }), C(B, 6, { grasp: { at: iso(6), f: F } }), C(B, 7, { mode: "full" }), C(B, 8, { mode: null }),
    C(B, 9, { node: "applying" }), C(B, 10, { node: "won" }), C(B, 11, { grasp: G("g-b-11", null, null) }), C(B, 12, { grasp: G("g-b-12", null, iso(12, 3)) }),
  ];
  const { cands, skipped } = rereadCandidatesOf(rows);
  assert.deepEqual(cands.map((c) => c.at), [iso(12), iso(3), iso(2)]);
  assert.deepEqual(skipped, { no_grasp: 2, fields: 1, not_fresh: 2, post_apply: 2, no_time: 1, per_conv: 1 });
  assert.equal(cands[0].cut, iso(12, 3), "msg_at が無ければ判断の時刻");
  assert.equal(cands[1].cut, new Date(Date.parse(iso(3, 1)) + 1).toISOString(), "msg_at の通を含む");
  assert.equal(cands[1].gid, "g-aaaa-3");
  assert.deepEqual(cands[1].real, realFieldsOf(F));
  assert.equal(rereadCandidatesOf(rows, { perConv: 1 }).cands.filter((c) => c.conv === A).length, 1);
});
t("本物の札: grasp.f の名の鍵・空の字は null・形が違えば全部 null", () => {
  assert.deepEqual(realFieldsOf(F), { intent: "question", emo: "普通の依頼", hes: null, sig: "soft", cp: "proposing", sg: "proposing", ms: "普通の依頼|||" });
  assert.deepEqual(realFieldsOf({ customer_intent: "  ", emotion: 3 }), { intent: null, emo: null, hes: null, sig: null, cp: null, sg: null, ms: null });
  assert.deepEqual(realFieldsOf(null), realFieldsOf([]));
});

// ─── ④ 送る文 ──────────────────────────────────────────────────────────
t("通の並べ直し: どの順の行も古い順に・画像とファイルは決まった字（ファイルの名を渡さない）・時刻の無い行は落とす", () => {
  const rows: RereadMsgRow[] = [
    { sender: "customer", text: null, image_url: "https://x/y/img-秘密.jpg", created_at: "2026-12-01T03:00:00.000Z" },
    { sender: "staff", text: "", file_url: "https://x/見積_山田様.pdf", created_at: "2026-12-01T02:00:00.000Z" },
    { sender: "customer", text: "こんにちは", created_at: "2026-12-01T01:00:00.000Z" },
    { sender: null, text: "x", created_at: undefined as unknown as string },
  ];
  const m = rereadMsgsOf(rows);
  assert.deepEqual(m.map((x) => x.text), ["こんにちは", "［ファイル］", "［画像］"]);
  assert.deepEqual(m.map((x) => x.sender), ["customer", "staff", "customer"]);
  assert.ok(!JSON.stringify(m).includes("秘密") && !JSON.stringify(m).includes("山田"));
});
const M = (sender: string, text: string, min: number): RereadMsg => ({ sender, text, at: new Date(Date.parse("2026-12-01T00:00:00.000Z") + min * 60_000).toISOString() });
const BASE: RereadMsg[] = [M("staff", "山田様 お問い合わせありがとうございます。", 0), M("customer", "駐車場はありますか", 5), M("staff", "ございます", 10), M("customer", "初期費用も知りたいです", 15), M("customer", "見積もりお願いします", 16)];
const okPrompt = (msgs: RereadMsg[], name: string | null = "山田 太郎") => { const r = rereadPromptOf({ msgs, customerName: name }); assert.ok(r.ok, JSON.stringify(r)); return r as Extract<ReturnType<typeof rereadPromptOf>, { ok: true }>; };
const skipOf = (msgs: RereadMsg[], name: string | null = null) => { const r = rereadPromptOf({ msgs, customerName: name }); assert.equal(r.ok, false, "送らないはず"); return r as Extract<ReturnType<typeof rereadPromptOf>, { ok: false }>; };
t("送る文: 古い順・JST の時刻・お客様とこちらの札・★ は最後のこちらの通より後のお客様の通だけ・名前は YUMA・指示は決まった字", () => {
  const r = okPrompt(BASE);
  const lines = r.user.split("\n");
  assert.equal(lines[0], "【会話（古い順・★ が今回のお客様の発言）】");
  assert.deepEqual(lines.slice(1).map((l) => l.replace(/^\[[^\]]+\] /, "")), [
    "こちら: YUMA様 お問い合わせありがとうございます。", "お客様: 駐車場はありますか", "こちら: ございます", "★お客様: 初期費用も知りたいです", "★お客様: 見積もりお願いします",
  ]);
  assert.ok(lines[1].startsWith("[12/01 09:00] "), lines[1]);
  assert.ok(!r.user.includes("山田") && !r.user.includes("太郎"));
  assert.equal(r.system, rereadSystemOf());
  assert.equal(r.chars, r.system.length + r.user.length);
  assert.equal(rereadUserOf(BASE.slice(0, 2)).split("\n")[2].includes("★お客様"), true, "こちらの通の後の1通目から ★");
});
t("送る文: 新しい方から 12通だけ・1通は 600字まで・空白は1つに", () => {
  const many = Array.from({ length: 15 }, (_, k) => M(k % 2 ? "customer" : "staff", `通${k}`, k)).concat([M("customer", `${"あ".repeat(700)}\n\n終わり`, 20)]);
  const r = okPrompt(many);
  const lines = r.user.split("\n").slice(1);
  assert.equal(lines.length, GRASP_REREAD_MSGS);
  assert.ok(lines[0].endsWith(`通${16 - GRASP_REREAD_MSGS}`), lines[0]);
  assert.ok(lines[lines.length - 1].includes("あ".repeat(GRASP_REREAD_MSG_CHARS - 0).slice(0, GRASP_REREAD_MSG_CHARS)) && !lines[lines.length - 1].includes("あ".repeat(GRASP_REREAD_MSG_CHARS + 1)));
  assert.ok(!r.user.includes("終わり"), "600字で切る");
});
t("送らない: 会話が無い・文が空だけ・最後の通がこちら", () => {
  assert.equal(skipOf([]).why, "empty");
  assert.equal(skipOf([M("customer", "  ", 0), M("customer", "", 1)]).why, "empty");
  assert.equal(skipOf([...BASE, M("staff", "承知しました", 20)]).why, "no_customer_last");
});
t("送らない: 申込の書類・個人の値の名残（伏せる前の1通ずつ・渡す 12通の外の古い通でも＝試験と同じく書類の後の番は送らない）", () => {
  assert.deepEqual(skipOf([...BASE.slice(0, 4), M("customer", "携帯は 090-1234-5678 です", 30)]), { ok: false, why: "application", kind: "携帯電話の番号" });
  assert.equal(skipOf([...BASE, M("customer", "メールは taro@example.com です", 30)]).kind, "メールアドレス");
  assert.equal(skipOf([M("staff", "申込者様記入欄をご確認ください", 0), ...BASE.slice(1)]).kind, "申込フォームの欄");
  const old = [M("customer", "携帯は 090-1234-5678 です", 0), ...Array.from({ length: 14 }, (_, k) => M(k % 2 ? "customer" : "staff", `通${k}`, k + 1))];
  assert.equal(old[old.length - 1].sender, "customer");
  assert.equal(skipOf(old).why, "application", "12通の外の書類でも送らない");
});
t("送らない: 審査の事情（決まりの文を外してから・伏せた後の文と伏せる前の文の両方に網）", () => {
  const r = skipOf([...BASE, M("customer", "実は借金があるのですが審査は大丈夫ですか", 30)]);
  assert.equal(r.why, "screening");
  assert.equal(r.kind, "借金・滞納・信用");
});

// ─── ⑤ 答えを札に ───────────────────────────────────────────────────────
const P = (o: unknown, sg: string | null = null) => parseRereadAnswer(typeof o === "string" ? o : `答え: ${JSON.stringify(o)} 以上`, { sg, atMs: Date.parse("2026-12-01T00:00:00Z") });
const fOf = (o: unknown, sg: string | null = null): RereadFields => { const r = P(o, sg); assert.ok(r.ok, JSON.stringify(r)); return (r as { ok: true; f: RereadFields }).f; };
t("答え: JSON が無い・読めない は誤り（札にしない）", () => {
  assert.deepEqual(P("ありません"), { ok: false, why: "JSON が無い" });
  assert.deepEqual(P("{ intent: question }"), { ok: false, why: "JSON が読めない" });
  assert.deepEqual(parseRereadAnswer(null, { sg: null, atMs: 0 }), { ok: false, why: "JSON が無い" });
});
t("答え: 許可リストの外は null・買う合図は今回の発言の値（purchase_signal_event）だけ・問いの数は空でない字だけ", () => {
  const f = fOf({ customer_intent: "ask", hesitancy_pattern: "maybe", checkpoint_stage: "closing", purchase_signal_level: "peak", customer_questions: ["駐車場は？", " ", 3] });
  assert.deepEqual(f, { intent: null, emo: null, hes: null, sig: null, cp_raw: null, cp: null, qn: 1 });
  const g = fOf({ customer_intent: "desire", hesitancy_pattern: "thinking", checkpoint_stage: "proposing", purchase_signal_event: "strong", customer_questions: "x" });
  assert.deepEqual([g.intent, g.hes, g.sig, g.cp_raw, g.cp, g.qn], ["desire", "thinking", "strong", "proposing", "proposing", 0]);
});
t("答え: 段の直しは brain-core と同じ（内覧の段の時 hearing/proposing/空 → viewing・applying はそのまま・内覧後で時刻が無ければそのまま・段が無ければそのまま）", () => {
  assert.deepEqual([fOf({ checkpoint_stage: "proposing" }, "viewing_scheduled").cp_raw, fOf({ checkpoint_stage: "proposing" }, "viewing_scheduled").cp], ["proposing", "viewing"]);
  assert.equal(fOf({ checkpoint_stage: "hearing" }, "viewing_arranging").cp, "viewing");
  assert.equal(fOf({}, "viewing_scheduled").cp, "viewing");
  assert.equal(fOf({ checkpoint_stage: "applying" }, "viewing_scheduled").cp, "applying");
  assert.equal(fOf({ checkpoint_stage: "hearing" }, "viewed").cp, "hearing");
  assert.equal(fOf({ checkpoint_stage: "hearing" }, "proposing").cp, "hearing");
  assert.equal(fOf({ checkpoint_stage: "hearing" }, null).cp, "hearing");
});
t("答え: 気持ちは brain-core と同じ部品（不安の向きは「(前向き)」・10字で切る）・mindset が読めなければ emotion の字（10字）・どちらも無ければ null", () => {
  assert.equal(fOf({ mindset: { state: "審査の不安", anxiety: { target: "審査", direction: "前向き" } } }).emo, "審査の不安(前向き)");
  assert.equal(fOf({ mindset: { state: "先に取られる不安", anxiety: { target: "先に取られる", direction: "前向き" } } }).emo, "先に取られる不安(前");
  assert.equal(fOf({ mindset: { state: "刺さっている" } }).emo, "刺さっている");
  assert.equal(fOf({ mindset: { state: "うれしい" }, emotion: "前向き" }).emo, "前向き");
  assert.equal(fOf({ emotion: "とても前向きで急いでいる様子" }).emo, "とても前向きで急いで");
  assert.equal(fOf({ mindset: { state: "うれしい" } }).emo, null);
});

// ─── ⑥ 比べ ───────────────────────────────────────────────────────────
const R = (o: Partial<RealFields> = {}): RealFields => ({ intent: "question", emo: "普通の依頼", hes: null, sig: "soft", cp: "proposing", sg: "proposing", ms: "x", ...o });
const RR = (o: Partial<RereadFields> = {}): RereadFields => ({ intent: "question", emo: "普通の依頼", hes: null, sig: "soft", cp_raw: "proposing", cp: "proposing", qn: 0, ...o });
t("向きの印を除く: 「(前向き)」も 10字で切れた「(前」も除く・印の無い字はそのまま", () => {
  assert.equal(stateOf("先に取られる不安(前"), "先に取られる不安");
  assert.equal(stateOf("審査の不安(前向き)"), "審査の不安");
  assert.equal(stateOf("刺さっている"), "刺さっている");
  assert.equal(stateOf(null), null);
});
t("比べ: 気持ちの12種の見方は本物が旧の字（前向き・普通 等）の番を外す・向きの印を除く見方・迷いの空は迷いなし・買う合図の1段違い", () => {
  assert.equal(compareOf("emo12", R({ emo: "前向き" }), RR({ emo: "刺さっている" })), null);
  assert.deepEqual(compareOf("emo12", R({ emo: "審査の不安(前向き)" }), RR({ emo: "審査の不安" })), { a: "審査の不安(前向き)", b: "審査の不安", same: false });
  assert.equal(compareOf("emo_state", R({ emo: "審査の不安(前向き)" }), RR({ emo: "審査の不安" }))?.same, true);
  assert.equal(compareOf("emo", R({ emo: "前向き" }), RR({ emo: "刺さっている" }))?.same, false);
  assert.deepEqual(compareOf("hes", R({ hes: null }), RR({ hes: null })), { a: "迷いなし", b: "迷いなし", same: true });
  assert.equal(compareOf("sig_near", R({ sig: "soft" }), RR({ sig: "strong" }))?.same, true);
  assert.equal(compareOf("sig_near", R({ sig: "none" }), RR({ sig: "strong" }))?.same, false);
  assert.equal(compareOf("sig_near", R({ sig: null }), RR({ sig: "none" }))?.same, false);
  assert.equal(compareOf("sig", R({ sig: null }), RR({ sig: null }))?.same, true);
  assert.equal(compareOf("cp_raw", R({ cp: "viewing" }), RR({ cp_raw: "proposing", cp: "viewing" }))?.same, false);
  assert.equal(compareOf("cp", R({ cp: "viewing" }), RR({ cp_raw: "proposing", cp: "viewing" }))?.same, true);
  for (const k of REREAD_COMPARE) if (k !== "emo12") assert.notEqual(compareOf(k, R({ emo: "前向き" }), RR()), null, k);
});
const ROW = (key: string, real: RealFields, reread: RereadFields | null, o: Partial<RereadResultRow> = {}): RereadResultRow => ({
  v: GRASP_REREAD_VERSION, src: GRASP_REREAD_SRC, set: "check", key, conv8: key.slice(0, 8), at: iso(1), period: "claude", runAt: iso(2), model: "gpt-x", real, reread, skip: null, skipKind: null, err: null, usd: 0.001, chars: 100, ...o,
});
t("合う割合: 読み直しのある行だけ・同じ鍵は後ろの行・誤りと送らない行は数えない・違いの組を数える・12種の見方は外した番を分母に入れない", () => {
  const rows = [
    ROW("k1", R(), RR({ intent: "desire" })), ROW("k1", R(), RR()), ROW("k2", R({ emo: "前向き" }), RR({ emo: "刺さっている", intent: "chat" })),
    ROW("k3", R(), RR({ intent: "chat" }), { err: "答えが空" }), ROW("k4", R(), null, { skip: "screening" }),
  ];
  const a = rereadAgreeOf(rows);
  assert.deepEqual([a.intent.n, a.intent.same, a.intent.pct], [2, 1, 50]);
  assert.deepEqual(a.intent.pairs, { "question→chat": 1 });
  assert.deepEqual([a.emo.n, a.emo.same, a.emo12.n, a.emo12.same], [2, 1, 1, 1]);
  const s = rereadScoreOf({ picks: [], train: [] }, rows);
  assert.deepEqual([s.rows, s.reread, s.skipped, s.errs, s.usd], [5, 2, 1, 1, 0.005]);
  const lines = rereadScoreLines(s);
  assert.ok(lines.some((l) => l.includes("気持ち（本物が今の12種の番だけ）: 1/1")), lines.join("\n"));
  assert.ok(lines.some((l) => l.includes("30番未満")));
  assert.ok(lines[0].includes(GRASP_REREAD_SRC));
});

// 2026-12-30（統括役 01時台 OK「地図の案（欄ごとの合う割合を駅ごとにも分ける）も、結果の出力に入れてください（追加の費用が無い範囲で）」）
t("駅ごと: 番の表の駅で分ける・駅の無い番と表に無い番は（駅なし）・誤りと送らないは n に入れない・n 0 の駅は出さない・番の多い順（同じ数は名前順）", () => {
  const pk = (key: string, node: string | null | undefined): RereadPick => ({ key, conv8: key, at: iso(1), gid8: "g", cut: iso(1), real: R(), period: "claude", a30: null, v14: null, chars: 10, ...(node === undefined ? {} : { node }) });
  const picks = [pk("k1", "hearing"), pk("k2", "hearing"), pk("k3", "proposing"), pk("k4", null), pk("k5", "viewing"), pk("k6", undefined), pk("k7", "applying_x")];
  const rows = [
    ROW("k1", R(), RR()), ROW("k2", R(), RR({ intent: "chat" })), ROW("k2", R(), RR({ intent: "chat" })), ROW("k3", R(), RR()),
    ROW("k4", R(), RR()), ROW("k5", R(), RR(), { err: "答えが空" }), ROW("k6", R(), RR({ sig: "peak" })), ROW("k9", R(), RR()), ROW("k7", R(), null, { skip: "screening" }),
  ];
  const b = rereadByNodeOf({ picks }, rows);
  assert.deepEqual(b.map((x) => [x.node, x.n]), [[REREAD_NO_NODE, 3], ["hearing", 2], ["proposing", 1]]);
  const h = b.find((x) => x.node === "hearing")!;
  assert.deepEqual([h.agree.intent.n, h.agree.intent.same, h.agree.intent.pct], [2, 1, 50], "同じ鍵は後ろの行（k2 は1番）");
  assert.deepEqual(h.agree.intent.pairs, { "question→chat": 1 });
  const none = b.find((x) => x.node === REREAD_NO_NODE)!;
  assert.deepEqual([none.agree.sig.n, none.agree.sig.same], [3, 2], "（駅なし）は駅の空・前の版の表・表に無い番の3つ");
  assert.deepEqual(rereadByNodeOf({ picks: [] }, []), []);
  // 数えの行: 駅ごとの行は MIN 未満の駅で割合を出さない・以上で出す
  const s = rereadScoreOf({ picks, train: [] }, rows);
  assert.deepEqual(s.byNode, b);
  const lines = rereadScoreLines(s);
  const head = lines.findIndex((l) => l.includes("駅ごと（地図の案"));
  assert.ok(head > 0, lines.join("\n"));
  assert.ok(lines.some((l) => l === "    hearing（2番）: 意図 1/2・気持ち 2/2・迷い 2/2・買う合図 2/2・段 2/2"), lines.join("\n"));
  const many = Array.from({ length: REREAD_NODE_MIN_N }, (_, i) => pk(`m${i}`, "viewing"));
  const mrows = many.map((p, i) => ROW(p.key, R(), RR(i < 7 ? {} : { intent: "chat" })));
  const ml = rereadScoreLines(rereadScoreOf({ picks: many, train: [] }, mrows));
  assert.ok(ml.some((l) => l === `    viewing（${REREAD_NODE_MIN_N}番）: 意図 7/10（70%）・気持ち 10/10（100%）・迷い 10/10（100%）・買う合図 10/10（100%）・段 10/10（100%）`), ml.join("\n"));
  const old = rereadScoreLines({ ...s, byNode: undefined });
  assert.ok(!old.some((l) => l.includes("駅ごと")), "前の版の数え（byNode 無し）は駅の行を出さない");
});

// ─── ⑦ 効き ───────────────────────────────────────────────────────────
t("Brier（手計算）: 札ごとの割合（学ぶ側で 5件以上）・少ない札は全体の割合・窓の閉じていない番は数えない", () => {
  const tr = [...Array.from({ length: 5 }, (_, k) => ({ conv8: "t", label: "A", y: k < 4 })), ...Array.from({ length: 5 }, (_, k) => ({ conv8: "t", label: "B", y: k < 1 })), { conv8: "t", label: "C", y: true }, { conv8: "t", label: "A", y: null }];
  const r = labelBrierOf(tr, [{ conv8: "x", label: "A", y: true }, { conv8: "x", label: "B", y: false }, { conv8: "x", label: "A", y: null }]);
  assert.deepEqual(r, { n: 2, base: Math.round((((6 / 11 - 1) ** 2 + (6 / 11) ** 2) / 2) * 1e4) / 1e4, label: 0.04 });
  const c = labelBrierOf(tr, [{ conv8: "x", label: "C", y: true }]);
  assert.equal(c.label, c.base, "1件の札 C は全体の割合");
  assert.deepEqual(labelBrierOf([], [{ conv8: "x", label: "A", y: true }]), { n: 1, base: null, label: null });
});
t("札の効き: 学ぶ側から確かめの会話を除く・買う合図の無い行は買う合図の学びから除く（迷いの学びには入る）・本物の札と読み直しの札を並べる", () => {
  const train: RereadTrain[] = [
    ...Array.from({ length: 5 }, (_, k) => ({ conv8: `s${k}`, sig: "soft", hes: "迷いなし", a30: k < 4, v14: null })),
    ...Array.from({ length: 5 }, (_, k) => ({ conv8: `n${k}`, sig: "none", hes: "迷いなし", a30: k < 1, v14: null })),
    { conv8: "z1", sig: null, hes: "迷いなし", a30: true, v14: null }, { conv8: "z2", sig: null, hes: "迷いなし", a30: true, v14: null },
    { conv8: "c0000001", sig: "soft", hes: "迷いなし", a30: false, v14: null },
  ];
  const pick = (key: string, conv8: string, a30: boolean): RereadPick => ({ key, conv8, at: iso(1), gid8: "g", cut: iso(1), real: R(), period: "claude", a30, v14: null, chars: 10 });
  const picks = [pick("k1", "c0000001", true), pick("k2", "c0000002", false)];
  const rows = [ROW("k1", R({ sig: "soft" }), RR({ sig: "soft" })), ROW("k2", R({ sig: "none" }), RR({ sig: "soft" }))];
  const e = rereadEffectOf({ picks, train }, rows);
  assert.deepEqual(e.find((x) => x.label === "sig" && x.outcome === "a30"), { label: "sig", outcome: "a30", n: 2, base: 0.25, real: 0.04, reread: 0.34 });
  const hes = e.find((x) => x.label === "hes" && x.outcome === "a30")!;
  const p = 7 / 12, want = Math.round((((p - 1) ** 2 + p ** 2) / 2) * 1e4) / 1e4;
  assert.deepEqual([hes.n, hes.base, hes.real, hes.reread], [2, want, want, want], "迷いの学びは買う合図の無い2行を含み、確かめの会話の1行を含まない");
  assert.deepEqual(e.find((x) => x.label === "sig" && x.outcome === "v14"), { label: "sig", outcome: "v14", n: 0, base: null, real: null, reread: null });
});

// ─── ⑧ 結末の印 ─────────────────────────────────────────────────────────
t("結末の印: 送った時刻（outcome.at・無ければ turn_at）から数える・窓は表を埋めた時刻で閉じる・閉じていなければ null", () => {
  const base = { conv: "abcdefgh-1", turn_at: "2026-11-01T00:00:00.000Z", next_at: "2026-11-02T06:00:00.000Z", backdata_at: "2026-12-20T00:00:00.000Z" };
  const a = tableRowOutcomeOf({ ...base, outcome: { at: "2026-11-01T10:00:00.000Z", applied: "2026-11-10", days: { applied: 9 } } }, 0);
  assert.deepEqual([a.reply24, a.apply30, a.viewing14], [true, true, false]);
  const b = tableRowOutcomeOf({ ...base, outcome: null }, 0);
  assert.deepEqual([b.reply24, b.apply30, b.viewing14], [false, false, false], "送った時刻が無ければ turn_at から 30時間");
  const c = tableRowOutcomeOf({ ...base, next_at: null, backdata_at: null, outcome: null }, Date.parse("2026-11-02T00:00:00.000Z"));
  assert.deepEqual([c.apply30, c.viewing14], [null, null]);
  assert.equal(periodOf("2026-12-27T01:14:59.000Z"), "claude");
  assert.equal(periodOf("2026-12-27T01:15:00.000Z"), "openai");
});

// ─── ⑨ 費用と上限 ───────────────────────────────────────────────────────
t("上限: 既定 $1・下げるだけ（上げない）・読めない値は見ない", () => {
  assert.equal(rereadCapOf(), 1);
  assert.equal(rereadCapOf("0.5"), 0.5);
  assert.equal(rereadCapOf("5"), 1);
  assert.equal(rereadCapOf("", "x", "-1", "0", null, undefined), 1);
  assert.equal(rereadCapOf("0.8", "0.3"), 0.3);
});
t("1回の高め: 字数が増えれば高い・字数 0 でも出力の上限ぶん・負の字数は 0 と同じ", () => {
  const m = OPENAI_DEFAULT_MODEL;
  assert.ok(rereadReserveUsd(m, 0) > 0);
  assert.ok(rereadReserveUsd(m, 2000) > rereadReserveUsd(m, 1000));
  assert.equal(rereadReserveUsd(m, -5), rereadReserveUsd(m, 0));
});
t("送らない番の1行: 数と種類だけ", () => {
  assert.equal(rereadSkipLine({}), "送らない番 0");
  const l = rereadSkipLine({ application: 2, test_conv: 1, screening: 0 }, { "application:携帯電話の番号": 2 });
  assert.ok(l.startsWith("送らない番 3: "), l);
  assert.ok(l.includes("申込の書類・個人の値の名残 2（種類 携帯電話の番号 2）") && l.includes("テストの会話 1") && !l.includes("審査の事情"), l);
});

// ─── ⑩ 送り先の守り（名札） ─────────────────────────────────────────────────
const ENV = { LLM_TEST_MODE: "deepseek-all", DEEPSEEK_API_KEY: "ds-test", OPENAI_API_KEY: "oa-test" } as Record<string, string | undefined>;
t("送り先の守り: 読み直しの名札を OpenAI に振り分けた時だけ通す（当たり前の返信の名札の振り分けでは通さない・既定の名札は今まで通り）", () => {
  const rr = { ...ENV, LLM_ALT_ROUTES: `${GRASP_REREAD_ACTION}=openai` };
  const c = plainRouteCheck(rr, GRASP_REREAD_ACTION);
  assert.deepEqual(c, { ok: true, why: [], model: frsWriterModelOf(rr) });
  const other = plainRouteCheck({ ...ENV, LLM_ALT_ROUTES: `${PLAIN_REPLY_ACTION}=openai` }, GRASP_REREAD_ACTION);
  assert.equal(other.ok, false);
  assert.ok(other.why.some((w) => w.includes(`${GRASP_REREAD_ACTION}=openai`)), other.why.join("／"));
  assert.equal(plainRouteCheck(rr).ok, false, "既定の名札（当たり前の返信）は読み直しの振り分けでは通らない");
  assert.equal(plainRouteCheck({ ...rr, LLM_ALT_ROUTES: `${GRASP_REREAD_ACTION}=deepseek` }, GRASP_REREAD_ACTION).ok, false);
});

// ─── ⑪ 台本の形と変異 ───────────────────────────────────────────────────
function fnBody(src: string, head: string, next: RegExp): string {
  const i = src.indexOf(head);
  if (i < 0) return "";
  const rest = src.slice(i + head.length);
  const m = rest.match(next);
  return head + (m && m.index !== undefined ? rest.slice(0, m.index) : rest);
}
type Contract = { ok: boolean; why: string[] };
function orderOf(body: string, marks: Array<[string, string]>, why: string[]): void {
  let last = -1;
  for (const [name, m] of marks) {
    const i = body.indexOf(m);
    if (i < 0) { why.push(`${name} が無い`); continue; }
    if (i < last) why.push(`${name} の順が違う`);
    last = Math.max(last, i);
  }
}
/** 台本の守り: --plan は夜だけ（DB より前）／--run は 入口 → YUMA → 送り先の守り（断れば戻る）→ 番の表 → モデル → 指紋 → 上限 → 番ごとに 門 → 上限の前で止める → fetch → 答えのモデル → 札だけ残す → finally ／ fetch は1か所 ／ DB に書かない ／ 答えの文を残さない */
function cliContract(src0: string): Contract {
  const src = norm(src0);
  const why: string[] = [];
  const planBody = fnBody(src, "async function plan(", /\nfunction readJsonl/);
  if (!planBody) return { ok: false, why: ["plan が無い"] };
  orderOf(planBody, [["夜だけ", "if (h >= 9 && h < 22) throw new Error("], ["DB の口", "const sb = client();"]], why);
  for (const want of ["--day-ok", "--cap-usd=1", "--notify=main", "LLM_TEST_MODE=deepseek-all", "LLM_ALT_ROUTES=${GRASP_REREAD_ACTION}=openai", "--run --set=${set} --max-usd=1", "sys: rereadSysFingerprint()"]) {
    if (!planBody.includes(want)) why.push(`--plan に ${want} が無い`);
  }
  const body = fnBody(src, "async function run(", /\nfunction score\(/);
  if (!body) return { ok: false, why: [...why, "run が無い"] };
  orderOf(body, [
    ["入口（setupLlmTest）", "const h = await setupLlmTest(\"grasp-reread\");"],
    ["YUMA の確かめ", "h.assertYuma(YUMA_CONVERSATION_ID,"],
    ["送り先の守り", "const route = plainRouteCheck(process.env, GRASP_REREAD_ACTION);"],
    ["守りが断れば1回も呼ばない", "if (!route.ok || !route.model) { console.log(`⛔ 送り先の守り: 1回も呼ばない（${route.why.join(\"／\")}）`); process.exitCode = 3; return; }"],
    ["番の表", "const pl = readPlan(root, set);"],
    ["番の表のモデル", "if (pl.model !== model) {"],
    ["指示の指紋", "if (pl.sys !== rereadSysFingerprint()) {"],
    ["上限の読み", "const cap = rereadCapOf(arg(\"max-usd\"), process.env.EXAM_MAX_USD);"],
    ["番ごとの門", "const g = await gateOne(sb, row.conversation_id, p.cut);"],
    ["門が断れば送らない", "if (!g.ok) {"],
    ["上限の前で止める", "if (plainBudgetStop(spent, reserve, cap)) {"],
    ["呼ぶ", "const res = await fetch(\"https://api.anthropic.com/v1/messages\", {"],
    ["YUMA の印と名札", "...sumoraLlmMarks(GRASP_REREAD_ACTION, YUMA_CONVERSATION_ID) },"],
    ["伏せた文だけ送る", "system: g.pr.system, messages: [{ role: \"user\", content: g.pr.user }] }),"],
    ["答えのモデルの確かめ", "else if (!plainModelOk(gotModel, model)) err ="],
    ["札だけ残す", "put(p, { model: gotModel, reread: parsed && parsed.ok ? parsed.f : null, err,"],
    ["違うモデルなら回を止める", "if (gotModel && !plainModelOk(gotModel, model)) { stopped ="],
    ["終わり（finally）", "} finally {\n    await h.finish();\n  }"],
  ], why);
  const all = (src.match(/\bfetch\(/g) ?? []).length, inBody = (body.match(/\bfetch\(/g) ?? []).length;
  if (all !== 1 || inBody !== 1) why.push(`fetch が run の中の1か所でない（台本 ${all}・run ${inBody}）`);
  if (/api\.deepseek\.com|DEEPSEEK_API_KEY/.test(src)) why.push("DeepSeek を名指ししている");
  if (/\.(?:insert|update|upsert|delete|rpc)\(/.test(src)) why.push("DB に書く口がある");
  const puts = src.match(/\bput\(p, \{[^}]*\}/g) ?? [];
  if (!puts.length) why.push("結果の行を書く所が無い");
  if (puts.some((x) => /\btext\b/.test(x))) why.push("結果の行に答えの文を入れている");
  const mainBody = fnBody(src, "async function main(", /\nmain\(\)/);
  orderOf(mainBody, [["埋めるは断る", "if (flag(\"fill\"))"], ["組の確かめ", "if (!isRereadSet(set))"], ["選ぶ", "if (flag(\"plan\"))"]], why);
  if (!/typeof p\.sys === "string"/.test(src)) why.push("番の表の読みで指紋を確かめていない");
  if (!planBody.includes("chars: g.pr.chars, node: c.node ?? null });")) why.push("番の表に駅（route_node）を残していない（駅ごとの合う割合が出ない）");
  return { ok: why.length === 0, why };
}
t("元を読む: 台本の守りの順・fetch は1か所・DB に書かない・答えの文を残さない・埋めるは断る", () => { const c = cliContract(CLI); assert.ok(c.ok, c.why.join("／")); });
t("変異: 守りを1つ外す・順を変える・fetch を足す・答えの文を残す・DB に書く・夜の確かめを外す と点検が落ちる", () => {
  const src = CLI;
  const REFUSE = "    if (!route.ok || !route.model) { console.log(`⛔ 送り先の守り: 1回も呼ばない（${route.why.join(\"／\")}）`); process.exitCode = 3; return; }\n";
  assert.ok(src.includes(REFUSE));
  const mutants: Array<[string, string]> = [
    ["送り先の守りを消す", rep1(src, "    const route = plainRouteCheck(process.env, GRASP_REREAD_ACTION);\n", "    const route = { ok: true, why: [] as string[], model: \"gpt-x\" as string | null };\n")],
    ["既定の名札で守る", rep1(src, "plainRouteCheck(process.env, GRASP_REREAD_ACTION)", "plainRouteCheck(process.env)")],
    ["断っても進む", rep1(src, REFUSE, "    if (!route.ok || !route.model) console.log(\"⚠\");\n")],
    ["指紋を見ない", rep1(src, "    if (pl.sys !== rereadSysFingerprint()) {", "    if (false) {")],
    ["上限を外す", rep1(src, "      if (plainBudgetStop(spent, reserve, cap)) {", "      if (false && plainBudgetStop(spent, reserve, cap)) {")],
    ["答えのモデルを見ない", rep1(src, "        else if (!plainModelOk(gotModel, model)) err = `答えのモデルが守りと違う（${gotModel ?? \"不明\"}）`;\n", "")],
    ["門を外す", rep1(src, "      const g = await gateOne(sb, row.conversation_id, p.cut);\n", "      const g = { ok: true as const, pr: { ok: true as const, system: \"\", user: \"\", chars: 0 } };\n")],
    ["答えの文を残す", rep1(src, "put(p, { model: gotModel, reread:", "put(p, { text, model: gotModel, reread:")],
    ["fetch を足す", rep1(src, "function score(root: string, set: RereadSet): void {", "async function other() { return fetch(\"https://api.openai.com/x\"); }\nfunction score(root: string, set: RereadSet): void {")],
    ["DB に書く", rep1(src, "function score(root: string, set: RereadSet): void {", "async function w(sb: SupabaseClient) { await sb.from(\"x\").insert({}); }\nfunction score(root: string, set: RereadSet): void {")],
    ["YUMA の印を外す", rep1(src, "...sumoraLlmMarks(GRASP_REREAD_ACTION, YUMA_CONVERSATION_ID) },", "...sumoraLlmMarks(GRASP_REREAD_ACTION) },")],
    ["finally を外す", rep1(src, "  } finally {\n    await h.finish();\n  }", "  } catch { /* */ }\n  await h.finish();")],
    ["入口より前に呼ぶ", rep1(src, "  const h = await setupLlmTest(\"grasp-reread\");\n", "  await fetch(\"https://api.anthropic.com/v1/messages\");\n  const h = await setupLlmTest(\"grasp-reread\");\n")],
    ["夜の確かめを外す", rep1(src, "  if (h >= 9 && h < 22) throw new Error(", "  if (false) throw new Error(")],
    ["DB の口を夜の確かめより前に", rep1(rep1(src, "  const sb = client();\n  const sel =", "  const sel ="), "  const h = jstHour(Date.now());\n", "  const sb = client();\n  const h = jstHour(Date.now());\n")],
    ["埋めるを断らない", rep1(src, "  if (flag(\"fill\")) {", "  if (false) {")],
    ["上限を積む行から外す", rep1(src, " --cap-usd=1 --notify=main", " --notify=main")],
    ["番の表に指紋を書かない", rep1(src, "sys: rereadSysFingerprint(), n: picks.length", "sys: \"\", n: picks.length")],
    ["番の表に駅を残さない", rep1(src, "chars: g.pr.chars, node: c.node ?? null });", "chars: g.pr.chars });")],
  ];
  for (const [name, m] of mutants) {
    assert.notEqual(m, src, `${name}: 変異が当たっていない（元の形が変わった）`);
    assert.equal(cliContract(m).ok, false, `${name}: 点検が落ちない`);
  }
});

console.log(`grasp-reread ok ${n}`);
