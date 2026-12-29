// 2026-12-29 作業員W2（台帳 #2008・竹内さんの決め 12/28 13時台「必ずにはしない」・KB 0a30aab7）: 物件を送った後の前向きな返事の内覧の1文を必須から外す
//   （APPEAL_POSITIVE_VIEWING_OPTIONAL・段で読む・既定 off）
// 実行: npx tsx app/lib/__tests__/appeal-viewing-optional.test.ts
// 見る物: ① off（既定）は判定・入力・材料の印が今と1字も同じ ② on で変わるのは「物件オススメ・ピックアップの後×前向き×今ご案内できる部屋」の must だけ
//   （判定の全部の組み合わせで on と off を並べる）③ 見積書の後・物件確認の後・退去予定・検討・了承は on でも同じ ④ level を読む所（2段の方向・強さ・統括の疑い・
//   説明・返信の材料）が材料の側に動く ⑤ 印 appeal_viewing_optional は変わった番だけ・brain-core は1字も変えない ⑥ 名簿・試験の目当ての印の表に1行。
//   本文は作った文（名前・建物名は〇〇）。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  resolveAppealTiming, buildAppealInput, resolveAppealFromConversation, withAppealDirection, buildAppealReplyNote, buildAppealBrainText, describeAppeal,
  appealPositiveGuardMark, appealPositiveViewingOptionalOn, VIEWING_OPTIONAL_SCENES, APPEAL_LINES, APPEAL_OPTIONAL_CLOSING,
  APPEAL_OPTIONAL_KEEP_CLOSING, APPEAL_OPTIONAL_KEEP_OTHERS, appealOptionalViewingForm,
  type AppealTimingInput, type AppealScene, type AppealCustomer, type AppealRoom, type AppealMsg, type AppealAixLog,
} from "../appeal-timing";
import { timingToStrengthAim } from "../appeal-plan";
import { STAGED_SWITCHES } from "../switch-stage";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";

