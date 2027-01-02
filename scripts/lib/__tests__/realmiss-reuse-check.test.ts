// 2027-01-02 作業員W1（#2256 の子・統括役の決め #2254）: 本物の外れの表の使い回しの関所（scripts/lib/realmiss-reuse-check.ts）と assignExisting の断りの口
// 実行: npx tsx scripts/lib/__tests__/realmiss-reuse-check.test.ts（DB・LLM なし・入力は全部作り物）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  copyGoldAtOf, copyHasSipOf, REUSE_CUT_PREFIX, REUSE_SIP_JA, REUSE_SIP_LIMIT, reuseCandidateIdsOf, reuseCheckOn, reuseCutCheckOf, reuseSipCheckOf,
  reuseTallyLines, reuseVerdictOf, rowGoldAtOf, rowShiftMsgsOf, tallyReuse, type ReuseEvent, type SipProdRowLite,
  goldDecidedOf, REUSE_GOLD_JA, REUSE_GOLD_WINDOW_FLAG, reuseGoldCheckOf, reuseGoldGateOf, reuseGoldLines, reuseGoldOn, reuseIntendedOf, type ReuseGoldSpec,
} from "../realmiss-reuse-check";
import { assignExisting, OWNER_ACCEPT_TAG, type RealmissRow } from "../realmiss-table";
import { TIME_SHIFT_BYPASS } from "../exam-time-shift-map";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const ROOT = join(__dirname, "..", "..", "..");
const T0 = Date.parse("2026-12-10T01:00:00.000Z");
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const CONV = "aaaaaaaa-1111-2222-3333-444444444444";
type Row = Pick<RealmissRow, "customer_turn_at" | "customer_last_at" | "verdict_detail" | "staff_aix" | "staff_texts">;
// 番: お客様の通 0分〜3分（束）→ スタッフの返事のまとまり 8分（手打ち）・翌日の AIX（まとまりの外）
const row = (o: Partial<Row> = {}): Row => ({
  customer_turn_at: at(0), customer_last_at: at(3), verdict_detail: {},
  staff_texts: [{ text: "作った文です", at: at(8), burst: true }], staff_aix: [{ aix_type: "greeting_viewing", at: at(60 * 20), burst: false }], ...o,
});

// ─── 表の番の正解の時刻・通 ───
t("正解の時刻＝まとまりの最初の送信（まとまりの外の AIX は見ない）", rowGoldAtOf(row()) === at(8));
t("押した AIX がまとまりの中で先ならそれ", rowGoldAtOf(row({ staff_aix: [{ aix_type: "property_check_result", at: at(6), burst: true }] })) === at(6));
t("送信の時刻が無い古い行は null", rowGoldAtOf(row({ staff_texts: ["古い形の文"], staff_aix: [] })) === null);
{
  const m = rowShiftMsgsOf(row());
  t("通＝お客様の最初と最後・スタッフの送信（送り手と時刻だけ）", m.length === 4 && m.filter((x) => x.sender === "customer").length === 2 && m.every((x) => Object.keys(x).join() === "sender,created_at"));
}
t("写しの正解の時刻＝at＋staffDelayMin", copyGoldAtOf({ at: at(3), staffDelayMin: 5 }) === at(8) && copyGoldAtOf({ at: at(3), staffDelayMin: null }) === null && copyGoldAtOf(null) === null);

