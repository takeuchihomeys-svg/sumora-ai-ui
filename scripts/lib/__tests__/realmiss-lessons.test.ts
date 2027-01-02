// npx tsx scripts/lib/__tests__/realmiss-lessons.test.ts
// 2027-01-02 W2（台帳 #1661 C2）: 本物の外れの表の比べ（悪くなった・両脚とも外れの同じ）→ 統括の学びの下書き（問×外れの段で1本・晩ごとに数・1回20本まで）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DRAFT_ROUTE_STAGE, REALMISS_GATE_NIGHTS, REALMISS_LESSONS_SWITCH, REALMISS_NEW_CAP, admitRealmissNew, bothFailOf, emptyRealmissLedger, mergeRealmissNight, realmissCandsOf, realmissDraftOf,
  realmissLedgerStats, realmissLessonsOn, realmissStageJa, realmissStreakOf, type RealmissCand, type RealmissCompareLite, type RealmissRow, type RealmissSkip,
} from "../realmiss-lessons";
import { rowVerdictOf, type RowVerdict, type SpecLite } from "../realmiss-compare";
import { lessonRowProblems } from "../conductor-lessons-write";

let n = 0;
const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };

// 作りの例（本物の問題・本文は使わない）: 正解は AIX・答えは2段の確認の約束／返信。
//   比べの物差し（rowVerdictOf）は行の brain と下書きの文から道を読む＝ここでは行の印 cmp（作りの答えの道）で差し替える（本物の物差しは下の1本で当てる）
type R = RealmissRow & { cmp?: string };
const fail = (id: string, rep: number, to: string): R => ({ id, rep, brain: {}, essence: { code: "返信", ok: false }, path: { code: to, ok: false }, score: { pass: false }, cmp: to });
const okRow = (id: string, rep: number): R => ({ id, rep, brain: {}, essence: { code: "AIX:x", ok: true }, path: { code: "AIX:x", ok: true }, score: { pass: true }, cmp: "AIX:x" });
/** 試験の採点は合格（ブレインの道は正解）・下書きの文の道が外れ（比べでは外れ） */
const draftMiss = (id: string, rep: number, to: string): R => ({ id, rep, brain: {}, essence: { code: "AIX:x", ok: true }, path: { code: "AIX:x", ok: true }, score: { pass: true }, cmp: to });
const verdictOf = (r: RealmissRow, sp: SpecLite): RowVerdict => { const c = (r as R).cmp ?? "?"; return { ok: sp.accept.includes(c), label: c, from: "下書きの文" }; };
const rows: Record<"main" | "on", R[]> = {
  main: [okRow("w1", 1), fail("b1", 1, "2段:check"), fail("b1", 2, "2段:check"), fail("b2", 1, "返信"), draftMiss("b3", 1, "2段:pickup"), fail("r1", 1, "返信"), okRow("n1", 1)],
  on: [fail("w1", 1, "2段:pickup"), fail("b1", 1, "返信"), fail("b2", 1, "返信"), draftMiss("b3", 1, "2段:pickup"), fail("r1", 1, "返信"), okRow("n1", 1)],
};
const acc: Record<string, string[]> = { w1: ["AIX:x"], b1: ["AIX:x"], b2: ["AIX:x"], b3: ["AIX:x"], r1: ["AIX:x"], n1: ["AIX:x"], z1: ["AIX:x"] };
const specOf = (id: string): SpecLite | null => (acc[id] ? { id, accept: acc[id], mustNot: [] } : null);
const cmp = (pairs: RealmissCompareLite["pairs"], refIds: string[] = []): RealmissCompareLite => ({ main: "rt-main-0101", on: "rt-on-0101", at: "2027-01-01T20:00:00Z", pairs, std: { refIds } });
const P = (id: string, move: string, main: [number, number] | null, on: [number, number] | null, scene = "返信:質問") => ({ id, scene, move, main: main ? { n: main[0], pass: main[1] } : null, on: on ? { n: on[0], pass: on[1] } : null });
const basePairs = [
  P("w1", "悪くなった", [1, 1], [1, 0]),
  P("b1", "同じ", [2, 0], [1, 0]),
  P("b2", "同じ", [1, 0], [1, 0], "AIX:物件確認"),
  P("b3", "同じ", [1, 0], [1, 0]), // 試験の採点は合格・下書きの文の道が外れ
  P("n1", "同じ", [1, 0], [1, 0]), // 比べでは外れと出たのに行は物差しで合格（読み直しで外れた回が無い）
  P("r1", "同じ", [1, 0], [1, 0]), // 参考の番
  P("s1", "同じ", [2, 1], [2, 1]), // 片方の回は合格＝両脚とも外れではない
  P("g1", "良くなった", [1, 0], [1, 1]),
  P("c1", "比べられない", [1, 0], null),
  P("z1", "同じ", [1, 0], [1, 0]), // 答えの行が無い
];
const rowsOf = (side: "main" | "on", id: string) => rows[side].filter((r) => r.id === id);

