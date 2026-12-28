// 竹内さんの考えの当たりの物差し2本（scripts/lib/owner-model-metrics.ts・#1600）
// 実行: npx tsx scripts/lib/__tests__/owner-model-metrics.test.ts（全 PASS で exit 0）。値は全部作り物（本物の会話・問いの値は使わない）
import {
  rateSe, questionHitMetric, askedWithRecommendation, takeuchiTurnMetric, windowDiff, ownerModelLine, ownerModelRows, bothFromRow, ownerModelWindow,
  OWNER_MODEL_PDCA, type OwnerQRow, replyCompletionOf, replyCompletionLine, replyCompletionFrom, replyMatchDaysOf, replyCompletionGapOf, type TurnVerdict,
} from "../owner-model-metrics";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };

// ─── rateSe ───
const r1 = rateSe(11, 12);
ok("rateSe 11/12＝91.7%・±8.0", r1.rate === 91.7 && r1.se === 8 && r1.n === 12 && r1.hit === 11, r1);
ok("rateSe 0番は null", rateSe(0, 0).rate === null && rateSe(0, 0).se === null);
ok("rateSe 全部当たりは SE 0", rateSe(5, 5).rate === 100 && rateSe(5, 5).se === 0);

// ─── ① 問いの当たり ───
const W = ownerModelWindow("2026-12-23");
ok("窓は主の日の次の JST 0時で切る14日", W.toMs === Date.parse("2026-12-24T00:00:00+09:00") && W.toMs - W.fromMs === 14 * 86_400_000);
const at = "2026-12-20T03:00:00Z";
const P = "予想: 返信で答える｜軸: 段（stage）｜原則: 確かめてから（verify_first）｜自信: 高";
const Q = (o: Partial<OwnerQRow>): OwnerQRow => ({ status: "answered", answer: "返信で答える", answered_at: at, ai_verdict: P, owner_verdict: "当たり", recommended: "返信で答える", ...o });
const rows: OwnerQRow[] = [
  Q({}), Q({}), Q({ owner_verdict: "外れ:軸" }), Q({ owner_verdict: "はみ出し" }),
  Q({ recommended: null, options: [{ label: "返信で答える" }, { label: "AIX で送る" }] }), // おすすめなしの当たり
  Q({ recommended: null, options: [{ label: "返信で答える" }], owner_verdict: "外れ:原則" }), // おすすめなしの外れ
  Q({ recommended: null, options: [{ label: "返信で答える（おすすめ）" }] }), // 選択肢の印＝おすすめあり
  Q({ ai_verdict: `${P}（注: 前の答えから）` }), // 後ろの注も読む
  Q({ owner_verdict: null }), // 採点待ち
  Q({ owner_verdict: "あたり" }), // 4つ以外＝数えない
  Q({ ai_verdict: "返信だと思う" }), // 形が違う予想
  Q({ ai_verdict: null }), // 予想なし（数えない・unparsed にも入れない）
  Q({ answer: "  " }), // 答えが空＝答え済みでない
  Q({ status: "open" }),
  Q({ answered_at: "2026-12-01T00:00:00Z" }), // 窓の外
];
const qm = questionHitMetric(rows, W.fromMs, W.toMs);
ok("問い: 分母は4つの採点だけ（はみ出しも入れる）", qm.all.n === 8 && qm.all.hit === 5 && qm.all.rate === 62.5, qm.all);
ok("問い: 外れの分け", qm.all.miss.axis === 1 && qm.all.miss.principle === 1 && qm.all.outside === 1, qm.all);
ok("問い: おすすめあり／なし", qm.withRec.n === 6 && qm.withRec.hit === 4 && qm.noRec.n === 2 && qm.noRec.hit === 1 && qm.noRec.rate === 50, { w: qm.withRec, n: qm.noRec });
ok("問い: 採点待ち・形の違う予想・4つ以外", qm.pending === 1 && qm.unparsed === 1 && qm.badVerdict === 1, qm);
// 2026-12-28 統括役（#2009・KB 7349b51e）: 竹内さんが任せた問い（owner_verdict「任せた」）は分母に入れず、形の誤りにも数えない
{
  const qd = questionHitMetric([Q({ owner_verdict: "任せた" }), Q({ owner_verdict: "任せた", recommended: "" }), Q({})], W.fromMs, W.toMs);
  ok("任せた: 分母に入れない・形の誤りでもない・数は delegated に", qd.all.n === 1 && qd.badVerdict === 0 && qd.delegated === 2 && qd.pending === 0, qd);
  ok("任せた: 書く行の detail に delegated", (ownerModelRows("2026-12-28", qd, null)[0].detail as { delegated?: number }).delegated === 2);
}
// 12/28 13時台からの印はカタカナの「（オススメ）」＝recommended が空でも選択肢の印でおすすめありに数える。○×の決まった2つ（推奨）は見ない
ok("おすすめの見分け: カタカナの（オススメ）も", askedWithRecommendation({ recommended: "", options: [{ label: "はい（オススメ）" }, { label: "いいえ" }] }) && askedWithRecommendation({ recommended: null, options: ["作る（オススメ）", "作らない"] }));
ok("おすすめの見分け: 推奨の字だけ（○×の決まった2つ）はおすすめなし", !askedWithRecommendation({ recommended: null, options: ["○（推奨でよい）", "×（推奨と違う・ひとこと）"] }));
ok("おすすめの見分け", askedWithRecommendation({ recommended: "A" }) && askedWithRecommendation({ options: '["A（おすすめ）"]' }) && !askedWithRecommendation({ recommended: " ", options: [{ label: "A" }] }) && !askedWithRecommendation({}));