// ─── 切れの一致 ───
{
  const ok = reuseCutCheckOf({ existingAt: at(3), row: row(), copyGoldAt: at(8) });
  t("切れ＝お客様の最後の通・写しの正解＝表の正解 → 合う", ok.ok && ok.kind === "aligned" && ok.why === null);
  const q565 = reuseCutCheckOf({ existingAt: at(0), row: row(), copyGoldAt: at(8) });
  t("切れが束の最初の通（W2 の3問の形）→ お客様の後の通で合わない", !q565.ok && q565.kind === "cust_after" && q565.why!.startsWith(`${REUSE_CUT_PREFIX}: お客様の後の通`));
  const after = reuseCutCheckOf({ existingAt: at(9), row: row() });
  t("切れが正解の送信より後 → 合わない（問題に正解の送信が入っている）", !after.ok && after.kind === "cut_after_gold");
  const other = reuseCutCheckOf({ existingAt: at(3), row: row(), copyGoldAt: at(4) });
  t("写しの正解が表の正解より前（別の送信が先）→ 他の人の後で合わない", !other.ok && other.kind === "after_other");
  const round = reuseCutCheckOf({ existingAt: at(3), row: row(), copyGoldAt: new Date(T0 + 7 * 60_000 + 10_000).toISOString() });
  t("写しの正解が分の丸めの内（90秒）→ 合う", round.ok);
  const ms500 = reuseCutCheckOf({ existingAt: new Date(T0 + 3 * 60_000 - 500).toISOString(), row: row(), copyGoldAt: at(8) });
  t("切れの時刻の書き方の違い（1秒の内）→ 合う", ms500.ok);
  const fu = reuseCutCheckOf({ existingAt: at(3), row: row({ staff_texts: [{ text: "作った文", at: at(60 * 26), burst: true }], staff_aix: [] }), copyGoldAt: at(60) });
  t("写しの正解（1時間後）と表の正解（26時間後）の間が24時間以上 → 追客で合わない", !fu.ok && fu.kind === "followup");
  const oldRow = row({ staff_texts: ["古い形の文"], staff_aix: [] });
  t("送信の時刻が無い行: お客様の通が切れの後に残る → 合わない", reuseCutCheckOf({ existingAt: at(0), row: oldRow }).kind === "cust_after");
  const ng = reuseCutCheckOf({ existingAt: at(3), row: oldRow });
  t("送信の時刻が無い行: 残らない → 分からない（通す）", ng.ok && ng.kind === "no_gold");
  t("切れの時刻が読めない → 合わない", reuseCutCheckOf({ existingAt: "", row: row() }).kind === "bad_at");
}

// ─── 資料の読み ───
const sip = (o: Partial<SipProdRowLite> & { min: number; readMin?: number | null }): SipProdRowLite => ({
  created_at: at(o.min), source: o.source ?? null, image_url: o.image_url ?? `https://example.invalid/${o.min}.png`,
  facts_read_at: o.readMin === null ? null : at(o.readMin ?? o.min + 1), has_facts: o.has_facts ?? true,
});
t("写しの読み: 台帳が無い・表の欄が無い・行の中身が空は無し／中身があれば有り",
  !copyHasSipOf({}) && !copyHasSipOf({ ledger: { sent_properties: [] } }) && !copyHasSipOf({ ledger: { sent_image_properties: [{ ago: 5, row: { facts: null } }] } })
  && copyHasSipOf({ ledger: { sent_image_properties: [{ ago: 5, row: { facts: { src: "x" } } }] } }));
{
  const copyNo = { ledger: { aix_usage_logs: [] } };
  const base = { at: at(3), goldAt: at(8) };
  const a = reuseSipCheckOf({ ...base, copy: copyNo, prodRows: [sip({ min: -120 })] });
  t("本番のその時点で読めていた・写しに無い → 使い回さない", !a.ok && a.why === REUSE_SIP_JA && a.prodHas === true && a.copyHas === false);
  t("写しにある → 使い回す", reuseSipCheckOf({ ...base, copy: { ledger: { sent_image_properties: [{ ago: 120, row: { facts: { src: "x" } } }] } }, prodRows: [sip({ min: -120 })] }).ok);
  t("後から足した行（aix_log）だけ → 本番にも無い扱い", reuseSipCheckOf({ ...base, copy: copyNo, prodRows: [sip({ min: -120, source: "aix_log:property_send" })] }).prodHas === false);
  t("後で埋めた行で読みが正解の時刻より後 → 本番にも無い扱い", reuseSipCheckOf({ ...base, copy: copyNo, prodRows: [sip({ min: -120, source: "backfill_vision", readMin: 60 })] }).prodHas === false);
  t("後で埋めた行でも正解の時刻までに読めていた → 有り", reuseSipCheckOf({ ...base, copy: copyNo, prodRows: [sip({ min: -120, source: "backfill_vision", readMin: 7 })] }).prodHas === true);
  t("読みの時刻が正解より後（中身なし）・読みの時刻が無い → 無し",
    reuseSipCheckOf({ ...base, copy: copyNo, prodRows: [sip({ min: -120, readMin: 30 })] }).ok && reuseSipCheckOf({ ...base, copy: copyNo, prodRows: [sip({ min: -120, readMin: null })] }).prodHas === false);
  t("切れより後に送った資料 → 見ない", reuseSipCheckOf({ ...base, copy: copyNo, prodRows: [sip({ min: 4, readMin: 5 })] }).prodHas === false);
  const many = [...Array.from({ length: REUSE_SIP_LIMIT }, (_, i) => sip({ min: -10 - i, has_facts: false })), sip({ min: -500 })];
  t("新しい方から40行（41行目の読みは写しに入らない＝同じ決まり）", reuseSipCheckOf({ ...base, copy: copyNo, prodRows: many }).prodHas === false);
  const un = reuseSipCheckOf({ ...base, copy: copyNo, prodRows: null });
  t("資料の表を読めなかった → 見ない（通す・prodHas=null）", un.ok && un.prodHas === null);
}