// ─── 両脚とも外れ ───
t("両脚とも外れ: main も全部 on も回があり全部外れ", bothFailOf(P("b1", "同じ", [2, 0], [1, 0])));
t("両脚とも外れでない: 片方に合格の回がある・回が無い・同じ以外", !bothFailOf(P("s1", "同じ", [2, 1], [2, 1])) && !bothFailOf(P("x", "同じ", [0, 0], [1, 0])) && !bothFailOf(P("x", "悪くなった", [1, 0], [1, 0])) && !bothFailOf(P("x", "同じ", [1, 0], null)));

// ─── 候補 ───
const tally: Partial<Record<RealmissSkip, number>> = {};
const cs = realmissCandsOf({ cmp: cmp(basePairs, ["r1"]), rowsOf, specOf, verdictOf, ownerOf: (id) => (id === "b2" ? "owner" : "none"), tally });
const byId = new Map(cs.map((c) => [c.id, c]));
t("候補は 悪くなった w1・両脚とも外れ b1 b2 b3 r1（良くなった・比べられない・片方合格は入れない）", JSON.stringify(cs.map((c) => c.id)) === JSON.stringify(["w1", "b1", "b2", "b3", "r1"]));
t("悪くなった＝全部 on の脚の行で作る（答えは on の最終の道）", byId.get("w1")?.kind === "worse" && byId.get("w1")?.got === "2段:pickup" && byId.get("w1")?.expected === "AIX:x");
t("両脚とも外れ＝main の脚（本番と同じ）の行で作る", byId.get("b1")?.kind === "bothFail" && byId.get("b1")?.got === "2段:check");
t("鍵は 問×外れの段", byId.get("b1")?.key === `realmiss:b1:${byId.get("b1")?.stage}` && /^realmiss:w1:[a-z_]+$/.test(byId.get("w1")!.key));
t("数え方: std.refIds が先（参考）・次に札の表（竹内さん）・無ければ分からない", byId.get("r1")?.owner === "ref" && byId.get("b2")?.owner === "owner" && byId.get("b1")?.owner === "none");
t("場面は組の場面", byId.get("b2")?.scene === "AIX:物件確認");
t("試験の採点は合格でも、比べの物差しで外れた回は入れる（段は下書きの文の道）", byId.get("b3")?.stage === DRAFT_ROUTE_STAGE && byId.get("b3")?.got === "2段:pickup" && byId.get("b3")?.key === "realmiss:b3:draft_route" && realmissStageJa(DRAFT_ROUTE_STAGE) === "下書きの文の道");
t("試験の採点でも外れた回があれば段は summarizeMisses の段", byId.get("b1")?.stage !== DRAFT_ROUTE_STAGE && byId.get("w1")?.stage !== DRAFT_ROUTE_STAGE);
t("答えの道は外れた回の多い方（同じ数なら字の順）", byId.get("b1")?.got === "2段:check");
t("書かなかった訳: 物差しで外れた回が無い n1・答えの行が無い z1", JSON.stringify(tally) === JSON.stringify({ noMiss: 1, noRows: 1 }));
t("正解が分からない問題は書かない（推測しない）", (() => { const tl: Partial<Record<RealmissSkip, number>> = {}; const r = realmissCandsOf({ cmp: cmp([P("b1", "同じ", [2, 0], [1, 0])]), rowsOf, specOf: () => null, verdictOf, tally: tl }); return r.length === 0 && tl.accept === 1; })());
t("答えの道が読めない回は書かない", (() => { const tl: Partial<Record<RealmissSkip, number>> = {}; realmissCandsOf({ cmp: cmp([P("w1", "悪くなった", [1, 1], [1, 0])]), rowsOf: (_s, id) => [{ ...fail(id, 1, "?") }], specOf, verdictOf, tally: tl }); return tl.route === 1; })());
// 本物の物差し（rowVerdictOf）を1本: 行の brain と下書きの文から読む道が、比べの読みとそのまま同じ
const realRow: RealmissRow = { id: "k1", rep: 1, brain: { reply_mode: "aix", action: "estimate_sheet" }, draft: null, score: { pass: true } };
const realSpec: SpecLite = { id: "k1", accept: ["返信"], mustNot: [] };
const rv = rowVerdictOf(realRow, realSpec);
t("本物の物差し: 既定は比べと同じ rowVerdictOf（答えの道＝比べの読みの字）", (() => { const c = realmissCandsOf({ cmp: cmp([P("k1", "悪くなった", [1, 1], [1, 0])]), rowsOf: () => [realRow], specOf: () => realSpec }); return !("skip" in rv) && !rv.ok && c.length === 1 && c[0].got === rv.label && c[0].stage === DRAFT_ROUTE_STAGE; })());

