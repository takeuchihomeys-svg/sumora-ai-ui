// npx tsx scripts/lib/__tests__/retired-live.test.ts
// 2027-01-02 作業員W1（統括役の頼み・#2266 の続き）: 退役と読むのに生きているスイッチの数えと型（例は作った名前）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EFFECT_MISS_TITLE_HEAD } from "../switch-effect";
import { OWN_HEAD as LINK_MAP_OWN_HEAD } from "../link-map-ledger";
import { AUTO_ROW_TITLE_HEADS, classifyRetiredLive, groupDeadChildren, offInProd, openMentionsOf, retiredLiveFix, retiredLiveLine, retiredLiveOf, RETIRED_LIVE_KINDS, swNameRe, titleRowKind, type OpenRow, type RetiredLiveLife } from "../retired-live";
import { missingPrereqs, SWITCH_PREREQ } from "../exam-env-check";

const L = (sw: string, o: Partial<RetiredLiveLife> = {}): RetiredLiveLife => ({ sw, state: "退役", code: "off", prod: null, staged: null, ledger: { id: 10, stage: "dropped" }, ...o });
const W = (id: number, o: Partial<OpenRow> = {}): OpenRow => ({ id, stage: "todo", switch_name: null, title: "", next_step: "", ...o });

// 本番で off の見方（一生の prod・staged の列）
assert.equal(offInProd({ prod: null, staged: null }), true);
assert.equal(offInProd({ prod: "off", staged: "off" }), true);
assert.equal(offInProd({ prod: "on", staged: null }), false, "本番の env が on");
assert.equal(offInProd({ prod: null, staged: "all" }), false, "段が all");
assert.equal(offInProd({ prod: null, staged: "pct:10" }), false, "段が pct");

// 退役なのに生きている: 一生が退役・コードが読む・本番 off の3つが揃う物だけ
{
  const life = [L("A_LINE"), L("B_LINE", { state: "off" }), L("C_LINE"), L("D_LINE", { prod: "on" }), L("E_LINE", { staged: "all" }), L("F_LINE", { code: "on" }), L("G_LINE", { code: null })];
  const got = retiredLiveOf(life, new Set(["A_LINE", "B_LINE", "D_LINE", "E_LINE", "F_LINE", "G_LINE"])).map((r) => r.sw);
  assert.deepEqual(got, ["A_LINE", "G_LINE"], "B=退役でない・C=コードが読まない・D/E=本番で on・F=コードの既定 on（G=既定の形が読めない物は入れる）");
}

// 名前の境目: 長い名前の一部に当たらない
assert.equal(swNameRe("X_LINE").test("X_LINE_V2 を足す"), false);
assert.equal(swNameRe("X_LINE").test("（X_LINE・既定 off）"), true);
assert.equal(swNameRe("X_LINE").test("NEW_X_LINE"), false);

// 開いた行: 閉じた行と、その名前を switch_name に持つ行は数えない・題が先（題にあれば次の手には数えない）
{
  const open = [
    W(1, { title: "A_LINE を確かめる" }),
    W(2, { title: "別件", next_step: "A_LINE と同じ道" }),
    W(3, { stage: "dropped", title: "A_LINE" }),
    W(4, { switch_name: "A_LINE", title: "A_LINE の部品" }),
    W(5, { title: "A_LINE_V2 の部品", switch_name: "A_LINE_V2" }),
    W(6, { title: "A_LINE も", next_step: "A_LINE" }),
  ];
  const m = openMentionsOf(["A_LINE", "Z_LINE"], open);
  assert.deepEqual(m.get("A_LINE"), { title: [1, 6], next: [2], rename: [1, 6] });
  assert.equal(m.has("Z_LINE"), false, "どこにも無い名前は入れない");
}

// 題の行の種類: 他の switch_name を持つ行・3つ以上の名前を並べた行は付け替えの候補にしない
assert.equal(titleRowKind({ switch_name: "KID_LINE", title: "KID_LINE: PAR_LINE=on の時だけ" }), "別の部品の行");
assert.equal(titleRowKind({ switch_name: null, title: "off のスイッチを確かめる（A_LINE・B_LINE・C_LINE）" }), "表の行");
assert.equal(titleRowKind({ switch_name: "", title: "A_LINE を本番で記録だけ on（B_LINE と並べる）" }), "部品の行");
// 2027-01-02 W1（#2267 の3回目）: 見張り・点検の口が自動で作る行（効きの外れ・連携の地図の上位）は名前が1つでも部品の行にしない
assert.equal(titleRowKind({ switch_name: null, title: "効きの外れ: A_LINE（全部 on の組 悪 3・良 0）" }), "見張りの行");
assert.equal(titleRowKind({ switch_name: null, title: "連携の地図の上位: sw:A_LINE（off・A_LINE）A_LINE" }), "見張りの行");
assert.equal(titleRowKind({ switch_name: null, title: "A_LINE の効きの外れ: 直す" }), "部品の行", "頭でなければ今まで通り");
assert.deepEqual([...AUTO_ROW_TITLE_HEADS].sort(), [EFFECT_MISS_TITLE_HEAD, LINK_MAP_OWN_HEAD].sort(), "頭の字は作る口の定数と同じ");
assert.deepEqual(openMentionsOf(["A_LINE"], [W(1, { title: "効きの外れ: A_LINE（悪 3）" }), W(2, { title: "A_LINE を直す" })]).get("A_LINE"), { title: [1, 2], next: [], rename: [2] }, "見張りの行は題に数えるが付け替えの候補にしない");
{
  const m = openMentionsOf(["A_LINE"], [W(1, { title: "A_LINE・B_LINE・C_LINE を確かめる" }), W(2, { switch_name: "KID_LINE", title: "KID_LINE（A_LINE=on の時だけ）" }), W(3, { title: "A_LINE の外れ" })]);
  assert.deepEqual(m.get("A_LINE"), { title: [1, 2, 3], next: [], rename: [3] });
}