// ─── 決め（自分の問題は断らない） ───
{
  const bad = { ok: false, kind: "cust_after" as const, why: `${REUSE_CUT_PREFIX}: x` }, good = { ok: true, kind: "aligned" as const, why: null };
  const sipBad = { ok: false, why: REUSE_SIP_JA, prodHas: true, copyHas: false }, sipOk = { ok: true, why: null, prodHas: false, copyHas: false };
  t("他の作り: 切れと資料の両方の訳で断る", reuseVerdictOf({ own: false, cut: bad, sip: sipBad }).refuse === `${REUSE_CUT_PREFIX}: x・${REUSE_SIP_JA}`);
  const own = reuseVerdictOf({ own: true, cut: bad, sip: sipBad });
  t("自分の問題: 断らない（訳は残す＝数える）", own.refuse === null && own.whys.length === 2);
  t("合う → 断らない", reuseVerdictOf({ own: false, cut: good, sip: sipOk }).refuse === null);
  t("切り替え: 既定 on・off で戻す", reuseCheckOn({}) && !reuseCheckOn({ REALMISS_REUSE_CHECK: "off" }) && reuseCheckOn({ REALMISS_REUSE_CHECK: "on" }));
}

// ─── assignExisting の断りの口 ───
{
  const sp = [
    { id: "q100", conv: CONV, at: at(0), addedBy: "他の作り" },          // 束の最初の通で切れた（合わない）
    { id: "q101", conv: CONV, at: at(3), addedBy: "他の作り" },          // 最後の通（合う）
    { id: "q200", conv: "c2", at: at(0), watch: 7, addedBy: "W2" },     // 自分の問題
    { id: "q300", conv: "c3", at: at(0), addedBy: "他の作り" },
  ];
  const mine = (s: { id: string }) => s.id === "q200";
  const items = [{ watchId: 5, conv: CONV, ats: [at(0), at(3)] }, { watchId: 7, conv: "c2", ats: [at(0)] }, { watchId: 9, conv: "c3", ats: [at(1)] }];
  const before = assignExisting(items, sp, mine);
  t("口を渡さない時は今までと同じ（一番近い q100 を使う）", before[0]?.id === "q100" && before[1]?.id === "q200" && before[1]?.mine === true && before[2]?.id === "q300");
  const got: Array<{ index: number; id: string; own: boolean; why: string }> = [];
  const refuse = (_it: unknown, s: { id: string }) => (s.id === "q100" ? "切れが合わない: x" : s.id === "q300" ? "資料の読みが写しに無い" : null);
  const a = assignExisting(items, sp, mine, undefined, { refuse, onRefuse: (r) => got.push(r) });
  t("断った候補の次に近い問題を使う（q100 → q101）", a[0]?.id === "q101" && a[0]?.mine === false);
  t("近い問題が全部断られたら null＝新しく作る側", a[2] === null);
  t("断った訳は番の順と id で知らせる", got.length === 2 && got[0].index === 0 && got[0].id === "q100" && !got[0].own && got[1].index === 2 && got[1].id === "q300");
  const b = assignExisting(items, sp, mine, undefined, { refuse: (_it, s, own) => (own ? "自分の問題を断る" : null) });
  t("自分の問題を断った時は近い問題へ（自分の問題はもう使わない）", b[1] === null);
  const sp2 = [{ id: "q400", conv: CONV, at: at(2), addedBy: "他の作り" }];
  const two = [{ watchId: 1, conv: CONV, ats: [at(2)] }, { watchId: 2, conv: CONV, ats: [at(2)] }];
  const c = assignExisting(two, sp2, () => false, undefined, { refuse: (it) => (it.watchId === 1 ? "番1だけ合わない" : null) });
  t("ある番で断った問題は他の番では使える（取ったことにしない）", c[0] === null && c[1]?.id === "q400");
  t("使い回しの候補＝自分の同じ見張りの問題＋同じ会話の10分以内", reuseCandidateIdsOf(items, sp, mine).join() === "q100,q101,q200,q300"
    && reuseCandidateIdsOf([{ watchId: 5, conv: CONV, ats: [at(20)] }], sp, mine).join() === "");
}