// ─── 台帳に数える ───
const n1 = { night: "rt-on-1230", at: "2026-12-30T20:00:00Z" }, n2 = { night: "rt-on-1231", at: "2026-12-31T20:00:00Z" }, n3 = { night: "rt-on-0101", at: "2027-01-01T20:00:00Z" };
const m1 = mergeRealmissNight(null, n1, cs);
t("数える: 全部の候補を数え、下書きにするかはまだ決めない", m1.counted.length === 5 && Object.values(m1.ledger.entries).every((e) => !e.drafted && e.nights.length === 1));
t("同じ晩は2回数えない", mergeRealmissNight(m1.ledger, n1, cs).already && mergeRealmissNight(m1.ledger, n1, cs).ledger.entries[byId.get("b1")!.key].nights.length === 1);
t("元の台帳を書き換えない（純）", mergeRealmissNight(m1.ledger, n2, cs) && m1.ledger.nights.length === 1 && m1.ledger.entries[byId.get("b1")!.key].nights.length === 1);
const m2 = mergeRealmissNight(m1.ledger, n2, cs.filter((c) => c.id !== "w1").map((c) => (c.id === "b1" ? { ...c, got: "返信" } : c)));
t("次の晩: 当たった物は晩を足し、中身は新しい晩の物・最初の晩は残す", m2.ledger.entries[byId.get("b1")!.key].nights.length === 2 && m2.ledger.entries[byId.get("b1")!.key].got === "返信" && m2.ledger.entries[byId.get("b1")!.key].first === "rt-on-1230" && m2.ledger.entries[byId.get("b1")!.key].last === "rt-on-1231");
t("晩の並びは比べの時刻の順（年をまたいでも名前の順にしない）", (() => { const a = mergeRealmissNight(mergeRealmissNight(null, n3, []).ledger, n2, []).ledger; return a.nights.map((x) => x.night).join(",") === "rt-on-1231,rt-on-0101"; })());
t("続けて数えた晩: 最後の晩から当たり続けた数", realmissStreakOf(m2.ledger.entries[byId.get("b1")!.key], m2.ledger) === 2 && realmissStreakOf(m2.ledger.entries[byId.get("w1")!.key], m2.ledger) === 0);
t("壊れた台帳は空から", mergeRealmissNight({ v: 2 } as never, n1, cs).ledger.nights.length === 1);

