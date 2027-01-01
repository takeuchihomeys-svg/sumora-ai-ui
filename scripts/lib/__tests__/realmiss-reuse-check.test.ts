// 2027-01-02 作業員W1（#2256 の子・統括役の決め #2254）: 本物の外れの表の使い回しの関所（scripts/lib/realmiss-reuse-check.ts）と assignExisting の断りの口
// 実行: npx tsx scripts/lib/__tests__/realmiss-reuse-check.test.ts（DB・LLM なし・入力は全部作り物）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  copyGoldAtOf, copyHasSipOf, REUSE_CUT_PREFIX, REUSE_SIP_JA, REUSE_SIP_LIMIT, reuseCandidateIdsOf, reuseCheckOn, reuseCutCheckOf, reuseSipCheckOf,
  reuseTallyLines, reuseVerdictOf, rowGoldAtOf, rowShiftMsgsOf, tallyReuse, type ReuseEvent, type SipProdRowLite,
} from "../realmiss-reuse-check";
import { assignExisting, type RealmissRow } from "../realmiss-table";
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

// ─── つながり（地図・台本・写しの行数が本当にコードにあるか） ───
{
  const build = readFileSync(join(ROOT, "scripts/realmiss-table-build.ts"), "utf8");
  t("台本が関所を assignExisting に渡している", build.includes("assignExisting(asgItems, spec,") && build.includes("{ refuse }") && build.includes("reuseCutCheckOf(") && build.includes("reuseSipCheckOf("));
  const g = TIME_SHIFT_BYPASS[0].guard;
  t("地図の関所が実在する", readFileSync(join(ROOT, g.file), "utf8").includes(`export function ${g.fn}(`) && readFileSync(join(ROOT, g.caller), "utf8").includes("reuseCheckOn()") && g.env === "REALMISS_REUSE_CHECK");
  const add = readFileSync(join(ROOT, "scripts/brain-exam-add.ts"), "utf8");
  const m = add.match(/sent_image_properties: \{[^}]*limit: (\d+)/);
  t("写しの資料の行数が brain-exam-add と同じ", !!m && Number(m[1]) === REUSE_SIP_LIMIT && add.includes("c.limit * 10"));
}

console.log(`realmiss-reuse-check: ${n} OK`);
