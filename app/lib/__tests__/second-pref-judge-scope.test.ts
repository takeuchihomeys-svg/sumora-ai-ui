// 実行: npx tsx app/lib/__tests__/second-pref-judge-scope.test.ts
// 2026-12-28 統括役: 候補の判断（/api/property-brain/judge）が第二・第三希望の行でも同じお客さんの材料で判断する（SECOND_PREF_CHILD 既定 off）
//   竹内さん 12/28 15時台「AIXツールしたときもそのお客さんで分析されるようになっているのか」
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { judgeScopeOf, judgeScopeFor, selfJudgeScope, JUDGE_PERSON_CHILD_LABELS } from "../second-pref-judge-scope";
import { SECOND_PREF_LABEL } from "../second-pref-view";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note: unknown = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}`, note); } }
const J = (x: unknown) => JSON.stringify(x);

const P = "00000000-0000-4000-8000-00000000a001"; // 第一希望（作り物）
const C2 = "00000000-0000-4000-8000-00000000a002"; // 第二希望
const C3 = "00000000-0000-4000-8000-00000000a003"; // 第三希望
const ST = "00000000-0000-4000-8000-00000000a004"; // 物置
const kid2 = { id: C2, parent_customer_id: P, profile_label: SECOND_PREF_LABEL };
const kid3 = { id: C3, parent_customer_id: P, profile_label: "第三希望" };
const store = { id: ST, parent_customer_id: P, profile_label: "物置" };

console.log("純: どの行から引くか");
t("札は第二・第三希望の2つ（物置は入れない）", J(JUDGE_PERSON_CHILD_LABELS) === J(["第二希望", "第三希望"]));
t("子の無い人 → 今まで通り", J(judgeScopeOf(P, { id: P }, [])) === J(selfJudgeScope(P)));
t("第二希望の行 → 人は第一希望・送付と選び方は家族（自分・第一・第三）", (() => {
  const s = judgeScopeOf(C2, kid2, [kid2, kid3]);
  return s.condId === C2 && s.personId === P && J(s.sentIds) === J([C2, P, C3]) && J(s.patternIds) === J([C2, P, C3]) && s.family;
})(), judgeScopeOf(C2, kid2, [kid2, kid3]));
t("第三希望の行 → 人は第一希望・送付は家族（自分・第一・第二）", (() => {
  const s = judgeScopeOf(C3, kid3, [kid2, kid3]);
  return s.condId === C3 && s.personId === P && J(s.sentIds) === J([C3, P, C2]);
})());
t("第二・第三希望を持つ第一希望の行 → 人は自分・送付と選び方は家族", (() => {
  const s = judgeScopeOf(P, { id: P }, [kid2, kid3]);
  return s.condId === P && s.personId === P && J(s.sentIds) === J([P, C2, C3]) && s.family;
})());
t("物置の行 → 今まで通り（自分だけ）", J(judgeScopeOf(ST, store, [kid2])) === J(selfJudgeScope(ST)));
t("物置しか子の無い第一希望 → 今まで通り", J(judgeScopeOf(P, { id: P }, [store])) === J(selfJudgeScope(P)));
t("別の人の子が混ざっても入れない", J(judgeScopeOf(P, { id: P }, [{ id: "x", parent_customer_id: "other", profile_label: SECOND_PREF_LABEL }])) === J(selfJudgeScope(P)));
t("読んだ行の id が違う・行が無い → 今まで通り", J(judgeScopeOf(C2, { id: "zzz", parent_customer_id: P, profile_label: SECOND_PREF_LABEL }, [])) === J(selfJudgeScope(C2)) && J(judgeScopeOf(C2, null, [])) === J(selfJudgeScope(C2)));
t("自分が親の札の壊れた行 → 今まで通り", J(judgeScopeOf(C2, { id: C2, parent_customer_id: C2, profile_label: SECOND_PREF_LABEL }, [])) === J(selfJudgeScope(C2)));

// 偽の DB（読みだけ）
type Row = { id: string; parent_customer_id?: string | null; profile_label?: string | null };
function fakeDb(rows: Row[], o: { failFirst?: boolean; failKids?: boolean; throwAll?: boolean } = {}) {
  const calls: string[] = [];
  const db = {
    from(tb: string) {
      if (o.throwAll) throw new Error("落ちた");
      const f: { eq: Array<[string, unknown]>; inn: Array<[string, unknown[]]> } = { eq: [], inn: [] };
      const pick = () => rows.filter((r) => f.eq.every(([k, v]) => (r as Record<string, unknown>)[k] === v) && f.inn.every(([k, vs]) => vs.includes((r as Record<string, unknown>)[k])));
      const q = {
        select(cols: string) { calls.push(`${tb}:select:${cols}`); return q; },
        eq(k: string, v: unknown) { f.eq.push([k, v]); calls.push(`eq:${k}`); return q; },
        in(k: string, vs: unknown[]) { f.inn.push([k, vs]); calls.push(`in:${k}:${vs.join(",")}`); return q; },
        async maybeSingle() { return o.failFirst ? { data: null, error: { message: "x" } } : { data: pick()[0] ?? null, error: null }; },
        async limit(n: number) { calls.push(`limit:${n}`); return o.failKids ? { data: null, error: { message: "x" } } : { data: pick().slice(0, n), error: null }; },
      };
      return q;
    },
  };
  return { db: db as never, calls };
}
const ON = { SECOND_PREF_CHILD: "on" };
const ALL = [{ id: P, parent_customer_id: null, profile_label: null }, kid2, kid3, store];

(async () => {
  console.log("DB を読んで決める");
  {
    const { db, calls } = fakeDb(ALL);
    t("off → DB を読まずに今まで通り", J(await judgeScopeFor(db, C2, {})) === J(selfJudgeScope(C2)) && calls.length === 0, calls);
  }
  {
    const { db, calls } = fakeDb(ALL);
    const s = await judgeScopeFor(db, C2, ON);
    t("on・第二希望の行 → 人は第一希望・家族は3行", s.personId === P && J([...s.sentIds].sort()) === J([C2, P, C3].sort()) && s.sentIds[0] === C2, s);
    t("on: 兄弟は第一希望の id で・札は第二・第三だけで引く（5行まで）", calls.includes(`in:profile_label:第二希望,第三希望`) && calls.includes("limit:5"), calls);
  }
  {
    const { db } = fakeDb(ALL);
    const s = await judgeScopeFor(db, P, ON);
    t("on・第一希望の行 → 人は自分・送付は家族（物置は入れない）", s.personId === P && J([...s.sentIds].sort()) === J([P, C2, C3].sort()) && !s.sentIds.includes(ST), s);
  }
  {
    const { db, calls } = fakeDb(ALL);
    t("on・物置の行 → 今まで通り（兄弟を読まない）", J(await judgeScopeFor(db, ST, ON)) === J(selfJudgeScope(ST)) && !calls.some((c) => c.startsWith("in:")), calls);
  }
  {
    const { db } = fakeDb([{ id: "solo", parent_customer_id: null, profile_label: null }]);
    t("on・子の無い人 → 今まで通り", J(await judgeScopeFor(db, "solo", ON)) === J(selfJudgeScope("solo")));
  }
  {
    const { db } = fakeDb(ALL, { failFirst: true });
    t("on・行が読めない → 今まで通り", J(await judgeScopeFor(db, C2, ON)) === J(selfJudgeScope(C2)));
  }
  {
    const { db } = fakeDb(ALL, { failKids: true });
    const s = await judgeScopeFor(db, C2, ON);
    t("on・兄弟が読めない子の行 → 人は第一希望・家族は自分と第一だけ", s.personId === P && J(s.sentIds) === J([C2, P]), s);
    const { db: db2 } = fakeDb(ALL, { failKids: true });
    t("on・子が読めない第一希望 → 今まで通り", J(await judgeScopeFor(db2, P, ON)) === J(selfJudgeScope(P)));
  }
  {
    const { db } = fakeDb(ALL, { throwAll: true });
    t("on・DB が投げる → 今まで通り（判断は止めない）", J(await judgeScopeFor(db, C2, ON)) === J(selfJudgeScope(C2)));
  }

  console.log("判断の口が使っているか（字の点検ではなく、引く所ごとの id の出所）");
  const src = readFileSync(join(__dirname, "..", "..", "api", "property-brain", "judge", "route.ts"), "utf8").replace(/\r\n/g, "\n");
  const fam = src.slice(src.indexOf("if (scope.family) {"), src.indexOf("if (scope.family) {") + 1200);
  t("口は judgeScopeFor を1回だけ呼ぶ", (src.match(/judgeScopeFor\(/g) ?? []).length === 1);
  t("段は入れ物に入ってから読む（judgeScopeFor は enterSwitchStage(switchCtx) の後）", src.indexOf("enterSwitchStage(switchCtx)") > 0 && src.indexOf("judgeScopeFor(") > src.indexOf("enterSwitchStage(switchCtx)"));
  t("off の道（最初の並びの読み）は今のまま＝送付・選び方・会話は判断する行の .eq", /from\("sent_properties"\)\.select\("property_name, rent, delivery, source, room_no"\)\.eq\("property_customer_id", customerId\)/.test(src)
    && /from\("property_selection_patterns"\)\.select\("selling_points, selection_label"\)\.eq\("property_customer_id", customerId\)/.test(src)
    && /from\("conversations"\)\.select\("id, account"\)\.eq\("property_customer_id", customerId\)/.test(src));
  t("家族の時だけ引き直す: 送付は家族の id・選び方は家族の id・会話は人の行", fam.length > 100
    && /from\("sent_properties"\)[^\n]*\.in\("property_customer_id", scope\.sentIds\)/.test(fam)
    && /from\("property_selection_patterns"\)[^\n]*\.in\("property_customer_id", scope\.patternIds\)/.test(fam)
    && /from\("conversations"\)\.select\("id, account"\)\.eq\("property_customer_id", scope\.personId\)/.test(fam), fam.slice(0, 200));
  t("引き直しが読めない時は最初の読みのまま（誤りで材料を空にしない）", /if \(!s2\.error\) sentRows/.test(fam) && /if \(!p2\.error\) patRows/.test(fam) && /if \(!c2\.error\) convRows/.test(fam));
  t("材料は引き直した物を使う（送付・選び方・会話の id・ブランド）", /buildCustomerProfile\(customer, \(sentRows \?\? \[\]\)/.test(src) && /\(patRows \?\? \[\]\) as PatternRowLike/.test(src)
    && /const convIds = \(\(convRows \?\? \[\]\)/.test(src) && /costBrandOf\(\(\(convRows \?\? \[\]\)/.test(src) && !/sentRes\.data \?\? \[\]|patRes\.data \?\? \[\]|convsRes\.data \?\? \[\]/.test(src));
  t("利益・成約の狙い・提案の幅は人の行で読む（子の行の id で読まない・先読みの束も）", !/loadCustomerProfit\(\{ propertyCustomerId: customerId/.test(src) && !/loadClosingTargetState\(supabase, \{ propertyCustomerId: customerId/.test(src) && !/loadProposalRange\(supabase, \{ propertyCustomerId: customerId/.test(src)
    && (src.match(/propertyCustomerId: personId/g) ?? []).length === 6);
  t("こだわりの倍率・反応・刺さった像も人の行（先読みの束も）", (src.match(/prefWeightForCustomer\(supabase, personId\)/g) ?? []).length === 2 && (src.match(/loadReactionState\(supabase, personId\)/g) ?? []).length === 2
    && (src.match(/loadSentLikeProfile\(supabase, personId \?\? null\)/g) ?? []).length === 2 && !/prefWeightForCustomer\(supabase, customerId\)|loadReactionState\(supabase, customerId\)|loadSentLikeProfile\(supabase, customerId/.test(src));
  t("先読みの束に人の行を渡す", /preloadJudge\(customerId, body\.conversation_id \?\? null, customer, convIds, personId\)/.test(src) && /personId: string = customerId\)/.test(src));
  t("条件は判断する行のまま（第二希望の条件で判断する）", /from\("property_customers"\)[\s\S]{0,600}\.eq\("id", customerId\)\.maybeSingle\(\)/.test(src));
  t("地図・段（tier-fit）は判断する行のまま", /ensureTiersOnRead\(supabase, customerId, "judge"\)/.test(src) && /prefMapForJudge\(supabase, customerId \?\? null\)/.test(src) && /applyTierFitToJudgments\(supabase, customerId,/.test(src));

  console.log(`second-pref-judge-scope: ${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
