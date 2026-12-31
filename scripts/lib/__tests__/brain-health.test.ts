// scripts/lib/__tests__/brain-health.test.ts — 朝の1枚の「ブレインの健康」（#817・2026-11-27 作業員A）
//   実行: npx tsx scripts/lib/__tests__/brain-health.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { reachItems, shareItem, regressItems, rolloutItems, examCostItems, spendItems, countItem, brainHealthLines, brainHealthLedger, brainHealthLedgerOn, brainHealthLedgerClose, brainHealthCloseOn, HEALTH_CLOSE_MAX, type HealthItem } from "../brain-health";
import { EXAM_DEEPSEEK_DAILY_CAP_USD, EXAM_OPENAI_DAILY_CAP_USD } from "../exam-budget-canon";
import { AUTO_GAP_CLOSE_RE } from "../pattern-book"; // 2026-12-31 統括役（#2162）: done の文が4点の門の「点検が自分で閉じた印」に当たる
import { DROP_REASON_RE } from "../stall-detectors";
import type { ExamCostWindow } from "../../../app/lib/spend-daily";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };

// ① 届き（今朝の形: 試験の候補10本が全部「印なし」・前の晩は a-cpf 届かず 2/12・a-backplan 比べる 7/11）
const reach = reachItems([
  { sw: "BRAIN_CHECK_PROMISE_FLOW", verdict: "届かず", reached: 2, targets: 12, owner: "作業員A" },
  { sw: "APPLY_ROUTE_BACKPLAN", verdict: "比べる", reached: 7, targets: 11, owner: "作業員A" },
  { sw: "SECOND_APPEAL_COUNT_BY_SCENE", verdict: "印なし" },
]);
t("届き: 届かず＝悪い・比べる＝変わらない・印なし＝分からない", reach.map((x) => x.status).join() === "bad,ok,unknown" && /2\/12問/.test(reach[0].why));
t("割合: 数が少なければ分からない・線より下は悪い", shareItem({ label: "core:linkage", pct: 40, n: 85 }).status === "bad" && shareItem({ label: "x", pct: 90, n: 2 }).status === "unknown" && shareItem({ label: "y", pct: 70, n: 10 }).status === "ok");

// ② 効き（switch-regress-watch・rollout-watch の形）
const reg = regressItems([
  { name: "2026-11-15 の束（41本）", onDay: "2026-11-15", verdict: "unknown", metrics: [{ metric: "reply_match", scope: "all", verdict: "unknown", why: "番が少ない" }] },
  { name: "FOO_LINE", onDay: "2026-11-17", verdict: "down", metrics: [{ metric: "reply_match", scope: "all", verdict: "down", why: "前 80.0%（70番）→ 後 60.0%（70番）・20pt 下がった" }] },
], (n) => (n === "FOO_LINE" ? "作業員L" : "統括役"));
t("効き: 下がった＝悪い（持ち主つき）・番が少ない＝分からない", reg[1].status === "bad" && reg[1].owner === "作業員L" && reg[0].status === "unknown");
const ro = rolloutItems([{ name: "BRAIN_RAG_STATE_FILTER", action: "down", from: "all", to: "pct:50", why: "一致 on 60%・7pt 下がった" }, { name: "X", action: "thin", from: "pct:10", why: "数が足りない" }]);
t("効き: 夜の見張りが戻した＝悪い・数が足りない＝分からない", ro[0].status === "bad" && /all→pct:50/.test(ro[0].why) && ro[1].status === "unknown");

