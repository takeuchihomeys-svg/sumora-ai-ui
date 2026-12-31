// npx tsx app/lib/__tests__/brain-shadow-flip.test.ts — 影の比べの揺れの守り（BRAIN_SHADOW_FLIP_GUARD・2026-12-16 作業員W1）
//   off の2回が割れた番は differs=null＋印 flip:off で効き・悪化の数から外れる。on の割れは印 flip:on だけ。集計に「揺れで外した数」
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shadowFlipOf, shadowDiffersOf, shadowRunsPerTurn, shadowVerdictOf, shadowMorningLine, shadowMarksHas, SHADOW_FLIP_OFF, SHADOW_FLIP_ON, SHADOW_FLIP_PER_TURN_MAX } from "../brain-shadow";
import { STAGED_SWITCHES } from "../switch-stage";
let n = 0; const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };

// 割れの読み
assert.deepEqual(shadowFlipOf(["返信", "AIX:property_send"], ["返信", "返信"]), { offSplit: true, onSplit: false, marks: [SHADOW_FLIP_OFF] }); n++;
assert.deepEqual(shadowFlipOf(["返信", "返信"], ["AIX:x", "返信"]), { offSplit: false, onSplit: true, marks: [SHADOW_FLIP_ON] }); n++;
assert.deepEqual(shadowFlipOf(["返信", null], ["AIX:x", null]), { offSplit: false, onSplit: false, marks: [] }, "2回目が無い＝今までと同じ"); n++;
// differs
ok(shadowDiffersOf("返信", "AIX:x", true) === null, "off が割れた番は比べない");
ok(shadowDiffersOf("返信", "AIX:x", false) === true && shadowDiffersOf("返信", "返信", false) === false, "割れない番は今と同じ");
// 費用の見積もり
ok(shadowRunsPerTurn(2, false) === 5 && shadowRunsPerTurn(1, true) === 7 && shadowRunsPerTurn(0, true) === 5, "下見の額の倍数");
ok(SHADOW_FLIP_PER_TURN_MAX === 2, "守りの時は1番の対象を2つまで");

// 集計: af78236a 型（off が1回揺れて全対象に farther）。揺れの守りで differs=null になった行は farther に入らず、揺れで外した数に出る
const now = Date.parse("2026-12-16T03:00:00Z"), at = "2026-12-15T03:00:00Z";
const rows = [
  { switch_name: "SW_A", provider: "deepseek", differs: null, outcome: "farther", created_at: at, on_marks: ["m", SHADOW_FLIP_OFF] },
  { switch_name: "SW_B", provider: "deepseek", differs: null, outcome: "farther", created_at: at, on_marks: ["m", SHADOW_FLIP_OFF, SHADOW_FLIP_ON] },
  { switch_name: "SW_A", provider: "deepseek", differs: true, outcome: "closer", created_at: at, on_marks: ["m"] },
];
const v = shadowVerdictOf(rows, now);
const a = v.find((x) => x.switch_name === "SW_A")!, b = v.find((x) => x.switch_name === "SW_B")!;
ok(a.farther === 0 && a.closer === 1 && a.flipOff === 1, "揺れた番は遠のいたに数えない・外した数を出す");
ok(b.farther === 0 && b.flipOff === 1 && b.flipOn === 1, "on の割れも数だけ出す");
ok(shadowMorningLine(a, null).includes("揺れで外した 1（off の2回が割れた番）"), shadowMorningLine(a, null));
// on_marks を読まない古い読み（関所・夜の鎖）は今までと同じ形（flipOff が付かない）
const old = shadowVerdictOf([{ switch_name: "SW_C", provider: "deepseek", differs: true, outcome: "closer", created_at: at }], now)[0];
ok(old.flipOff === undefined && !shadowMorningLine(old, null).includes("揺れ"), "印の無い行は今までと同じ文");
ok(shadowMarksHas(["a", SHADOW_FLIP_OFF], SHADOW_FLIP_OFF) && !shadowMarksHas(null, SHADOW_FLIP_OFF) && !shadowMarksHas("flip:off", SHADOW_FLIP_OFF), "印の読み");

// 配線（静的）: 段階で読む・既定 off・DeepSeek の影だけ・2回目は off の入れ物でも回す・differs は shadowDiffersOf だけ
const sv = readFileSync(new URL("../brain-shadow-server.ts", import.meta.url), "utf8");
ok(STAGED_SWITCHES.some((s) => s.name === "BRAIN_SHADOW_FLIP_GUARD" && s.defaultStage.kind === "off"), "名簿に既定 off");
ok(/stagedOn\("BRAIN_SHADOW_FLIP_GUARD"/.test(sv) && /const flipGuard = ds && /.test(sv), "DeepSeek の影の時だけ");
ok(/run\(offC2, "off"\)/.test(sv), "off の2回目は off の入れ物");
// 2027-01-01 作業員W1（#2185）: OpenAI の対の行（runOaPair）も shadowDiffersOf で付ける＝3か所
ok(!/\.differs = actionCodeOf/.test(sv) && (sv.match(/shadowDiffersOf\(/g) ?? []).length === 3, "differs は shadowDiffersOf で（本の行と足した対象の行と OpenAI の対の行）");
ok(/shadowRunsPerTurn\(extras\.length, flipGuard\)/.test(sv), "1日の上限の見積もりに2回ずつを入れる");
// 集計が on_marks を読む
const sc = readFileSync(new URL("../brain-shadow-score-server.ts", import.meta.url), "utf8");
ok(/provider, on_marks"\)/.test(sc), "朝の採点の数えが on_marks を読む");
console.log(`brain-shadow-flip: ${n} pass / 0 fail`);