// ─── ② 竹内さんの番 ───
const cv = (i: number) => `${String(i).padStart(8, "a")}-0000-4000-8000-000000000000`;
const t0 = Date.parse("2026-12-18T01:00:00Z");
const iso = (i: number) => new Date(t0 + i * 3_600_000).toISOString();
// 一手（組の数え）は頭8字＋番の時刻の文字（+00:00 の形）・文（見張り）は会話の全部の id＋Z の形＝同じ時刻なら突き合う
const moves = [0, 1, 2, 3, 4, 5].map((i) => ({ conv: cv(i).slice(0, 8), at: iso(i).replace(".000Z", "+00:00"), hit: i !== 2 }));
const texts = [
  { conv: cv(0), at: iso(0), verdict: "same" }, { conv: cv(1), at: iso(1), verdict: "different" }, { conv: cv(2), at: iso(2), verdict: "same_meaning" },
  { conv: cv(3), at: iso(3), verdict: "na" }, { conv: cv(4), at: iso(4), verdict: null }, { conv: cv(9), at: iso(9), verdict: "partial" },
];
const tm = takeuchiTurnMetric(moves, texts);
ok("一手: 組の数えの番の全部", tm.move.n === 6 && tm.move.hit === 5, tm.move);
ok("文: na と未判定は分母に入れない・same／same_meaning が当たり", tm.text.n === 4 && tm.text.hit === 2 && tm.text.rate === 50, tm.text);
ok("両方: 両方で数えた番だけ（時刻の書き方が違っても同じ番）", tm.both.n === 3 && tm.both.hit === 1, tm.both);
ok("番がずれれば突き合わない", takeuchiTurnMetric([{ conv: cv(0).slice(0, 8), at: iso(0), hit: true }], [{ conv: cv(0), at: new Date(t0 + 1000).toISOString(), verdict: "same" }]).both.n === 0);

// ─── 前の窓との差 ───
const d1 = windowDiff(rateSe(5, 10), rateSe(18, 20));
ok("前の窓との差: 2×SE を超えて下がれば 🔴", d1.diff === -40 && d1.mark === "🔴", d1);
ok("前の窓との差: 2×SE の中なら印なし", windowDiff(rateSe(8, 10), rateSe(9, 10)).mark === "");
ok("前の窓との差: 2×SE を超えて上がれば 🟢", windowDiff(rateSe(19, 20), rateSe(5, 10)).mark === "🟢");
ok("前の窓が無ければ —", windowDiff(rateSe(5, 10), null).diff === null);