// ③ 費用
t("費用: 上限の内＝変わらない・悪化のあった本＝悪い", (() => { const c = examCostItems({ runs: 12, costUsd: 4.2, worseLabels: ["a-pick"] }); return c[0].status === "ok" && c[1].status === "bad" && /a-pick/.test(c[1].why); })());
t("費用（控えの差が無い時＝回の記録の和しか無い）: 2つの上限の和を超えた＝悪い・上限 $10 は超えたが OpenAI の余りを含む和＝分からない・試験が無い＝分からない", examCostItems({ runs: 30, costUsd: 25, worseLabels: [] })[0].status === "bad" && examCostItems({ runs: 30, costUsd: 12.5, worseLabels: [] })[0].status === "unknown" && examCostItems({ runs: 30, costUsd: 20, worseLabels: [] })[0].status === "unknown" && examCostItems({ runs: 30, costUsd: 10, worseLabels: [] })[0].status === "ok" && examCostItems({ runs: 0, costUsd: 0, worseLabels: [] })[0].status === "unknown");
t("費用: 特典を超える見込み＝悪い・特典の無い物は出さない", (() => { const s = spendItems([{ provider: "Claude", spendUsd: 150, forecastUsd: 230, creditUsd: 200, overCredit: true }, { provider: "DeepSeek", spendUsd: 3, forecastUsd: 5, creditUsd: 0 }]); return s.length === 1 && s[0].status === "bad"; })());

// ③ 費用 2026-12-31 作業員W2（#1625 ①②③・統括役 12/31 朝「朝の1枚の費用の悪い3つは数え方の割れ」）: 今朝の1枚の本物の数
//   回の記録（exam_runs の前の24時間）14本 $18.85＝昼の OpenAI の余りの試験（nmk1890s の組 $2.74・frs-oa $4.70）を含む。
//   控えの差は 〜12/30 23:00 DeepSeek $5.52・OpenAI $9.81・Claude $0／〜12/31 07:00 DeepSeek $8.68・OpenAI $2.77・Claude $0
const W31: ExamCostWindow[] = [
  { label: "〜12/30 23:00", deepseekUsd: 5.52, claudeUsd: 0, openaiUsd: 9.81, gap: false },
  { label: "〜12/31 07:00", deepseekUsd: 8.68, claudeUsd: 0, openaiUsd: 2.77, gap: false },
];
const ec31 = examCostItems({ runs: 14, costUsd: 18.85, worseLabels: [], split: W31 });
t("費用 12/31 朝の本物: 実の払い（DeepSeek＋Claude）$5.52・$8.68 も OpenAI の余り $9.81・$2.77 も1日の上限 $10 の内＝2行とも変わらない（前は回の記録 $18.85 で悪い）", ec31.length === 2 && ec31.map((x) => `${x.label}:${x.status}`).join() === "試験の費用:ok,試験の OpenAI の余り:ok"
  && /^実の払い（DeepSeek＋Claude・控えの差） 〜12\/30 23:00 \$5\.52・〜12\/31 07:00 \$8\.68・1日の上限 \$10／回の記録 14本 \$18\.85 は OpenAI の余りを含む照らし$/.test(ec31[0].why)
  && /^OpenAI の余り（控えの差・実の払いとは別に数える KB a92080dd） 〜12\/30 23:00 \$9\.81・〜12\/31 07:00 \$2\.77・1日の上限 \$10$/.test(ec31[1].why)
  && examCostItems({ runs: 14, costUsd: 18.85, worseLabels: [] })[0].status === "unknown");
t("費用: 上限は正本（exam-budget-canon の DeepSeek $10・OpenAI $10）・空き枠の行は実の払いの行に付く・上限を渡せば上限で決める", EXAM_DEEPSEEK_DAILY_CAP_USD === 10 && EXAM_OPENAI_DAILY_CAP_USD === 10
  && examCostItems({ runs: 3, costUsd: 1, worseLabels: [], split: W31, capacityLine: "- 今夜の空き枠 $4.2" })[0].why.endsWith("・今夜の空き枠 $4.2")
  && examCostItems({ runs: 3, costUsd: 1, worseLabels: [], split: W31, capUsd: 5 })[0].status === "bad"
  && examCostItems({ runs: 3, costUsd: 1, worseLabels: [], split: W31, openaiCapUsd: 9 })[1].status === "bad");
