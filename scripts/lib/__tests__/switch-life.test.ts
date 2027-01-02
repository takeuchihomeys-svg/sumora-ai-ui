// npx tsx scripts/lib/__tests__/switch-life.test.ts
// 2026-11-27 作業員L（台帳 #816 スイッチの一生の台帳）
import assert from "node:assert/strict";
import { codeUnreadWhyOf, pickLifeLedger, lifeStateOf, lifeRowOf, lifeMorningLine, lifeLedgerTitle, ownerPurposeFromCode, lifeLine, STALE_DAYS, frozenWhereOf, type LifeIn } from "../switch-life";
import { nightZeroCostSteps } from "../exam-night-jobs";

const now = "2026-11-27T12:00:00.000Z";
const base: LifeIn = { sw: "X_LINE", code: "off", where: ["app/lib/x.ts"], prod: null, staged: null, revert: false, cron: false, notExam: null, ledger: null, codeOwner: "作業員L", codePurpose: "x", mark: "x_line", dictN: 0, effN: 0, ragN: 0, lastExam: null, reachedN: null, kbIds: [] };
const L = (o: Partial<NonNullable<LifeIn["ledger"]>>) => ({ id: 1, title: "t", stage: "built_off", owner: "作業員A", switch_default: "off", exam_result: null, exam_labels: null, kb_ids: null, ...o });

// 状態
assert.equal(lifeStateOf({ ...base, ledger: L({ stage: "dropped" }) }), "退役");
assert.equal(lifeStateOf({ ...base, ledger: L({ next_step: "凍結（悪化1）" }) }), "凍結");
assert.equal(lifeStateOf({ ...base, revert: true }), "戻し口");
assert.equal(lifeStateOf({ ...base, prod: "on" }), "on", "コードは off でも本番 env で on");
assert.equal(lifeStateOf({ ...base, staged: "all" }), "on");
assert.equal(lifeStateOf({ ...base, staged: "yuma" }), "段階");
assert.equal(lifeStateOf({ ...base, prod: "shadow" }), "記録だけ");
assert.equal(lifeStateOf(base), "off");

// 候補: 試験が 14日無い off だけ。戻し口・cron・凍結・測らない・新しい物は外す
assert.equal(lifeRowOf(base, now).candidate, "試す", "印がある＝届く組を積める");
assert.equal(lifeRowOf({ ...base, mark: null }, now).candidate, "印が先");
assert.equal(lifeRowOf({ ...base, lastExam: { label: "l-x-1120", at: "2026-11-20T00:00:00Z" } }, now).candidate, null, "7日前に試験");
assert.equal(lifeRowOf({ ...base, lastExam: { label: "l-x-1101", at: "2026-11-01T00:00:00Z" }, reachedN: 0 }, now).candidate, "退役", "on の回で一度も届かない");
assert.equal(lifeRowOf({ ...base, lastExam: { label: "l-x-1101", at: "2026-11-01T00:00:00Z" }, reachedN: 0, ragN: 2 }, now).candidate, "試す", "RAG の候補で届いた");
assert.equal(lifeRowOf({ ...base, cron: true }, now).candidate, null);
assert.equal(lifeRowOf({ ...base, revert: true }, now).candidate, null);
assert.equal(lifeRowOf({ ...base, notExam: "cron の物" }, now).candidate, null);
assert.equal(lifeRowOf({ ...base, ledger: L({ next_step: "凍結" }) }, now).candidate, null);
assert.equal(lifeRowOf({ ...base, madeAt: "2026-11-27T05:00:00Z" }, now).candidate, null, "作って 14日未満");
assert.equal(lifeRowOf({ ...base, madeAt: `2026-11-${String(27 - STALE_DAYS).padStart(2, "0")}T00:00:00Z` }, now).candidate, "試す");
assert.equal(lifeRowOf({ ...base, where: [], seen: "none" }, now).candidate, "退役", "どこにも無い");
assert.equal(lifeRowOf({ ...base, where: [], seen: "app" }, now).candidate, null, "読み方が分からない物は退役にしない");
assert.equal(lifeRowOf({ ...base, where: [], seen: "scripts" }, now).candidate, null);
// 持ち主: 台帳 → コードのコメント
assert.equal(lifeRowOf({ ...base, ledger: L({ owner: "作業員A" }) }, now).owner, "作業員A");
assert.equal(lifeRowOf({ ...base, codeOwner: null }, now).owner, null);

