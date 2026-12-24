// 竹内さんの考えの当たりの物差し2本（scripts/lib/owner-model-metrics.ts・#1600）
// 実行: npx tsx scripts/lib/__tests__/owner-model-metrics.test.ts（全 PASS で exit 0）。値は全部作り物（本物の会話・問いの値は使わない）
import {
  rateSe, questionHitMetric, askedWithRecommendation, takeuchiTurnMetric, windowDiff, ownerModelLine, ownerModelRows, bothFromRow, ownerModelWindow,
  OWNER_MODEL_PDCA, type OwnerQRow,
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

console.log(`owner-model-metrics: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