// ─── 数える ───
{
  const ev: ReuseEvent[] = [
    { index: 0, id: "q100", own: false, whys: ["切れが合わない: x"], refused: true, cutKind: "cust_after", sipProdHas: false },
    { index: 0, id: "q101", own: false, whys: [], refused: false, cutKind: "aligned", sipProdHas: false },
    { index: 1, id: "q200", own: true, whys: [REUSE_SIP_JA], refused: false, cutKind: "aligned", sipProdHas: true },
    { index: 2, id: "q300", own: false, whys: [REUSE_SIP_JA], refused: true, cutKind: "no_gold", sipProdHas: null },
  ];
  const tl = tallyReuse(ev, [{ id: "q101" }, { id: "q200" }, null]);
  t("数え: 見た4（自分1・他3）・断った2・別の問題1・新しく作る1・自分の合わない1", tl.seen === 4 && tl.seenOwn === 1 && tl.seenOther === 3 && tl.refused === 2 && tl.reassigned === 1 && tl.toBuild === 1 && tl.ownMismatch === 1);
  t("数え: 訳ごと・新しく作る番の断った id", tl.byWhy["切れが合わない: x"] === 1 && tl.byWhy[REUSE_SIP_JA] === 1 && tl.toBuildIds.length === 1 && tl.toBuildIds[0].id === "q300" && tl.noGold === 1 && tl.sipUnread === 1);
  const lines = reuseTallyLines(tl);
  t("出す行は id と訳と数だけ（会話の id を出さない）", lines.length === 4 && lines.every((l) => !l.includes(CONV)) && lines[0].includes("新しく作る側へ 1"));
}