// 朝の1行・台帳の題
const rows = [lifeRowOf(base, now), lifeRowOf({ ...base, sw: "Y", mark: null, codeOwner: null }, now), lifeRowOf({ ...base, sw: "Z", where: [], seen: "none" }, now), lifeRowOf({ ...base, sw: "W", prod: "on" }, now)];
assert.equal(lifeMorningLine(rows), "スイッチの一生（#816）: 既定 off 3・試す候補 1・退役の候補 1・持ち主の無い物 1・印が先 1");
assert.equal(lifeLedgerTitle(rows[0]), "【スイッチの一生】X_LINE: 試験が一度も無い off → 試す（届く組を積む）");
assert.ok(lifeLine(rows[0]).includes("印 x_line") && lifeLine(rows[0]).includes("台帳なし"));

// コメントから持ち主と日
const src = ["// 2026-11-20 作業員A（台帳 #1）: 入居の時期の1行", "if (stagedOn(\"X_LINE\")) {}"].join("\n");
assert.deepEqual(ownerPurposeFromCode(src, "X_LINE"), { owner: "作業員A", purpose: "入居の時期の1行", madeAt: "2026-11-20T00:00:00.000Z" });
assert.deepEqual(ownerPurposeFromCode("if (x) {}", "X_LINE"), { owner: null, purpose: null });