// 壊す試し（悪い入力・境の値）
const one = (w: Partial<ExamCostWindow>) => examCostItems({ runs: 5, costUsd: 3, worseLabels: [], split: [{ label: "〜1/1 23:00", deepseekUsd: 0, claudeUsd: 0, openaiUsd: 0, gap: false, ...w }] });
t("費用 壊す試し: 実の払いが $10 を超えた＝悪い（Claude も実の払いに入る）・ちょうど $10 は内", one({ deepseekUsd: 9.5, claudeUsd: 0.6 })[0].status === "bad" && /1日の上限 \$10 を超えた（KB d2c52b34）/.test(one({ deepseekUsd: 9.5, claudeUsd: 0.6 })[0].why) && one({ deepseekUsd: 9.5, claudeUsd: 0.6 })[1].status === "ok"
  && one({ deepseekUsd: 10 })[0].status === "ok" && one({ deepseekUsd: 10.01 })[0].status === "bad");
t("費用 壊す試し: OpenAI の余りが $10 を超えた＝余りの行だけ悪い（実の払いの行は変わらない・12/29 の控えの差 $12.28 の形）", (() => { const x = one({ deepseekUsd: 6.55, openaiUsd: 12.28 }); return x[0].status === "ok" && x[1].status === "bad" && x[1].label === "試験の OpenAI の余り" && /EXAM_OPENAI_NIGHT_CAP_USD/.test(x[1].next ?? ""); })());
t("費用 壊す試し: 控えが抜けた日を含む差で超えた＝1日分か分からない（抜けの無い窓が超えたら悪い）", one({ deepseekUsd: 12, gap: true })[0].status === "unknown" && /控えが抜けた日を含む差＝1日分か分からない/.test(one({ deepseekUsd: 12, gap: true })[0].why)
  && examCostItems({ runs: 5, costUsd: 3, worseLabels: [], split: [{ label: "a", deepseekUsd: 12, claudeUsd: 0, openaiUsd: 0, gap: true }, { label: "b", deepseekUsd: 10.5, claudeUsd: 0, openaiUsd: 0, gap: false }] })[0].status === "bad");
t("費用 壊す試し: 読めない窓（NaN・字）は使わない＝回の記録の和で決める・空の split も同じ・確かな悪化の行は split があっても足す", examCostItems({ runs: 14, costUsd: 18.85, worseLabels: [], split: [{ label: "x", deepseekUsd: Number.NaN, claudeUsd: 0, openaiUsd: 0 }] }).map((x) => x.status).join() === "unknown"
  && examCostItems({ runs: 14, costUsd: 18.85, worseLabels: [], split: [{ label: "y", deepseekUsd: "5" as unknown as number, claudeUsd: 0, openaiUsd: 0 }] }).length === 1
  && examCostItems({ runs: 14, costUsd: 18.85, worseLabels: [], split: [] }).length === 1 && examCostItems({ runs: 14, costUsd: 18.85, worseLabels: [], split: null })[0].status === "unknown"
  && examCostItems({ runs: 14, costUsd: 18.85, worseLabels: ["a-pick"], split: W31 }).map((x) => x.status).join() === "ok,ok,bad");