// ─── 下書きにする（1回20本まで・竹内さんの番が先・数えた晩の多い順） ───
const many: RealmissCand[] = Array.from({ length: 30 }, (_, i) => ({ key: `realmiss:q${String(i).padStart(2, "0")}:brain`, id: `q${i}`, kind: i % 2 ? "bothFail" : "worse", owner: i < 5 ? "ref" : i < 10 ? "owner" : "none", scene: "返信:質問", stage: "brain", expected: "AIX:x", got: "返信", missKind: "reply_vs_aix" }));
const L1 = mergeRealmissNight(null, n1, many.slice(20)).ledger; // q20〜q29 は前の晩にも当たった
const L2 = mergeRealmissNight(L1, n2, many).ledger;
const ad = admitRealmissNew(L2, new Set([n1.night, n2.night]));
t("上限は既定 20・入らない物は数だけ残す", REALMISS_NEW_CAP === 20 && ad.added.length === 20 && ad.leftover.length === 10 && ad.leftover.every((k) => !ad.ledger.entries[k].drafted));
t("並び: 竹内さんの番 → 分からない番 → 参考の番", ad.added.slice(0, 5).every((k) => ad.ledger.entries[k].owner === "owner") && ad.leftover.every((k) => ad.ledger.entries[k].owner !== "owner") && ad.leftover.slice(-5).every((k) => ad.ledger.entries[k].owner === "ref"));
t("並び: 同じ数え方では数えた晩の多い順（2晩の q20〜q29 が1晩の q10〜q19 より先）", ["q20", "q25", "q29"].every((id) => ad.added.includes(`realmiss:${id}:brain`)) && ad.added.indexOf("realmiss:q20:brain") < ad.added.indexOf("realmiss:q10:brain"));
t("並び: 同じ晩の数なら悪くなったが先", (() => { const x = admitRealmissNew(mergeRealmissNight(null, n1, [many[11], many[12]]).ledger, new Set([n1.night]), { cap: 1 }); return x.added[0] === many[12].key && many[12].kind === "worse"; })());
t("この回に数えた晩に当たらない物は候補にしない", admitRealmissNew(L2, new Set(["rt-on-0101"])).added.length === 0);
t("前の回に入らなかった物も、また当たれば次の回の候補", (() => { const L3 = mergeRealmissNight(ad.ledger, n3, many.slice(0, 3)).ledger; const x = admitRealmissNew(L3, new Set([n3.night])); return x.added.length === 3 && x.added.every((k) => ad.leftover.includes(k)); })());
t("下書きになった物はもう候補にしない（1本にまとめ、数だけ足す）", (() => { const L3 = mergeRealmissNight(ad.ledger, n3, many.slice(20)).ledger; const x = admitRealmissNew(L3, new Set([n3.night])); return x.added.length === 0 && L3.entries[many[20].key].nights.length === 3 && L3.entries[many[20].key].drafted; })());

// ─── 下書きの行 ───
const e20 = mergeRealmissNight(ad.ledger, n3, many.slice(20)).ledger.entries[many[20].key];
const d = realmissDraftOf(e20);
t("下書きの行: 鍵＝問×外れの段・shadow・数えた晩が hits", d.dedupe_key === "realmiss:q20:brain" && d.is_current === false && d.hits === 3 && d.source === "exam_shadow");
t("下書きの行: 正解と答え・本物の外れと晩の数を学びの文に", d.expected_act === "AIX:x" && d.got_act === "返信" && d.lesson.includes("正解 AIX:x を 返信 にした") && d.lesson.includes("本物の外れ") && d.lesson.includes("3晩"));
t("下書きの行: 表の決まり（120字・miss_kind）を通る", lessonRowProblems(d as never).length === 0 && lessonRowProblems(realmissDraftOf({ ...e20, scene: "返".repeat(200) }) as never).length === 0);
t("下書きの行: 数え方と段の名を場の文に（竹内さんの番／参考の番・段は日本語）", realmissDraftOf({ ...e20, owner: "owner" }).situation_text.includes("竹内さんの番") && realmissDraftOf({ ...e20, owner: "ref" }).situation_text.includes("参考の番") && realmissDraftOf({ ...e20, stage: DRAFT_ROUTE_STAGE }).situation_text.includes("外れの段 下書きの文の道"));