assert.ok(nightZeroCostSteps("x.json").some((x) => x.args[0] === "scripts/switch-life.ts" && x.args.includes("--write")), "晩の費用0の仕事");
// 2027-01-02 作業員W1（#2265）: コードの既定を決まった形で読めない名前の訳（無理に読めると言わない）
assert.match(codeUnreadWhyOf({ seen: "none", envRead: false, stagedRead: false }), /コードに名前が無い/);
assert.match(codeUnreadWhyOf({ seen: "scripts", envRead: false, stagedRead: false }), /scripts だけ/);
assert.match(codeUnreadWhyOf({ seen: "app", envRead: true, stagedRead: false }), /多値の口/);
assert.match(codeUnreadWhyOf({ seen: "app", envRead: true, stagedRead: true }), /段階で読む口はあるが/, "段階の口があれば env の読みより先");
assert.match(codeUnreadWhyOf({ seen: "app", envRead: false, stagedRead: false }), /名前だけ出る/);
assert.equal(lifeRowOf({ ...base, code: null, codeWhy: "名前だけ出る" }, now).codeWhy, "名前だけ出る", "訳は行に残る（スイッチの一生の表→本物の外れの表の候補）");
// 2027-01-02 作業員W1（統括役の決め #2267）: 一生の台帳の行を選ぶ順（名前を持つ開いた行 → 開いた部品の行 → 名前を持つ閉じた行）
{
  const named = L({ id: 648, stage: "dropped" });
  assert.deepEqual(pickLifeLedger(L({ id: 10, stage: "built_off" }), [L({ id: 900, stage: "todo" })]), { ledger: L({ id: 10, stage: "built_off" }), from: "named" }, "名前を持つ行が開いていればその行");
  assert.equal(pickLifeLedger(named, [L({ id: 511, stage: "todo" }), L({ id: 786, stage: "testing" })]).ledger?.id, 786, "閉じていれば開いた部品の行の id の大きい方");
  assert.equal(pickLifeLedger(named, [L({ id: 511, stage: "todo" })]).from, "open_part");
  assert.deepEqual(pickLifeLedger(named, [L({ id: 900, stage: "dropped" })]), { ledger: named, from: "named" }, "開いた部品の行が無ければ閉じた行のまま（今と同じ）");
  assert.deepEqual(pickLifeLedger(null, []), { ledger: null, from: "none" });
  assert.equal(lifeStateOf({ ...base, ledger: pickLifeLedger(named, [L({ id: 511, stage: "todo" })]).ledger }), "off", "選び直すと退役でなく off（全部 on の組の候補になる）");
  assert.equal(lifeStateOf({ ...base, ledger: pickLifeLedger(named, []).ledger }), "退役", "選び直す行が無ければ退役のまま");
}
// 2027-01-02 作業員W2: 凍結は今の決め（題・止まり・次の一手の今の行）で言い切った時だけ。取り違えた3本の形（文は作り物）と、本当の凍結の形
{
  const N = Date.parse("2027-01-02T07:00:00Z");
  const S = (o: Partial<NonNullable<LifeIn["ledger"]>>) => lifeStateOf({ ...base, ledger: L(o) }, N);
  assert.equal(S({ next_step: "【線】X ≧ 1\nX（既定 off）。凍結の「効く番が絞れるまで off」は、毎晩の全部 on の組で効く番が出る形に替わった。作った・off のまま" }), "off", "頭の行が凍結を解いた文（#134 の形）");
  assert.equal(S({ next_step: "【線】X ≧ 1\n[01/01 09:00 統括役] 次は試験\n[12/27 10:00 作業員W2] 表の細かい状態は 11/12 の凍結で表の札だけ" }), "off", "古い行が別の部品の凍結に触れただけ（#1890 の形）");
  assert.equal(S({ next_step: "[12/30 09:00 作業員W2] 置き場は表の札だけ（11/12 の凍結）\n[01/02 08:00 作業員W2] 数え直し" }), "off", "古い行の（…の凍結）（#2175 の形）");
  assert.equal(S({ next_step: "[12/30 09:00 作業員W2] 試験\n[01/02 06:00 作業員W2] 置き場は表の札だけ（11/12 の凍結）" }), "off", "今の行でも別の物の凍結に触れただけは数えない");
  assert.equal(S({ title: "X（既定 off）: ⛔ 凍結（統括役の決め・既定 off のまま）" }), "凍結", "題の凍結は今まで通り");
  assert.equal(S({ blocker: "D の案: 凍結（統括役の決め）" }), "凍結", "止まりの欄の凍結は今まで通り");
  assert.equal(S({ next_step: "凍結（悪化1）" }), "凍結", "時刻の印の無い頭の行で言い切る");
  assert.equal(S({ next_step: "[12/30 09:00 作業員W2] 試験\n[01/02 09:00 統括役] 凍結（悪化2・戻した）" }), "凍結", "時刻の一番新しい行で言い切る");
  assert.equal(S({ next_step: "[12/30 09:00 作業員W2] 試験\n[01/02 09:00 統括役] 凍結: 悪化2" }), "凍結", "時刻の印の直後の「凍結:」");
  assert.equal(S({ next_step: "[01/02 09:00 統括役] 凍結を解いて全部 on の組へ\n[12/20 09:00 統括役] 凍結（悪化1）" }), "off", "新しい行で解いた（並びが新しい順でなくても時刻で選ぶ）");
  assert.equal(S({ next_step: "[01/02 09:00 統括役] 凍結（悪化1）の訳は直った・凍結を解く" }), "off", "言い切りと解くが同じ行＝解く");
  assert.equal(S({ stage: "done", blocker: "凍結（統括役の決め）" }), "off", "done は凍結にしない（今まで通り）");
  assert.equal(S({ stage: "dropped", title: "⛔ 凍結" }), "退役", "dropped は退役が先（今まで通り）");
  assert.equal(frozenWhereOf(L({ blocker: "凍結" }), N), "止まり");
  assert.equal(frozenWhereOf(L({ next_step: "[01/02 09:00 統括役] 凍結中" }), N), "次の一手の今の行");
  assert.equal(frozenWhereOf(null, N), null);
  // lifeRowOf は nowIso の時刻で今の行を選ぶ（一番新しい行が解いた文なら off・凍結の行だけなら凍結）
  const two = L({ next_step: "[12/30 09:00 統括役] 凍結（悪化1）\n[01/02 09:00 統括役] 凍結を解いて全部 on の組へ" });
  assert.equal(lifeRowOf({ ...base, ledger: two }, "2027-01-02T07:00:00.000Z").state, "off");
  assert.equal(lifeRowOf({ ...base, ledger: L({ next_step: "[12/30 09:00 統括役] 凍結（悪化1）" }) }, "2027-01-02T07:00:00.000Z").state, "凍結");
}
console.log("switch-life: ok");