t("費用 12/31 朝の本物: Claude の月は直近3日の勢いの見込み $194.39（特典 $200 の内）で変わらない・区切りの平均の $278.39 は並べるだけ", (() => { const s = spendItems([{ provider: "Claude", spendUsd: 191.08, forecastUsd: 278.39, creditUsd: 200, overCredit: false, paceForecastUsd: 194.39, paceUsd: 0.34, paceDays: 3, localDefault: [] }]); return s.length === 1 && s[0].status === "ok" && s[0].why === "今月 191.08・直近3日の勢い（1日 0.34）なら区切りの終わり 194.39・区切りの平均の勢いなら 278.39（特典 200）"; })());
t("費用 壊す試し: 枠か区切りが手元の既定＝悪いと決めない（分からない・字で出す）・勢いが無い時は区切りの平均と書く", (() => {
  const loc = spendItems([{ provider: "OpenAI", spendUsd: 198.86, forecastUsd: 289.73, creditUsd: 100, overCredit: true, localDefault: ["枠", "区切り"] }]);
  const noPace = spendItems([{ provider: "Claude", spendUsd: 150, forecastUsd: 422.73, creditUsd: 200, overCredit: true, paceForecastUsd: null }]);
  return loc[0].status === "unknown" && /枠と区切りが手元の既定（控えの行に無い・特典 100）＝この枠では決めない/.test(loc[0].why) && loc[0].next == null
    && noPace[0].status === "bad" && /区切りの終わりの見込み 422\.73（区切りの平均の勢い・直近の勢いが無い）/.test(noPace[0].why);
})());
// 配線（2026-12-31 W2 #1625）: 朝の1枚（scripts/self-improve.ts）が控えの差の窓・直近の勢い・控えの行の枠を渡している（手で前の形に戻すと止まる・行の頭が // の注記は見ない）
const siCode = readFileSync(join(__dirname, "..", "..", "self-improve.ts"), "utf8").split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join("\n");
t("配線: 試験の費用に控えの差の窓（昨日と今朝の2つ）を渡す", siCode.includes("examCostSplit = sd.examWindowsOf([yd, todayPart])") && siCode.includes("capacityLine: nightCapLine, split: examCostSplit"));
t("配線: 月の悪いは creditOverOf（直近 PACE_DAYS 日の勢い）・案（BUDGET_FORECAST_ADVICE）も同じ見込み", siCode.includes("overCredit: sd.creditOverOf(c)") && siCode.includes("sd.avgDaily(past, p, sd.PACE_DAYS)") && siCode.includes("forecastUsd: c.paceForecastUsd ?? c.forecastUsd") && !siCode.includes("c.over || c.forecastUsd > c.creditUsd"));
t("配線: OpenAI の枠と区切りは控えの行（openaiAllowanceOf）・影の見積もりの窓と枠も同じ・手元の既定（bc.openaiAllowanceUsd・openaiWindowStart(bc）を読まない", siCode.includes("sd.openaiAllowanceOf(d, { creditUsd: bc.openaiCreditUsd, resetDay: bc.openaiResetDay })") && siCode.includes("creditUsd: oaAl.creditUsd, resetDay: oaAl.resetDay") && siCode.includes("openaiWindowStart({ openaiResetDay: oaAl.resetDay }, now)") && siCode.includes("allowanceUsd: oaAl.creditUsd") && !siCode.includes("bc.openaiAllowanceUsd") && !siCode.includes("openaiWindowStart(bc, now)"));

// ④⑤ 記録が無い間は分からない
const de = countItem({ area: "行き止まり", label: "地図の行き止まりの節", now: null, noRecordWhy: "本番の記録が無い（#804 は手元の json）" });
const ua = countItem({ area: "答え漏れ", label: "まだ答えていない事", now: 12, prev: 9, owner: "作業員A", noRecordWhy: "-", next: "答え漏れの番を読む" });
t("行き止まり: 記録が無ければ分からない・答え漏れ: 増えた＝悪い", de.status === "unknown" && ua.status === "bad" && /9→12/.test(ua.why));

// 束ねる
const all: HealthItem[] = [...reach, ...reg, ...ro, ...examCostItems({ runs: 12, costUsd: 4.2, worseLabels: [] }), de, ua];
const lines = brainHealthLines(all);
t("欄: 見出しに数・悪い所が先・持ち主つき", /悪い 4・変わらない 2・分からない 4/.test(lines[0]) && lines[1].startsWith("- 悪い｜効き｜FOO_LINE｜作業員L"));
t("欄: 変わらない・分からないは短く1行ずつ", lines.some((l) => l.startsWith("- 変わらない: ")) && lines.some((l) => l.startsWith("- 分からない（番が少ない・記録が無い）: ")) && lines.length === 1 + 4 + 2);
t("欄: 悪い所が無ければ「なし」", brainHealthLines([de])[1] === "- 悪い所: なし");