// ─── 台帳の数 ───
const st = realmissLedgerStats(mergeRealmissNight(ad.ledger, n3, many.slice(20)).ledger);
t("台帳の数: 下書き・数だけ・3晩以上（関所へ回せる）", st.entries === 30 && st.drafted === 20 && st.waiting === 10 && st.gateReady === 10 && REALMISS_GATE_NIGHTS === 3 && st.byOwner.owner === 5);
t("空の台帳", realmissLedgerStats(emptyRealmissLedger()).entries === 0);

// ─── スイッチ ───
t("スイッチ: NIGHT_LESSONS_REALMISS=off で入口にしない（既定 on）", REALMISS_LESSONS_SWITCH === "NIGHT_LESSONS_REALMISS" && realmissLessonsOn({}) && !realmissLessonsOn({ NIGHT_LESSONS_REALMISS: "off" }));

// ─── つなぎ（置き所）: 下書きの台本が表の比べを読み、1回20本で入れ、書く時は埋め込み付きで shadow ───
const sh = readFileSync(join(__dirname, "..", "..", "exam-lessons-shadow.ts"), "utf8").replace(/\r\n/g, "\n");
const wired = (src: string) => src.includes("const realmiss = realmissLessonsOn() ? realmissLessons(root, days, specById) : null;") && src.includes("mustNot: Array.isArray(p.mustNot) ? p.mustNot : []") && src.includes("specOf: (id) => specById.get(id) ?? null, ownerOf, tally")
  && src.includes("for (const d of realmiss?.drafts ?? []) {") && src.includes("const ad = admitRealmissNew(ledger, new Set(newNights));")
  && src.includes(`join(root, "exam-lessons-realmiss.json")`) && src.includes(`f.endsWith(".realmiss-compare.json")`);
t("つなぎ: 下書きの台本が本物の外れの表の比べを入口にし、この回に数えた晩から入れる", wired(sh));
t("壊す試し: 入口に足さないと落ちる", !wired(sh.replace("for (const d of realmiss?.drafts ?? []) {", "for (const d of [] as typeof drafts) {")));
t("壊す試し: 窓の全部の晩から入れると落ちる", !wired(sh.replace("admitRealmissNew(ledger, new Set(newNights))", "admitRealmissNew(ledger, new Set(ledger.nights.map((x) => x.night)))")));
const writes = (src: string) => src.includes("insert({ ...d, hits, is_current: false, embedding: JSON.stringify(emb) })") && !src.includes(`upsert(drafts, { onConflict: "dedupe_key", ignoreDuplicates: true })`);
t("書く: 埋め込み付きで shadow（表の embedding は NOT NULL）・埋め込みなしの upsert は残さない", writes(sh));
t("壊す試し: 埋め込みを外すと落ちる", !writes(sh.replace("is_current: false, embedding: JSON.stringify(emb) })", "is_current: false })")));
t("書く: 同じ鍵の行は hits だけ上げ、is_current は変えない", /update\(\{ hits, updated_at: new Date\(\)\.toISOString\(\) \}\)/.test(sh) && !/update\(\{[^}]*is_current/.test(sh));
t("書く: CONDUCTOR_LESSONS_FROM_EXAM の関所は今まで通り", sh.includes("if (!lessonsFromExamOn()) {"));
const jobs = readFileSync(join(__dirname, "..", "exam-night-jobs.ts"), "utf8");
t("晩の鎖: 下書きの台本は晩の鎖にある（新しい行は要らない）", jobs.includes(`args: ["scripts/exam-lessons-shadow.ts", "--days=7", "--write"`));

console.log(`realmiss-lessons ok ${n}`);