// ─── 関所③ 正解が番の道を通すか（2027-01-02 W1・#2254・新しい窓だけ） ───
t("③ 既定は入る・off で止まる", reuseGoldOn({}) && !reuseGoldOn({ REALMISS_REUSE_GOLD: " OFF " }) && reuseGoldOn({ REALMISS_REUSE_GOLD: "on" }));
t("③ 新しい窓（表にまだ無い）は入れる", reuseGoldGateOf({ on: true, prevWindow: undefined }) && reuseGoldGateOf({ on: true, prevWindow: null }));
t("③ 今ある窓（印が無い・1202-1219 と 1220-1229）は見るだけ", !reuseGoldGateOf({ on: true, prevWindow: { since: "2026-12-02", rows: [] } }));
t("③ ③を入れて作った窓（印 reuseGold: true）は作り直しても入れる", reuseGoldGateOf({ on: true, prevWindow: { [REUSE_GOLD_WINDOW_FLAG]: true, rows: [] } }) && !reuseGoldGateOf({ on: true, prevWindow: { [REUSE_GOLD_WINDOW_FLAG]: "true" } }));
t("③ off なら新しい窓でも入れない", !reuseGoldGateOf({ on: false, prevWindow: undefined }));
t("決めの元: 札 正解:竹内さんの決め → 札 決め:<KB 頭8字> → 欄 decisions の kb", goldDecidedOf({ tags: [OWNER_ACCEPT_TAG, "決め:abcd1234"] }) === "owner_tag" && goldDecidedOf({ tags: ["決め:abcd1234"] }) === "decision_tag" && goldDecidedOf({ decisions: [{ kb: "abcd1234" }] }) === "decisions");
t("決めの元が無い: 札が 決め:<8字の16進> でない・欄の kb が空・null", goldDecidedOf({ tags: ["決め:確認"], decisions: [{ kb: " " }, null] }) === null && goldDecidedOf(null) === null && goldDecidedOf({}) === null);
t("番の狙いの道: read の決めの正解があればそれ・無ければスタッフの道", reuseIntendedOf({ staffCodes: ["返信"], ownerAccept: ["AIX:property_check_result"] }).join() === "AIX:property_check_result" && reuseIntendedOf({ staffCodes: ["2段:check"], ownerAccept: [] }).join() === "2段:check" && reuseIntendedOf({ staffCodes: ["返信"] }).join() === "返信");
{
  const g = (spec: ReuseGoldSpec | null, intended: string[], own = false) => reuseGoldCheckOf({ own, spec, intended });
  t("③ 正解が番の道を通す → 通す", g({ accept: ["返信"] }, ["返信"]).kind === "fits" && g({ accept: ["AIX:property_check_result"] }, ["AIX:property_check_result"]).ok);
  const a = g({ accept: ["返信"] }, ["2段:estimate"]);
  t("③ 番は約束（2段）・正解は 返信（#2254 の q580 の形）→ 通さない", !a.ok && a.kind === "stale" && a.why === REUSE_GOLD_JA && a.decided === null);
  t("③ 番は 返信・正解は AIX と約束（q622 の形）→ 通さない", g({ accept: ["AIX:property_check_result", "2段:check"] }, ["返信"]).kind === "stale");
  t("③ 正解が番の道を含んでも言ってはいけない側に当たれば通さない", g({ accept: ["返信", "2段:check"], mustNot: ["2段:check"] }, ["2段:check"]).kind === "stale");
  t("③ 番の道のどれか1つを通せば通す（まとまりで2つの約束）", g({ accept: ["2段:pickup"] }, ["2段:check", "2段:pickup"]).kind === "fits");
  const d = g({ accept: ["返信"], decisions: [{ kb: "abcd1234" }] }, ["2段:check"]);
  t("③ 決めが元の正解は番の道と違っても通す（数える）", d.ok && d.kind === "decided" && d.decided === "decisions" && d.why === null);
  t("③ この作りの問題は見ない（⑤ で今の決まりに正解を揃え直す）", g({ accept: ["返信"] }, ["2段:check"], true).kind === "own");
  t("③ 番の道・問題が無い → 見きれない（通す）", g({ accept: ["返信"] }, []).kind === "unknown" && g(null, ["返信"]).kind === "unknown");
  const cutOk = reuseCutCheckOf({ existingAt: at(3), row: row(), copyGoldAt: at(8) });
  const sipOk = reuseSipCheckOf({ copy: null, prodRows: null, at: at(3), goldAt: at(8) });
  const v1 = reuseVerdictOf({ own: false, cut: cutOk, sip: sipOk, gold: a, goldGate: true });
  t("③ を入れた窓: 通さない他の作りの問題は断る（訳は③の字）", v1.refuse === REUSE_GOLD_JA && v1.whys.join() === REUSE_GOLD_JA);
  const v2 = reuseVerdictOf({ own: false, cut: cutOk, sip: sipOk, gold: a, goldGate: false });
  t("③ 今ある窓: 見るだけ（断らない・訳にも入れない）", v2.refuse === null && v2.whys.length === 0);
  t("③ を入れた窓でも自分の問題・決めが元の正解は断らない", reuseVerdictOf({ own: true, cut: cutOk, sip: sipOk, gold: a, goldGate: true }).refuse === null && reuseVerdictOf({ own: false, cut: cutOk, sip: sipOk, gold: d, goldGate: true }).refuse === null);
  t("③ を渡さない呼び方は今までと同じ（①②だけ）", reuseVerdictOf({ own: false, cut: cutOk, sip: sipOk }).refuse === null);
  // 当ての口: 同じ番の近くに「通さない他の作り（近い）」と「通す他の作り（遠い）」→ 遠い方を使い回す。通す物が無ければ新しく作る側
  const spec2 = [
    { id: "q600", conv: CONV, at: at(3), accept: ["返信"] },
    { id: "q601", conv: CONV, at: at(6), accept: ["2段:check"] },
  ];
  const items2 = [{ watchId: 7, conv: CONV, ats: [at(0), at(3)], intended: ["2段:check"] }];
  const byId = new Map(spec2.map((s) => [s.id, s]));
  const refuse = (it: (typeof items2)[number], s: { id: string }, own: boolean) => reuseVerdictOf({ own, cut: cutOk, sip: sipOk, gold: reuseGoldCheckOf({ own, spec: byId.get(s.id) ?? null, intended: it.intended }), goldGate: true }).refuse;
  const asg2 = assignExisting(items2, spec2, () => false, undefined, { refuse });
  t("③ 近い問題が通さなければ次に近い問題（通す物）を使い回す", asg2[0]?.id === "q601");
  const asg3 = assignExisting(items2, spec2.slice(0, 1), () => false, undefined, { refuse });
  t("③ 通す問題が無ければ新しく作る側（null）", asg3[0] === null);
  const asg4 = assignExisting(items2, spec2.slice(0, 1), () => false, undefined, { refuse: (it, s, own) => reuseVerdictOf({ own, cut: cutOk, sip: sipOk, gold: reuseGoldCheckOf({ own, spec: byId.get(s.id) ?? null, intended: it.intended }), goldGate: false }).refuse });
  t("③ 今ある窓は今までどおり近い問題を使い回す（並びが切れない）", asg4[0]?.id === "q600");
}
{
  const base = { own: false, whys: [] as string[], refused: false, cutKind: "aligned" as const, sipProdHas: false };
  const ev: ReuseEvent[] = [
    { ...base, index: 0, id: "q580", whys: [REUSE_GOLD_JA], refused: true, gold: { kind: "stale", decided: null, gate: true, turnKind: "miss" } },
    { ...base, index: 0, id: "q601", gold: { kind: "fits", decided: null, gate: true, turnKind: "miss" } },
    { ...base, index: 1, id: "q652", gold: { kind: "decided", decided: "decisions", gate: true, turnKind: "guard" } },
    { ...base, index: 2, id: "q666", gold: { kind: "decided", decided: "decisions", gate: true, turnKind: "miss" } },
    { ...base, index: 3, id: "q700", own: true, gold: { kind: "own", decided: null, gate: true, turnKind: "miss" } },
  ];
  const tl = tallyReuse(ev, [{ id: "q601" }, { id: "q652" }, { id: "q666" }, { id: "q700" }]);
  t("③ の数: 他の作りの候補 4（自分の問題は数えない）→ 通す1・決め2・通さない1＝断った1", tl.gold.gate === true && tl.gold.seen === 4 && tl.gold.fits === 1 && tl.gold.decided === 2 && tl.gold.stale === 1 && tl.gold.refused === 1 && tl.gold.watchOnly === 0 && tl.gold.decidedBy.decisions === 2);
  t("③ の数: 通さない id・守りの番の決めの正解（守りにならない候補）", tl.gold.staleIds.join() === "q580" && tl.gold.guardDecidedIds.join() === "q652");
  const lines = reuseGoldLines(tl.gold);
  t("③ の行: 入れた窓は『この窓は入れる・断った』・守りの候補の行・会話の id を出さない", lines.length === 2 && lines[0].includes("この窓は入れる") && lines[0].includes("断った 1") && lines[0].includes(": q580") && lines[1].includes("q652") && lines.every((l) => !l.includes(CONV)));
  t("③ の行は reuseTallyLines の後ろに付く", reuseTallyLines(tl).slice(-2).join("\n") === lines.join("\n"));
  const watch = tallyReuse(ev.map((e) => ({ ...e, refused: false, whys: [], gold: e.gold ? { ...e.gold, gate: false } : null })), [null, null, null, null]);
  t("③ 今ある窓: 通さない物は見るだけに数える（断った 0）", watch.gold.gate === false && watch.gold.stale === 1 && watch.gold.refused === 0 && watch.gold.watchOnly === 1 && reuseGoldLines(watch.gold)[0].includes("見るだけ＝断らない 1"));
  t("③ を見ていない回は③の行を出さない", reuseGoldLines(tallyReuse([], []).gold).length === 0);
}