// 台帳
const led = brainHealthLedger(all, ["ブレインの健康: 届き: BRAIN_CHECK_PROMISE_FLOW"]);
t("台帳: 悪い所だけ・開いている題は重ねない・効きは先に", led.length === 3 && !led.some((r) => r.title.endsWith("BRAIN_CHECK_PROMISE_FLOW")) && led.find((r) => r.title.includes("FOO_LINE"))?.priority === 10);
t("台帳に積むのは既定 on（11/29 統括役の決め）・=off で止まる", brainHealthLedgerOn({}) && brainHealthLedgerOn({ BRAIN_HEALTH_LEDGER: "on" }) && !brainHealthLedgerOn({ BRAIN_HEALTH_LEDGER: "off" }));
// 閉じる（2026-12-31 統括役・#2162）: 12/31 の朝の実物の形（悪い4・変わらない6・分からない3＋）と開いた行の型
{
  const NOW = Date.parse("2026-12-31T00:00:00Z");
  const it = (area: HealthItem["area"], label: string, status: HealthItem["status"], why = "x"): HealthItem => ({ area, label, status, owner: "統括役", why });
  const items: HealthItem[] = [
    it("行き止まり", "地図の一番弱い節: viewing_scheduled", "bad", "一致 0%"), it("費用", "試験の費用", "bad"), it("費用", "Claude の月", "bad"), it("費用", "OpenAI の月", "bad"),
    it("効き", "2026-12-11 の束（2本）", "ok", "変わらない"), it("効き", "NEXT_PUBLIC_CHECK_ALT_ASSIST", "ok", "変わらない"), it("効き", "2026-12-06 の束（3本）", "ok"), it("効き", "NEXT_PUBLIC_AIX_IMAGE_LEDGER_PREFETCH", "ok"),
    it("届き", "連携の地図のつながり（core:linkage）", "ok"), it("行き止まり", "地図の申込への道が無い節（#804・#687）", "ok"),
    it("効き", "2026-11-15 の束（41本）", "unknown"), it("届き", "材料の目録と印の推定の食い違い", "unknown"), it("答え漏れ", "まだ答えていない事（#814）", "unknown"),
  ];
  const row = (id: number, title: string, made: string, origin: string | null = "found_gap") => ({ id, title: `ブレインの健康: ${title}`, created_at: made, origin });
  const open = [
    row(936, "行き止まり: 地図の一番弱い節: viewing_scheduled", "2026-12-03T00:00:00Z"),
    row(1065, "費用: 試験の費用", "2026-12-10T00:00:00Z"),
    row(1372, "効き: 2026-12-11 の束（2本）", "2026-12-13T00:00:00Z"),
    row(1373, "効き: NEXT_PUBLIC_CHECK_ALT_ASSIST", "2026-12-13T00:00:00Z"),
    row(921, "行き止まり: 地図の一番弱い節: 分:brought_property > brought_vacancy", "2026-12-02T00:00:00Z"),
    row(2053, "行き止まり: 地図の一番弱い節: hearing > （状態なし）", "2026-12-29T00:00:00Z"),
    row(913, "届き: ACK_PICKUP_AIX_PATH（a-bo-ackpick-r3-1201-p1）", "2026-12-02T00:00:00Z"),
    row(919, "費用: 試験の確かな悪化", "2026-12-02T00:00:00Z"),
    row(5001, "届き: NEW_SW（w-1230）", "2026-12-29T00:00:00Z"),
    row(5002, "効き: 2026-11-15 の束（41本）", "2026-12-01T00:00:00Z"),
    row(5003, "費用: 試験の確かな悪化", "2026-12-01T00:00:00Z", "owner_request"),
  ];
  const cs = brainHealthLedgerClose(items, open, NOW);
  const by = new Map(cs.map((c) => [c.id, c]));
  t("閉じる: 今朝も悪い行は残す（一番弱い節・試験の費用）", !by.has(936) && !by.has(1065));
  t("閉じる: 今朝悪くない行は done（効きの束・名前）", by.get(1372)?.stage === "done" && by.get(1373)?.stage === "done");
  t("閉じる: 一番弱い節が変わった行は dropped・今の節の名を書く（2日前の行でも）", by.get(921)?.stage === "dropped" && /viewing_scheduled/.test(by.get(921)?.why ?? "") && by.get(2053)?.stage === "dropped");
  t("閉じる: 点検に出ない届きの行（7日以上前）は dropped・前の晩しか見ない訳", by.get(913)?.stage === "dropped" && /前の晩/.test(by.get(913)?.why ?? ""));
  t("閉じる: 点検の項目から外れた行（7日以上前）は dropped", by.get(919)?.stage === "dropped" && /項目が無い/.test(by.get(919)?.why ?? ""));
  t("閉じる: 7日より新しい行・分からない行・竹内さんの頼みの行は残す", !by.has(5001) && !by.has(5002) && !by.has(5003));
  t("閉じる: 閉じるのは6本ちょうど・どれも訳の文を持つ", cs.length === 6 && cs.every((c) => c.why.length > 8));
  t("閉じる: 項目が少ない朝（読みの失敗）は閉じない", brainHealthLedgerClose(items.slice(0, 5), open, NOW).length === 0);
  t("閉じる: 1朝の上限", brainHealthLedgerClose(items, Array.from({ length: 80 }, (_, i) => row(9000 + i, `届き: OLD_${i}（x）`, "2026-12-01T00:00:00Z")), NOW).length === HEALTH_CLOSE_MAX);
  t("閉じるのは既定 on・=off で止まる", brainHealthCloseOn({}) && !brainHealthCloseOn({ BRAIN_HEALTH_LEDGER_CLOSE: "off" }));
  // 配線（self-improve の --write）: 閉じてから足す・閉じた行は足す前の開いた題から外す・前の next_step の上に1行（消さない）・閉じた数を朝の1枚の欄に
  const src = readFileSync(join(__dirname, "..", "..", "self-improve.ts"), "utf8");
  const ci = src.indexOf("bh.brainHealthLedgerClose(items, openRows"), ai = src.indexOf("bh.brainHealthLedger(items, openRows.filter((x) => !closedIds.has(x.id))");
  t("配線: 閉じる→足すの順・閉じた行を外して足す", ci > 0 && ai > ci);
  t("配線: 「閉じた理由:」の1行を前の next_step の上に足す・開いた行だけを書き換える", src.includes("閉じた理由: ${c.why}") && src.includes("\\n${prev}") && src.includes('.eq("id", c.id).not("stage", "in", "(done,dropped)")'));
  t("配線: 閉じた数を健康の欄の終わりに入れる", src.includes("lines.splice(healthBlank, 0,"));
  // 4点の門（#1601）: 人が4点なしで閉じた行に数えない＝done の文は点検が自分で閉じた印。dropped の文は理由の無い dropped の点検に当たらない
  t("配線: done の文は「点検で緑に戻った（」＝4点の門の点検が自分で閉じた印", src.includes("点検で緑に戻った（${stamp}・朝の自己改善・#2162）: ${c.why}") && AUTO_GAP_CLOSE_RE.test("点検で緑に戻った（12/31 07:03・朝の自己改善・#2162）: 今朝の点検で悪くない（x）"));
  t("配線: dropped の文は理由の無い dropped の点検に当たらない（理由の字）", DROP_REASON_RE.test(`[12/31 07:03 朝の自己改善] 閉じた理由: ${by.get(913)?.why ?? ""}（#2162・作った点検が自分で閉じる）`) && !AUTO_GAP_CLOSE_RE.test(`閉じた理由: ${by.get(913)?.why ?? ""}`));
}
console.log(`brain-health: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