// 組の中で効かない子: 子が組にいて、親が組にも本番の on にも無い時だけ
{
  const prereq = { KID_A: { needs: { PAR_A: "on" } }, KID_B: { needs: { PAR_B: "on" } }, KID_C: { needs: { PAR_C: "on" } }, KID_D: { needs: { PAR_D: "on" } } };
  const group = new Set(["KID_A", "KID_B", "PAR_B", "KID_C"]);
  const dead = groupDeadChildren(group, (n) => n === "PAR_C", prereq);
  assert.deepEqual(dead, [{ child: "KID_A", parent: "PAR_A" }], "B=親も組に・C=親が本番で on・D=子が組に無い");
}

// 型（上から先）と並び
{
  const life = [L("P_LINE", { ledger: { id: 87, stage: "dropped" } }), L("T_LINE"), L("N_LINE"), L("C_LINE")];
  const mentions = new Map([["P_LINE", { title: [5], next: [], rename: [] }], ["T_LINE", { title: [7], next: [8], rename: [7] }], ["N_LINE", { title: [], next: [9], rename: [] }]]);
  const rows = classifyRetiredLive(life, mentions, [{ child: "KID_LINE", parent: "P_LINE" }], new Set(["T_LINE"]));
  assert.deepEqual(rows.map((r) => [r.sw, r.kind]), [["P_LINE", "組の子が効かない"], ["T_LINE", "開いた行の題に名前"], ["N_LINE", "次の手にだけ名前"], ["C_LINE", "閉じた行だけ"]]);
  assert.deepEqual(rows[0].children, ["KID_LINE"]);
  assert.equal(rows[0].ledgerId, 87);
  assert.equal(rows.find((r) => r.sw === "T_LINE")!.listed, true);
  const line = retiredLiveLine(rows, [{ child: "KID_LINE", parent: "P_LINE" }]);
  assert.ok(line.startsWith("退役と読むのに生きているスイッチ 4（組の子が効かない 1・開いた行の題に名前 1・次の手にだけ名前 1・閉じた行だけ 1・段の名簿にある 1・付け替えの候補 1）"), line);
  assert.ok(line.includes("組の中で効かない子 1（KID_LINE←P_LINE）"), line);
  assert.ok(retiredLiveLine([], []).endsWith("組の中で効かない子 0"));
}

// 直す道は型ごとに1つずつあり、既定を変える道（on にする）を書かない
for (const k of RETIRED_LIVE_KINDS) { const f = retiredLiveFix(k); assert.ok(f.length > 10, k); assert.ok(!/を on にする|既定を on/.test(f), `${k}: ${f}`); }

// 01/02 に前提の表へ足した2組（親が退役・子だけ組に入っていた）: 子だけ on は親が要る
assert.equal(SWITCH_PREREQ.TSUNAGI_VIEWING_LINE?.needs.TSUNAGI_ONE_PLACE, "on");
assert.equal(SWITCH_PREREQ.BRAIN_DEEP_RECHECK_MULTI_ASK?.needs.BRAIN_DEEP_RECHECK, "on");
assert.equal(missingPrereqs({ TSUNAGI_VIEWING_LINE: "on" })[0]?.need, "TSUNAGI_ONE_PLACE=on");
assert.equal(missingPrereqs({ BRAIN_DEEP_RECHECK_MULTI_ASK: "on", BRAIN_DEEP_RECHECK: "on" }).length, 0, "親も入れれば通る");
// 表の why が言うコードの線が今もある（消えたら表を見直す）
{
  const root = join(__dirname, "..", "..", "..");
  const src = (p: string) => readFileSync(join(root, p), "utf8");
  assert.ok(/if \(!tsunagiOnePlaceOn\(env\) \|\| !appeal\) return fallback;/.test(src("app/lib/tsunagi-one-place.ts")), "tsunagi-one-place の親の関所");
  assert.ok(src("app/lib/reply-direction-keep.ts").includes("if (!noViewingByDecision(true, o.appeal, env)) return withViewingInviteFact("), "内覧の1行は noViewingByDecision の後だけ");
  assert.ok(src("app/lib/brain-core.ts").includes("if (!deepRecheckOn()) return meta;"), "読み直しは親が on の時だけ");
  assert.ok(/deepRecheckMultiAskOn\(env\) \? MULTI_ASK_RECHECK_LINE/.test(src("app/lib/brain-depth.ts")), "子の1文は読み直しの材料の中");
}
console.log("retired-live: ok");