// ─── 朝の1行 ───
const line = ownerModelLine({ q: qm, qPrev: null, turn: tm, turnPrev: { both: rateSe(2, 3) } });
ok("朝の1行: PDCA の C（確かめ）を添える", OWNER_MODEL_PDCA.stage === "C" && line.startsWith("- 竹内さんの考えの当たり（C 確かめ・14日）: "), line);
ok("朝の1行: 問い・おすすめあり／なし・採点待ち", line.includes("問い 62.5%（8問・±17.1・採点待ち 1）") && line.includes("〔おすすめあり 66.7%（6）・なし 50%（2）〕"), line);
ok("朝の1行: 一手・文・両方と目標までの差", line.includes("一手 83.3%（6）・文 50%（4）・両方 33.3%（3番・±27.2）") && line.includes("目標90%まであと 56.7pt"), line);
ok("朝の1行: 前の14日との差（両方は前の行から・問いは前の窓が無ければ —）", line.includes("前の14日との差 問い —・両方 -33.4"), line);
ok("朝の1行: 組の数えが無ければ —", ownerModelLine({ q: qm, qPrev: qm, turn: null, turnPrev: null }).includes("竹内さんの番 —（組の数えが無い）"));
ok("朝の1行: 目標に届いた", ownerModelLine({ q: qm, qPrev: null, turn: { move: rateSe(10, 10), text: rateSe(10, 10), both: rateSe(10, 10) }, turnPrev: null }).includes("目標90%まで 届いた"));

// ─── quality_daily の行 ───
const qr = ownerModelRows("2026-12-23", qm, tm);
ok("行: 6本（問い3・竹内さんの番3）", qr.length === 6 && qr.map((r) => r.metric).join(",") === "owner_model:question_hit,owner_model:question_hit:with_rec,owner_model:question_hit:no_rec,owner_model:takeuchi_turn,owner_model:takeuchi_turn:move,owner_model:takeuchi_turn:text", qr.map((r) => r.metric));
ok("行: scope（問い all・番 takeuchi）と detail.pdca＝C・窓14", qr.slice(0, 3).every((r) => r.scope === "all") && qr.slice(3).every((r) => r.scope === "takeuchi") && qr.every((r) => r.detail.pdca === "C" && r.detail.window === 14));
ok("行: 本体の値は両方・n は両方の番", qr[3].value === tm.both.rate && qr[3].n === 3 && (qr[3].detail.move as { n: number }).n === 6);
ok("行: 組の数えが無ければ問いの3本だけ", ownerModelRows("2026-12-23", qm, null).length === 3);
const back = bothFromRow({ value: "33.3", n: 3, detail: qr[3].detail });
ok("前の行から両方を戻す（value は文字でも読む）", back?.both.rate === 33.3 && back.both.hit === 1 && back.both.se === 27.2, back);
ok("前の行が無い・0番は null", bothFromRow(null) === null && bothFromRow({ value: null, n: 0 }) === null);