// ─── つながり（地図・台本・写しの行数が本当にコードにあるか） ───
{
  const build = readFileSync(join(ROOT, "scripts/realmiss-table-build.ts"), "utf8");
  t("台本が関所を assignExisting に渡している", build.includes("assignExisting(asgItems, spec,") && build.includes("{ refuse }") && build.includes("reuseCutCheckOf(") && build.includes("reuseSipCheckOf("));
  // ③: 窓の印は当てる前に読む（表のファイルを読むのは1回）・自分の問題（別の番の物も）は見ない・③を入れた窓に印を書く
  t("台本の③: 窓の印を当てる前に読み、新しい窓だけ入れる", build.includes("reuseGoldGateOf({ on: reuseGoldOn(), prevWindow: prevTable.windows?.[windowKey] })") && build.split("const prevTable =").length === 2 && build.indexOf("const prevTable =") < build.indexOf("assignExisting(asgItems, spec,"));
  t("台本の③: 判定に番の狙いの道を渡し、この作りの問題は見ない・印を窓に書く", build.includes("reuseGoldCheckOf({ own: own || isMine(specById.get(s.id)), spec: specTyped.get(s.id) ?? null, intended: reuseIntendedOf(meta) })") && build.includes("gold, goldGate })") && build.includes("...(goldGate ? { [REUSE_GOLD_WINDOW_FLAG]: true } : {})"));
  const g = TIME_SHIFT_BYPASS[0].guard;
  t("地図の関所が実在する", readFileSync(join(ROOT, g.file), "utf8").includes(`export function ${g.fn}(`) && readFileSync(join(ROOT, g.caller), "utf8").includes("reuseCheckOn()") && g.env === "REALMISS_REUSE_CHECK");
  const add = readFileSync(join(ROOT, "scripts/brain-exam-add.ts"), "utf8");
  const m = add.match(/sent_image_properties: \{[^}]*limit: (\d+)/);
  t("写しの資料の行数が brain-exam-add と同じ", !!m && Number(m[1]) === REUSE_SIP_LIMIT && add.includes("c.limit * 10"));
}

console.log(`realmiss-reuse-check: ${n} OK`);