let passed = 0, failed = 0; const failures: string[] = [];
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function eq<T>(a: T, b: T, label = "") { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${label} expected ${JSON.stringify(b)} but got ${JSON.stringify(a)}`); }
function ok(c: unknown, label: string) { if (!c) throw new Error(label); }
function has(s: string, sub: string) { if (!s.includes(sub)) throw new Error(`expected ${JSON.stringify(s.slice(0, 160))} to contain ${JSON.stringify(sub)}`); }
function hasNot(s: string, sub: string) { if (s.includes(sub)) throw new Error(`expected ${JSON.stringify(s.slice(0, 160))} not to contain ${JSON.stringify(sub)}`); }

const SW = "APPEAL_POSITIVE_VIEWING_OPTIONAL";
function withSwitch<T>(v: string | null, fn: () => T): T {
  const prev = process.env[SW];
  if (v === null) delete process.env[SW]; else process.env[SW] = v;
  try { return fn(); } finally { if (prev === undefined) delete process.env[SW]; else process.env[SW] = prev; }
}
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const base = (o: Partial<AppealTimingInput>): AppealTimingInput => ({ scene: "after_recommend", customer: "positive", room: "vacant", ...o });

// ───── 判定（resolveAppealTiming） ─────
console.log("判定: 物件を送った後の前向き×今ご案内できる部屋");
for (const scene of ["after_recommend", "after_pickup"] as const) {
  it(`${scene}: 印なし（off）は今のまま必須・必ずの1文と御見積書の1文`, () => {
    const v = resolveAppealTiming(base({ scene }));
    eq(v.kind, "viewing"); eq(v.level, "must"); has(v.note, "（必ず）"); has(v.note, "御見積書の約束・送付を書く時も"); ok(!("optionalViewing" in v), "off なのに印");
    has(v.note, "申込の一文は書かない。"); hasNot(v.note, APPEAL_OPTIONAL_CLOSING);
  });
  it(`${scene}: 印 false も off と1字も同じ`, () => {
    eq(resolveAppealTiming(base({ scene, viewingOptional: false })), resolveAppealTiming(base({ scene })));
  });
  it(`${scene}: 印あり（on）は材料・内覧の形は同じ・必ずと御見積書の1文が無い・印 optionalViewing`, () => {
    const v = resolveAppealTiming(base({ scene, viewingOptional: true }));
    eq(v.kind, "viewing"); eq(v.level, "suggest"); eq(v.line, APPEAL_LINES.viewing); eq(v.optionalViewing, true);
    hasNot(v.note, "（必ず）"); hasNot(v.note, "必ず1文"); hasNot(v.note, "御見積書の約束・送付を書く時も");
    has(v.note, "【訴求のタイミング】"); has(v.note, "（内覧の1文は必須にしない）"); has(v.note, `内覧のご案内にするなら「${APPEAL_LINES.viewing}」の形`);
    hasNot(v.note, "締めに1文入れるなら"); // 2026-12-30（#2008・統括役 01:13）: 入れなくてよいと読める頭を on の番に書かない（q356 の締めの欠け）
    has(v.note, "煽り（埋まってしまう前に・残り1部屋・好条件）は会話・資料に書いてある時だけ。");
    has(v.reason, "前向きな反応（評価）・前向きな反応・今ご内覧頂ける部屋（内覧の1文は必須にしない）");
  });
  // 2026-12-29 統括役の決め（#2008）: on の番だけ「申込の一文は書かない。」を「締めは見積書・内覧の案内・申込のお誘いのどれでもよい（会話で選ぶ）。」に替える
  // 2026-12-30 統括役の決め（#2008・01:13）: on の時も締めの1文を残す（どれも合わない番はいつもの締め）・狙いの1文のほかは消さない
  it(`${scene}: 印あり（on）は 3つのどれでも → 内覧ならこの形 → 締めは無くさない → ほかの文は消さない → 煽りの禁止 の順に1回ずつ・「申込の一文は書かない。」が無い`, () => {
    const v = resolveAppealTiming(base({ scene, viewingOptional: true }));
    hasNot(v.note, "申込の一文は書かない");
    const parts = [APPEAL_OPTIONAL_CLOSING, `内覧のご案内にするなら「${APPEAL_LINES.viewing}」の形`, APPEAL_OPTIONAL_KEEP_CLOSING, APPEAL_OPTIONAL_KEEP_OTHERS, "煽り（埋まってしまう前に・残り1部屋・好条件）は会話・資料に書いてある時だけ。"];
    for (const p of parts) eq(v.note.split(p).length - 1, 1, `1回だけ: ${p.slice(0, 20)}`);
    const at = parts.map((p) => v.note.indexOf(p));
    ok(at.every((x, k) => k === 0 || at[k - 1] < x), `順 ${at.join(" → ")}`);
    ok(v.note.indexOf("（内覧の1文は必須にしない）") < at[0], "理由の後に締めの形");
    hasNot(v.note, "急かさない"); // 検討中の「急かさない」は前向きでない番だけ（optional に当たらない）
    hasNot(v.note, "必ず"); // 内覧の1文が必須に読めないように（締めを無くさない、は「必ず」の字を使わない）
  });
  it(`${scene}: 印あり（on）で人が入れた割合がある時は内覧の形の後ろに付く（off の材料の形と同じ付け方）`, () => {
    const v = resolveAppealTiming(base({ scene, viewingOptional: true }));
    const off = resolveAppealTiming(base({ scene }));
    const m = /（この場面で人が入れた割合 \d+%）/.exec(off.note);
    if (m) has(v.note, appealOptionalViewingForm(APPEAL_LINES.viewing, m[0])); else has(v.note, appealOptionalViewingForm(APPEAL_LINES.viewing, ""));
  });
}
it("締めの3つのどれでもよいの1文は統括役の案の字のまま（見積書・内覧の案内・申込のお誘い・会話で選ぶ）", () => {
  eq(APPEAL_OPTIONAL_CLOSING, "締めは見積書・内覧の案内・申込のお誘いのどれでもよい（会話で選ぶ）。");
});
it("12/30 の2文は統括役の決めの中身（締めは無くさない・どれも合わない番はいつもの締め／替えてよいのは締めの訴求の1文だけ・ほかの文は消さない）", () => {
  eq(APPEAL_OPTIONAL_KEEP_CLOSING, "締めの1文は無くさない（3つのどれも合わない番はいつもの締めの1文）。");
  eq(APPEAL_OPTIONAL_KEEP_OTHERS, "替えてよいのは締めの訴求の1文だけ。ほかの文（お送りしたお部屋に触れる1文・いつもの締めの言葉 等）はいつも通り書く（消さない）。");
  eq(appealOptionalViewingForm("X", "（R）"), "内覧のご案内にするなら「X」の形（R）。");
  for (const t of [APPEAL_OPTIONAL_KEEP_CLOSING, APPEAL_OPTIONAL_KEEP_OTHERS, appealOptionalViewingForm("X", "")]) { hasNot(t, "必ず"); hasNot(t, "入れるなら"); }
});

console.log("判定: 決めの言葉の外は on でも同じ（悪い入力も含む）");
for (const scene of ["after_estimate", "after_check"] as const) {
  it(`${scene}×前向き×空室: 印があっても必須のまま（場面の名簿の外）`, () => {
    const off = resolveAppealTiming(base({ scene }));
    eq(off.level, "must");
    eq(resolveAppealTiming(base({ scene, viewingOptional: true })), off);
  });
}
it("退去予定（まだ見られない）の前向き: 申込の材料のまま・印なし", () => {
  const off = resolveAppealTiming(base({ room: "move_out_not_viewable" }));
  eq(off.kind, "apply"); eq(off.level, "suggest");
  eq(resolveAppealTiming(base({ room: "move_out_not_viewable", viewingOptional: true })), off);
});
it("すぐ来られない前向き: 印があっても同じ", () => {
  eq(resolveAppealTiming(base({ viewingDelayed: true, viewingOptional: true })), resolveAppealTiming(base({ viewingDelayed: true })));
});
for (const customer of ["thinking", "ack"] as const) {
  it(`物件オススメの後×${customer}: 印があっても同じ（必須はもともと前向きだけ）`, () => {
    eq(resolveAppealTiming(base({ customer, viewingOptional: true })), resolveAppealTiming(base({ customer })));
  });
}

console.log("判定: 全部の組み合わせで on と off を並べる（変わるのは決めの番だけ）");
it("場面×お客様×部屋×すぐ来られない×他の申込×1部屋のみ: 変わる組は物件を送った後×前向き×今ご案内できる（off で must）だけ", () => {
  const scenes: AppealScene[] = ["after_recommend", "after_pickup", "after_estimate", "after_check", "viewing_adjusting", "viewing_confirmed", "post_viewing", "after_apply_push", "post_apply", "other"];
  const customers: AppealCustomer[] = ["apply_intent", "viewing_wish", "positive", "thinking", "ack", "question", "concern", "condition_change", "decline", "other"];
  const rooms: AppealRoom[] = ["vacant", "move_out_not_viewable", "move_out_viewable", "unknown"];
  let n = 0, changed = 0;
  const changedKeys: string[] = [];
  for (const scene of scenes) for (const customer of customers) for (const room of rooms) for (const viewingDelayed of [false, true]) for (const competing of [false, true]) for (const onlyOneRoom of [false, true]) {
    const i: AppealTimingInput = { scene, customer, room, viewingDelayed, competing, onlyOneRoom };
    const off = resolveAppealTiming(i);
    const on = resolveAppealTiming({ ...i, viewingOptional: true });
    n++;
    const target = VIEWING_OPTIONAL_SCENES.has(scene) && customer === "positive" && off.kind === "viewing" && off.level === "must";
    if (target) {
      changed++; changedKeys.push(`${scene}|${room}|${viewingDelayed}|${competing}|${onlyOneRoom}`);
      eq(on.level, "suggest", `${scene}/${room}`); eq(on.kind, off.kind); eq(on.line, off.line); eq(on.staffRate, off.staffRate); eq(on.optionalViewing, true);
      ok(on.note.includes(APPEAL_OPTIONAL_CLOSING) && !on.note.includes("申込の一文は書かない"), `on の決めの番に3つのどれでも（${scene}/${room}）`);
      ok(on.note.includes(APPEAL_OPTIONAL_KEEP_CLOSING) && on.note.includes(APPEAL_OPTIONAL_KEEP_OTHERS) && !on.note.includes("締めに1文入れるなら"), `on の決めの番に締めを無くさない・ほかの文は消さない（${scene}/${room}）`);
      ok(!off.note.includes(APPEAL_OPTIONAL_KEEP_CLOSING) && !off.note.includes(APPEAL_OPTIONAL_KEEP_OTHERS), `off の決めの番に 12/30 の2文（${scene}/${room}）`);
      ok(off.note.includes("申込の一文は書かない。") && !off.note.includes(APPEAL_OPTIONAL_CLOSING), `off の決めの番は今のまま（${scene}/${room}）`);
    } else {
      eq(on, off, `${scene}/${customer}/${room}/${viewingDelayed}/${competing}/${onlyOneRoom}`);
      ok(!("optionalViewing" in off) && !("optionalViewing" in on), "決めの外に印");
      ok(!off.note.includes(APPEAL_OPTIONAL_CLOSING) && !on.note.includes(APPEAL_OPTIONAL_CLOSING), `決めの外に3つのどれでもの1文（${scene}/${customer}/${room}）`);
      ok(![APPEAL_OPTIONAL_KEEP_CLOSING, APPEAL_OPTIONAL_KEEP_OTHERS].some((x) => off.note.includes(x) || on.note.includes(x)), `決めの外に 12/30 の2文（${scene}/${customer}/${room}）`);
    }
  }
  eq(n, 10 * 10 * 4 * 2 * 2 * 2);
  // 変わる組: 2場面 × 部屋（空室・退去予定で見られる・不明）× 他の申込（前向きは申込に替えない）× 1部屋のみ（同じ）＝ 2×3×2×2＝24（すぐ来られない・退去予定でまだ見られないは申込の側）
  eq(changed, 24, changedKeys.join(" "));
});

// ───── 入力（buildAppealInput・段で読む） ─────
console.log("入力: 段で読む・物件を送った後の場面だけ印");
const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 20, h, m)).toISOString();
const STAFF_RECOMMEND = "🌟〇〇 201号室\n家賃管理費込63,000円・敷金礼金なしで〇〇さんにかなりオススメ出来るお部屋となります！！\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！\nお手隙の際にご査収ください😊！！";
const STAFF_PICKUP = "〇〇さんにオススメ出来るお部屋ピックアップさせて頂きました！！\nお手隙の際にご査収ください😊！！";
const STAFF_ESTIMATE = "〇〇 201号室の初期費用の御見積書となります！！\nお手隙の際にご査収ください😊！！";
const conv = (staff: string, customer = "ここいいですね！"): AppealMsg[] => [
  { sender: "staff", text: staff, createdAt: at(1) },
  { sender: "customer", text: customer, createdAt: at(2) },
];
const read = (msgs: AppealMsg[], aixLogs: AppealAixLog[] = []) => resolveAppealFromConversation({ msgs, aixLogs });
it("off（名前が無い・空・off の字）: 入力に印の鍵が無い・必須のまま", () => {
  for (const v of [null, "", "off", "OFF", "1", "true"]) {
    const r = withSwitch(v, () => read(conv(STAFF_RECOMMEND)));
    ok(r, "読めない");
    eq(r!.input.scene, "after_recommend"); eq(r!.input.customer, "positive");
    ok(!("viewingOptional" in r!.input), `off(${v}) なのに入力に鍵`); eq(r!.verdict.level, "must", `off(${v})`);
  }
});
it("on: 物件オススメの後（文から）→ 印・材料", () => {
  const r = withSwitch("on", () => read(conv(STAFF_RECOMMEND)));
  eq(r!.input.viewingOptional, true); eq(r!.verdict.level, "suggest"); eq(r!.verdict.optionalViewing, true);
  has(r!.verdict.note, APPEAL_OPTIONAL_CLOSING); hasNot(r!.verdict.note, "申込の一文は書かない");
  const off = read(conv(STAFF_RECOMMEND))!.verdict;
  has(off.note, "申込の一文は書かない。"); hasNot(off.note, APPEAL_OPTIONAL_CLOSING);
});
it("on（大文字・前後の空白）: 段の口は env の =on を読む", () => {
  eq(withSwitch(" ON ", () => appealPositiveViewingOptionalOn()), true);
  eq(withSwitch("on", () => appealPositiveViewingOptionalOn({})), false);
  eq(appealPositiveViewingOptionalOn({ [SW]: "on" }), true);
  eq(appealPositiveViewingOptionalOn({ [SW]: "off" }), false);
});
it("on: ピックアップの後（文から）→ 印・材料", () => {
  const r = withSwitch("on", () => read(conv(STAFF_PICKUP)));
  eq(r!.input.scene, "after_pickup"); eq(r!.input.viewingOptional, true); eq(r!.verdict.level, "suggest");
});
it("on: AIX の記録（物件オススメ・物件の送付）からの場面でも印", () => {
  const msgs = conv("こちらのお部屋如何でしょうか！！");
  eq(withSwitch("on", () => read(msgs, [{ aixType: "property_recommendation", at: at(1) }]))!.input.viewingOptional, true);
  eq(withSwitch("on", () => read(msgs, [{ aixType: "property_send", at: at(1) }]))!.input.scene, "after_pickup");
  eq(withSwitch("on", () => read(msgs, [{ aixType: "property_send", at: at(1) }]))!.verdict.level, "suggest");
});
it("on: 見積書の後は入力に印の鍵が無い・必須のまま", () => {
  const r = withSwitch("on", () => read(conv(STAFF_ESTIMATE)));
  eq(r!.input.scene, "after_estimate"); ok(!("viewingOptional" in r!.input), "見積書の後に鍵"); eq(r!.verdict.level, "must");
});
it("on: 物件オススメの後の質問・懸念は印があっても今と同じ判定", () => {
  for (const t of ["こちら駐車場ありますか？", "とても広いお部屋ですが、駅から遠いのが気になります"]) {
    const off = read(conv(STAFF_RECOMMEND, t))!.verdict;
    const on = withSwitch("on", () => read(conv(STAFF_RECOMMEND, t)))!.verdict;
    eq(on, off, t);
  }
});
it("on と off で入力の違いは印の鍵1つだけ", () => {
  const off = read(conv(STAFF_RECOMMEND))!.input;
  const on = withSwitch("on", () => read(conv(STAFF_RECOMMEND)))!.input;
  const { viewingOptional, ...rest } = on;
  eq(viewingOptional, true); eq(rest, off);
});

// ───── level を読む所 ─────
console.log("level を読む所: 材料の側に動く");
const vOff = resolveAppealTiming(base({}));
const vOn = resolveAppealTiming(base({ viewingOptional: true }));
it("2段の方向（withAppealDirection）: off は内覧の訴求を1文足す・on は足さない（方向は1字も同じ）", () => {
  const d = "お客様の前向きな反応を受け止め、初期費用の御見積書を作成しお送りする約束";
  has(withAppealDirection(d, vOff)!, `締めに内覧の訴求「${APPEAL_LINES.viewing}」を1文入れる`);
  eq(withAppealDirection(d, vOn), d);
});
it("強さ（appeal-plan.timingToStrengthAim）: off は invite・on は door（狙いは内覧のまま）", () => {
  eq(timingToStrengthAim({ kind: vOff.kind, level: vOff.level }), { strength: "invite", aim: "viewing" });
  eq(timingToStrengthAim({ kind: vOn.kind, level: vOn.level }), { strength: "door", aim: "viewing" });
});
it("説明（describeAppeal）: 必須 → 材料", () => {
  has(describeAppeal(base({}), vOff), "内覧（必須）");
  has(describeAppeal(base({ viewingOptional: true }), vOn), "内覧（材料）");
});
it("返信の材料（buildAppealReplyNote）とブレインの材料（buildAppealBrainText）: on は必ずの1文が無い", () => {
  has(buildAppealReplyNote(vOff), "必ず1文入れる");
  hasNot(buildAppealReplyNote(vOn), "必ず"); has(buildAppealReplyNote(vOn), "- 【訴求のタイミング】");
  hasNot(buildAppealBrainText(base({ viewingOptional: true }), vOn), "必ず1文");
  // 統括役の決め（#2008）: on は返信とブレインの両方の材料に「3つのどれでも」・「申込の一文は書かない」が無い／off は今のまま
  has(buildAppealReplyNote(vOn), APPEAL_OPTIONAL_CLOSING); hasNot(buildAppealReplyNote(vOn), "申込の一文は書かない");
  has(buildAppealBrainText(base({ viewingOptional: true }), vOn), APPEAL_OPTIONAL_CLOSING); hasNot(buildAppealBrainText(base({ viewingOptional: true }), vOn), "申込の一文は書かない");
  has(buildAppealReplyNote(vOff), "申込の一文は書かない。"); hasNot(buildAppealReplyNote(vOff), APPEAL_OPTIONAL_CLOSING);
  has(buildAppealBrainText(base({}), vOff), "申込の一文は書かない。"); hasNot(buildAppealBrainText(base({}), vOff), APPEAL_OPTIONAL_CLOSING);
  // 2026-12-30（#2008・統括役 01:13）: on は返信とブレインの両方の材料に「締めは無くさない」「ほかの文は消さない」・off には無い
  for (const x of [APPEAL_OPTIONAL_KEEP_CLOSING, APPEAL_OPTIONAL_KEEP_OTHERS]) {
    has(buildAppealReplyNote(vOn), x); has(buildAppealBrainText(base({ viewingOptional: true }), vOn), x);
    hasNot(buildAppealReplyNote(vOff), x); hasNot(buildAppealBrainText(base({}), vOff), x);
  }
});
it("統括の疑い（conductor-doubt）の強さは level の must だけを strong に読む（読む所の形の確かめ）", () => {
  const cd = src("app/lib/conductor-doubt.ts");
  ok(/at\?\.level === "must" \? "strong" : at\?\.level === "suggest" \? "invite"/.test(cd), "conductor-doubt の読み方が変わった（must→strong・suggest→invite）");
});

// ───── 印（brain-core は1字も変えない） ─────
console.log("印 appeal_viewing_optional");
it("変わった番だけ印・ほかは今と同じ答え", () => {
  eq(appealPositiveGuardMark({ input: base({ viewingOptional: true }), verdict: vOn }), { appeal_viewing_optional: 1 });
  eq(appealPositiveGuardMark({ input: base({}), verdict: vOff }), {});
  eq(appealPositiveGuardMark({ input: { positiveGuard: "concern" }, verdict: vOn }), { appeal_positive_guard: 1, appeal_viewing_optional: 1 });
  eq(appealPositiveGuardMark({ input: { positiveGuard: "concern" } }), { appeal_positive_guard: 1 });
  eq(appealPositiveGuardMark({ input: {} }), {});
  eq(appealPositiveGuardMark({ input: {}, verdict: null }), {});
  eq(appealPositiveGuardMark(null), {});
  eq(appealPositiveGuardMark(undefined), {});
});
it("会話から読んだ判定でも印（on）・off は空", () => {
  eq(withSwitch("on", () => appealPositiveGuardMark(read(conv(STAFF_RECOMMEND)))), { appeal_viewing_optional: 1 });
  eq(appealPositiveGuardMark(read(conv(STAFF_RECOMMEND))), {});
});
it("brain-core は今の呼び方のまま（印の口に判定ごと渡す・新しい名前を読まない）", () => {
  const core = src("app/lib/brain-core.ts");
  ok(core.includes("...appealPositiveGuardMark(appealTiming) }"), "brain-core の入れ物の式が変わった");
  ok(!/viewingOptional|optionalViewing|APPEAL_POSITIVE_VIEWING_OPTIONAL|appeal_viewing_optional/.test(core), "brain-core に新しい名前が入った");
});

// ───── 名簿・試験の表・読む口 ─────
console.log("名簿と試験の表");
it("段の名簿に1行（既定 off）", () => {
  const rows = STAGED_SWITCHES.filter((s) => s.name === SW);
  eq(rows.length, 1); eq(rows[0].defaultStage, { kind: "off" });
});
it("試験の目当ての印の表に1行（appeal_viewing_optional）", () => { eq(SWITCH_TARGET_MARK[SW], "appeal_viewing_optional"); });
it("読む口はスイッチの名前を直書きで staged-global から読む（段の口が無い所は env の =on だけ）", () => {
  const at2 = src("app/lib/appeal-timing.ts");
  ok(at2.includes('stagedOnGlobal("APPEAL_POSITIVE_VIEWING_OPTIONAL", env)'), "名前の直書きの口が無い");
  eq((at2.match(/APPEAL_POSITIVE_VIEWING_OPTIONAL/g) ?? []).length >= 1, true);
  ok(!/process\.env\.APPEAL_POSITIVE_VIEWING_OPTIONAL/.test(at2), "env を直に読んでいる（段を通らない）");
});
it("場面の名簿は物件オススメ・ピックアップの2つだけ（決めの言葉「物件を送った後」）", () => {
  eq([...VIEWING_OPTIONAL_SCENES].sort(), ["after_pickup", "after_recommend"]);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { for (const f of failures) console.log(" - " + f); process.exit(1); }