// 返信の完成の目安（12/24 竹内さんの決め・28日・番の数で重みづけ・30番未満は判定しない）
{
  const days = (from: string, vals: Array<[number | null, number]>) => vals.map(([v, n], i) => ({ day: new Date(Date.parse(`${from}T00:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10), value: v, n }));
  // 12/24 の本番の形（日ごとの値と番・値は作り直した物）: 52番・重みづけ 71.1%
  const rows = days("2026-12-23", [[null, 0], [null, 0], [null, 0], [80, 5], [71.4, 7], [null, 0], [100, 4], [0, 1], [null, 0], [null, 0], [null, 0], [100, 2], [100, 1], [53.8, 13], [0, 1], [50, 2], [75, 4], [50, 2], [100, 1], [100, 1], [null, 0], [100, 1], [100, 2], [null, 0], [100, 4], [null, 0], [0, 1], [null, 0], [100, 9]]);
  const c = replyCompletionOf(rows, "2026-12-23");
  ok("完成: 28日（11/26〜12/23）・28日目より前（11/25 の9番）は入れない・番の数で重みづけ", c.from === "2026-11-26" && c.n === 52 && c.rate === 71.1 && c.state === "not_yet" && c.gapPt === 18.9 && c.days === 17, c);
  ok("完成: 標準誤差は合わせた番で（52番・71% ＝ ±6.3）", c.se === 6.3, c);
  const line = replyCompletionLine(c);
  ok("完成の1行: 形は頼みの通り・C 確かめ・あと何 pt", line.startsWith("- 返信の完成の目安: 竹内さんとの一致 直近4週間 71.1%（52番・±6.3）／目標90%｜C 確かめ: まだ（あと 18.9pt）") && line.includes("11-26〜12-23"), line);
  const thin = replyCompletionOf(days("2026-12-23", [[100, 10], [100, 19]]), "2026-12-23");
  ok("完成: 30番未満は番が少ない＝判定しない（100% でも届いたと言わない）", thin.state === "thin" && thin.n === 29 && replyCompletionLine(thin).includes("番が少ない（30番から判定・判定しない）"), thin);
  const done = replyCompletionOf(days("2026-12-23", [[95, 20], [90, 20]]), "2026-12-23");
  ok("完成: 40番で 92.5%＝目標に届いた", done.state === "reached" && done.rate === 92.5 && replyCompletionLine(done).includes("目標に届いた"), done);
  const dup = replyCompletionOf([{ day: "2026-12-23", value: 100, n: 40 }, { day: "2026-12-23", value: 0, n: 40 }], "2026-12-23");
  ok("完成: 同じ日の2行目は読まない（主の日は今の回の数を先に置く）・値が文字でも読む", dup.n === 40 && dup.rate === 100 && replyCompletionOf([{ day: "2026-12-23", value: "75", n: "40" }], "2026-12-23").rate === 75);
  ok("完成: 行が無い＝—・番が少ない", replyCompletionLine(replyCompletionOf([], "2026-12-23")).startsWith("- 返信の完成の目安: 竹内さんとの一致 直近4週間 —（0番）／目標90%｜C 確かめ: 番が少ない"));
  // 読む側（self-improve の .gte("day", from)）と数える側の初めの日が同じ（月をまたぐ・28日＝主の日を含めて28日）
  ok("完成: 窓の初めの日は主の日を含めて28日（月・年をまたいでも同じ線）", replyCompletionFrom("2026-12-23") === "2026-11-26" && replyCompletionFrom("2027-01-05") === "2026-12-09" && replyCompletionOf([], "2027-01-05").from === "2026-12-09");
}

// 2026-12-28 統括役（台帳 #1970・型 T5 × 返信）: 28日の一致は今の判定から数える・日ごとの行の足し算は差だけ見る
{
  const T = (at: string, verdict: string | null, conv = "c0000001-0000-0000-0000-000000000000"): TurnVerdict => ({ at, verdict, conv });
  // 日の切れ目は JST（UTC 15:00 で次の日）・na と判定の無い番は数えない・same_meaning は一致・試しの会話（YUMA）は外す
  const d1 = replyMatchDaysOf([
    T("2026-12-10T14:59:00Z", "same"), T("2026-12-10T15:00:00Z", "different"), T("2026-12-10T15:30:00Z", "same_meaning"),
    T("2026-12-10T16:00:00Z", "na"), T("2026-12-10T16:10:00Z", null), T("2026-12-10T16:20:00Z", "same", "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7"),
    T("こわれた時刻", "same"),
  ]);
  ok("今の判定: JST の日で分ける（12/10 23:59 は 12/10・12/11 0:00 は 12/11）・新しい日から", d1.map((r) => `${r.day}:${r.hit}/${r.n}`).join(",") === "2026-12-11:1/2,2026-12-10:1/1", d1);
  ok("今の判定: na・判定の無い番・試しの会話・壊れた時刻は数えない", d1.reduce((s, r) => s + r.n, 0) === 3, d1);
  // 本番の形（12/28 05時の読み）: 日ごとの行は 37/51＝72.5%・今の表は 37/54＝68.5%（11/29 の4番が従業員に直り、判定し直しで外れが3番・一致が4番増えた形）
  const snapRows = [
    { day: "2026-12-26", value: 50, n: 2 }, { day: "2026-12-12", value: 100, n: 2 }, { day: "2026-12-10", value: 50, n: 14 }, { day: "2026-12-06", value: 50, n: 2 },
    { day: "2026-11-29", value: 100, n: 4 }, { day: "2026-12-01", value: 80, n: 25 }, { day: "2026-12-02", value: 100, n: 2 },
  ];
  const snap = replyCompletionOf(snapRows, "2026-12-26");
  const turns: TurnVerdict[] = [];
  const add = (day: string, hit: number, miss: number) => { for (let i = 0; i < hit; i++) turns.push(T(`${day}T03:00:00Z`, i % 2 ? "same" : "same_meaning")); for (let i = 0; i < miss; i++) turns.push(T(`${day}T04:00:00Z`, i % 2 ? "partial" : "different")); };
  add("2026-12-26", 1, 1); add("2026-12-12", 2, 2); add("2026-12-10", 9, 7); add("2026-12-06", 2, 1); add("2026-12-01", 21, 6); add("2026-12-02", 2, 0);
  const nowDays = replyMatchDaysOf(turns);
  const now = replyCompletionOf(nowDays, "2026-12-26");
  ok("本番の形: 日ごとの行の足し算は 72.5%（37/51）", snap.rate === 72.5 && snap.n === 51 && snap.hit === 37, snap);
  ok("本番の形: 今の判定は 68.5%（37/54）＝後から付いた判定と直った書き手が入る", now.rate === 68.5 && now.n === 54 && now.hit === 37, now);
  const gap = replyCompletionGapOf(now, snap, nowDays, snapRows);
  ok("差: −4pt・番 +3・一致 ±0・数が違う日は窓の中の5日（11/29 は従業員に直って今は0番）", gap.gapPt === -4 && gap.nDiff === 3 && gap.hitDiff === 0 && gap.daysDiffer.join(",") === "2026-11-29,2026-12-01,2026-12-06,2026-12-10,2026-12-12", gap);
  const same = replyCompletionGapOf(snap, snap, [{ day: "2026-12-26", n: 2, hit: 1 }, { day: "2026-12-12", n: 2, hit: 2 }, { day: "2026-12-10", n: 14, hit: 7 }, { day: "2026-12-06", n: 2, hit: 1 }, { day: "2026-11-29", n: 4, hit: 4 }, { day: "2026-12-01", n: 25, hit: 20 }, { day: "2026-12-02", n: 2, hit: 2 }], snapRows);
  ok("差: 同じ数なら 0・数が違う日なし（読み直しが要らない日は赤にしない）", same.gapPt === 0 && same.nDiff === 0 && same.daysDiffer.length === 0, same);
  const outWin = replyCompletionGapOf(now, snap, [...nowDays, { day: "2026-10-01", n: 9, hit: 0 }], [...snapRows, { day: "2026-10-02", value: 0, n: 9 }]);
  ok("差: 窓の外（28日より前）の日は数が違っても数えない", outWin.daysDiffer.length === 5, outWin);
  // わざと壊す: 日ごとの行の足し算を今の数として使う（前の形）と、本番の形で今の判定の 68.5% にならない
  ok("壊れた形（前の形）を止める: 日ごとの行の足し算は今の判定と割れる", replyCompletionOf(snapRows, "2026-12-26").rate !== now.rate);
}

console.log(`owner-model-metrics: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
