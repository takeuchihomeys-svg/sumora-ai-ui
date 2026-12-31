// 2026-12-29 作業員W2（台帳 #2037）: 費用の記録の見張り（scripts/lib/cost-record-watch.ts の純関数・scripts/cost-record-watch.ts の書く所と口）
// 実行: npx tsx scripts/lib/__tests__/cost-record-watch.test.ts
//   数は 12/29 の控え（10:07〜15:02 は 減り $0.77 ÷ 記録 $0.821＝0.94・15:32〜16:27 は 減り $1.24 ÷ 記録 $0.14）と、12/29 の試験の out.log の形（nmk1890-off: 新しく呼んだ 141回 $1.6490・
//   判定（DeepSeek 直・記録の外）: 37回 $0.0750＝route の exam_judge 37行で記録の中・関所の「＝上限を見ない」）を作り物の文字にした物（会話・名前は入れない）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  balanceReadingOf, balanceReadingOfLine, prevReadingOf, recordWindowOf, balanceWindowOf, examLogCostOf, examRoutesOf, runVerdictOf, costWatchLineOf, costWatchSummaryLineOf,
  examLogRoutesOf, examRunRoutesOf, RUN_ROUTES_PER_READ,
  stopLineStateOf, providerAutoRowOfLine, providerAutoVerdictOf, isOtherReasonHold, STOP_LINE_NULL_RED_RUNS,
  BALANCE_RATIO_LOW, BALANCE_RATIO_HIGH, BALANCE_MIN_DROP_USD, BALANCE_LAG_MIN, RUN_RATIO_LOW, RUN_RATIO_HIGH, RUN_MIN_USD, CAP_STOP_FLOOR, COST_WATCH_STALE_HOURS,
  COST_WATCH_DIR, COST_WATCH_BALANCE_FILE, COST_WATCH_SUMMARY_FILE, type BalanceReading, type ExamLogCost, type ProviderAutoRow,
} from "../cost-record-watch";
import { planExamProvider, type ProviderPlanLine } from "../exam-openai-spare";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const R = (at: string, usd: number | null, status = 200): BalanceReading => ({ at, status, usd });
const C = (o: Partial<ExamLogCost>): ExamLogCost => ({ toolUsd: 0, toolCalls: 0, sessions: 1, capStops: [], noCapCheck: false, ...o });

{ // 線の数は統括役の決めのまま（0.9〜1.1・0.95〜1.05・上限の9割）
  t("線: 残高の窓 0.9〜1.1・試験の回 0.95〜1.05・上限で止まった回は記録が上限の9割以上", BALANCE_RATIO_LOW === 0.9 && BALANCE_RATIO_HIGH === 1.1 && RUN_RATIO_LOW === 0.95 && RUN_RATIO_HIGH === 1.05 && CAP_STOP_FLOOR === 0.9);
  t("線: 少ない窓 $0.3・反映の遅れ 20分・回の少ない額 $0.05・古い 30時間", BALANCE_MIN_DROP_USD === 0.3 && BALANCE_LAG_MIN === 20 && RUN_MIN_USD === 0.05 && COST_WATCH_STALE_HOURS === 30);
  t("置き場の名: cost-watch/ds-balance.jsonl・summary.json", COST_WATCH_DIR === "cost-watch" && COST_WATCH_BALANCE_FILE === "ds-balance.jsonl" && COST_WATCH_SUMMARY_FILE === "summary.json");
}
{ // ① 残高の口の答え → 控え
  const ok = balanceReadingOf("2026-12-29T01:07:13.186Z", 200, { is_available: true, balance_infos: [{ currency: "CNY", total_balance: "99.00" }, { currency: "USD", total_balance: "30.30", granted_balance: "0.00", topped_up_balance: "30.30" }] });
  t("口の答え: USD の total_balance を読む（CNY は使わない）", ok.usd === 30.3 && ok.status === 200 && ok.at === "2026-12-29T01:07:13.186Z", ok);
  t("口の答え: 数の形でも読む", balanceReadingOf("x", 200, { balance_infos: [{ currency: "USD", total_balance: 12.5 }] }).usd === 12.5);
  t("口の答え: USD が無い・200 以外・形が違う・数でない は読めない（null）", balanceReadingOf("x", 200, { balance_infos: [{ currency: "CNY", total_balance: "1" }] }).usd === null
    && balanceReadingOf("x", 401, { balance_infos: [{ currency: "USD", total_balance: "1" }] }).usd === null && balanceReadingOf("x", 200, null).usd === null
    && balanceReadingOf("x", 200, { balance_infos: {} }).usd === null && balanceReadingOf("x", 200, { balance_infos: [{ currency: "USD", total_balance: "abc" }] }).usd === null);
  t("口の答え: 読めない時も時刻と番号は残す", (() => { const r = balanceReadingOf("2026-12-29T00:00:00Z", 503, "x"); return r.at === "2026-12-29T00:00:00Z" && r.status === 503 && r.usd === null; })());
}
{ // ① 控えの1行（自分の形と 12/29 の手元の控えの形）
  const own = balanceReadingOfLine(JSON.stringify({ at: "2026-12-29T13:05:00.000Z", status: 200, usd: 28.29 }));
  t("控えの行: 自分の形（at・status・usd）", own?.usd === 28.29 && own.status === 200);
  t("控えの行: 自分の形の usd null は読めなかった控え", balanceReadingOfLine(JSON.stringify({ at: "2026-12-29T13:05:00.000Z", status: 0, usd: null }))?.usd === null);
  const old = balanceReadingOfLine('{"at":"2026-12-29T01:07:13.186Z","status":200,"available":true,"infos":[{"currency":"USD","total":"30.30","granted":"0.00","topped_up":"30.30"}]}');
  t("控えの行: 12/29 の手元の控えの形（infos[].total）も読む", old?.usd === 30.3 && old.at === "2026-12-29T01:07:13.186Z", old);
  t("控えの行: 手元の形で 200 以外は読めない", balanceReadingOfLine('{"at":"2026-12-29T01:07:13.186Z","status":500,"infos":[{"currency":"USD","total":"30.30"}]}')?.usd === null);
  t("控えの行: 壊れた行・時刻の無い行・時刻でない行・空の行・null・配列は捨てる（null）", ["{", "", '{"usd":1}', '{"at":"きのう","usd":1}', "null", "[]", "3"].every((l) => balanceReadingOfLine(l) === null));
}
{ // ① 前の控え・記録の窓
  const rs = [R("2026-12-29T01:00:00Z", 30), R("2026-12-29T02:00:00Z", null, 0), R("2026-12-29T03:00:00Z", 29.5), R("2026-12-29T05:00:00Z", 29)];
  t("前の控え: 今より前の読めた控えの一番新しい物（読めなかった控え・今より後は飛ばす）", prevReadingOf(rs, "2026-12-29T04:00:00Z")?.at === "2026-12-29T03:00:00Z" && prevReadingOf(rs, "2026-12-29T03:00:00Z")?.at === "2026-12-29T01:00:00Z");
  t("前の控え: 並びが逆でも一番新しい物", prevReadingOf([...rs].reverse(), "2026-12-29T06:00:00Z")?.at === "2026-12-29T05:00:00Z");
  t("前の控え: 無ければ null（初めて）", prevReadingOf([], "2026-12-29T06:00:00Z") === null && prevReadingOf([R("2026-12-29T02:00:00Z", null, 0)], "2026-12-29T06:00:00Z") === null);
  const w = recordWindowOf("2026-12-29T13:00:00.000Z", "2026-12-29T22:00:00.000Z");
  t("記録の窓: 両端を反映の遅れ 20分だけ前にずらす", w.from === "2026-12-29T12:40:00.000Z" && w.to === "2026-12-29T21:40:00.000Z", w);
  t("記録の窓: ずらしは渡せる（0 はずらさない）", recordWindowOf("2026-12-29T13:00:00.000Z", "2026-12-29T14:00:00.000Z", 0).from === "2026-12-29T13:00:00.000Z");
}
{ // ① 残高の窓の判定（分かれ道と線の上と下）
  const p = R("2026-12-29T01:07:00Z", 30.3), n = (usd: number | null) => R("2026-12-29T06:02:00Z", usd, usd == null ? 0 : 200);
  const day = balanceWindowOf(p, n(29.53), 0.821);
  t("12/29 10:07〜15:02 の形: 減り 0.77 ÷ 記録 0.821 = 0.94 → 合う（ok）", day.state === "ok" && day.drop === 0.77 && day.ratio === 0.94, day);
  const burst = balanceWindowOf(R("2026-12-29T06:32:00Z", 29.53), R("2026-12-29T07:27:00Z", 28.29), 0.14);
  t("12/29 15:32〜16:27 の形: 減り 1.24 ÷ 記録 0.14 → 赤（記録に無い減り）", burst.state === "red" && burst.drop === 1.24 && (burst.ratio ?? 0) > 8, burst);
  t("分かれ道: 今の控えが読めない → unreadable（前があっても）", balanceWindowOf(p, n(null), 1).state === "unreadable");
  t("分かれ道: 前の控えが無い → first（比べない）", balanceWindowOf(null, n(29), 1).state === "first" && balanceWindowOf(R("x", null, 0), n(29), 1).state === "first");
  t("分かれ道: 残高が増えた → topup（比べない・減りは負で残す）", (() => { const x = balanceWindowOf(p, n(40.3), 0.5); return x.state === "topup" && x.drop === -10 && x.ratio === null; })());
  t("分かれ道: 減りも記録も $0.3 未満 → small（赤にしない）", balanceWindowOf(p, n(30.1), 0.2).state === "small");
  t("分かれ道: 1円未満の揺れ（-0.004）は入金にしない", balanceWindowOf(R("a", 30.304), R("b", 30.308), 0).state === "small");
  t("分かれ道: 減りが少なくても記録が $0.3 以上なら比べる（記録だけ多い＝赤）", (() => { const x = balanceWindowOf(p, n(30.2), 0.5); return x.state === "red" && x.ratio === 0.2; })());
  t("分かれ道: 記録が少なくても減りが $0.3 以上なら比べる（記録 0 は比が出ない＝赤）", (() => { const x = balanceWindowOf(p, n(29.8), 0); return x.state === "red" && x.ratio === null; })());
  const at = (drop: number, rec: number) => balanceWindowOf(R("a", 10), R("b", Math.round((10 - drop) * 100) / 100), rec).state;
  t("線の上と下: 0.9 と 1.1 ちょうどは ok・0.89 と 1.11 は赤", at(0.9, 1) === "ok" && at(1.1, 1) === "ok" && at(0.89, 1) === "red" && at(1.11, 1) === "red" && at(1, 1) === "ok");
  t("窓の端は前と今の控えの時刻・記録の額は3桁で残す", day.from === "2026-12-29T01:07:00Z" && day.to === "2026-12-29T06:02:00Z" && balanceWindowOf(null, n(29), 1).from === null && balanceWindowOf(p, n(29), 1.23456).recordUsd === 1.235);
}
{ // ②③ 試験の out.log の字
  const log = [
    "試験の送り先（OpenAI の余り・KB a92080dd・数えるだけ）: 名指しの OpenAI の回・関所が数えていない（昼（JST 9〜22時）は余りを数えない）＝上限を見ない→ そのまま",
    "=== この回の API（試験の道具の数え・record）===", "  新しく呼んだ   141回 $1.6490", "  名札ごと（呼んだ/再生/止めた）: brain_full 1/0",
    "=== llm_usage_logs（route=script:brain-exam-nmk1890-off・この回）: 137行 ===", "  Claude 0回 $0.0000／DeepSeek・Jev 等 137回 $1.6490／止めた 0回",
    "判定（DeepSeek 直・記録の外）: 37回 $0.0750（入力のキャッシュ 9%＝当たり 36992・外れ 381256トークン・並び as-is）",
  ].join("\n");
  const c = examLogCostOf(log);
  t("out.log: 新しく呼んだ の回数と額・上限を見ない", c.sessions === 1 && c.toolCalls === 141 && c.toolUsd === 1.649 && c.noCapCheck && c.capStops.length === 0, c);
  t("out.log: 判定の行（…記録の外）は足さない（判定は録音の層を通る＝新しく呼んだ の中・記録も route の行に入る）", examLogCostOf(log.replace("判定（DeepSeek 直・記録の外）: 37回 $0.0750", "判定（DeepSeek 直・記録の外）: 37回 $9.0000")).toolUsd === 1.649);
  // 2026-12-29 作業員W2（#2037・統括役 12/29 19時台「字と注釈だけ・数え方は変えない」）: brain-exam.ts の字を「記録の中＝route の exam_judge の行・新しく呼んだ の内数」に直した。
  //   古い out.log（12/29 まで）は古い字のまま＝新しい字の行も古い字の行も、判定の額を足さない（判定の行の額を大きくしても道具の数えは同じ）
  const newJudge = "判定（DeepSeek 直・記録の中＝route の exam_judge の行・新しく呼んだ の内数）: 37回 $9.0000（入力のキャッシュ 9%＝当たり 36992・外れ 381256トークン・並び as-is）";
  t("out.log: 新しい字の判定の行も足さない（古い字の行と同じ数え）", examLogCostOf(log.replace(/^判定（DeepSeek 直・記録の外）.*$/m, newJudge)).toolUsd === 1.649 && examLogCostOf(log.replace(/^判定（DeepSeek 直・記録の外）.*$/m, newJudge)).toolCalls === 141);
  { const be = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
    const line = be.split(/\r?\n/).find((l) => l.includes("console.log(`判定（DeepSeek 直・")) ?? "";
    t("自己点検: brain-exam.ts の判定の行は既定で「記録の中」・EXAM_JUDGE_USAGE_LOG=off の時だけ「記録の外」（同じ env の読みで判定の記録を止める所と合う）",
      line.includes("記録の中＝route の exam_judge の行・新しく呼んだ の内数") && line.includes("記録の外（EXAM_JUDGE_USAGE_LOG=off）")
      && line.includes(`(process.env.EXAM_JUDGE_USAGE_LOG ?? "").trim().toLowerCase() !== "off" ?`)
      && be.includes(`dbOn: (process.env.EXAM_JUDGE_USAGE_LOG ?? "").trim().toLowerCase() !== "off"`), line.slice(0, 160));
    t("自己点検: brain-exam.ts に「記録の外なので」の古い注釈が残っていない（字だけ直して注釈が食い違う形を止める）", !be.includes("記録の外なので"));
  }
  const two = examLogCostOf("  新しく呼んだ   1,204回 $12.3456\n…\n  新しく呼んだ   10回 $0.0500");
  t("out.log: 2つの回（選び・本番）は足す・3桁の区切りの , を読む", two.sessions === 2 && two.toolCalls === 1214 && two.toolUsd === 12.396 && !two.noCapCheck, two);
  const cap = examLogCostOf("  新しく呼んだ   90回 $1.5100\n⏹ 費用の上限 $1.50 に届いた（使った額 約 $1.512）→ 次の問題の前で止める（EXAM_MAX_USD）");
  t("out.log: 上限で止めた所（上限と使った額）", cap.capStops.length === 1 && cap.capStops[0].capUsd === 1.5 && cap.capStops[0].usedUsd === 1.512, cap.capStops);
  const none = examLogCostOf("Error: 落ちた\n=== llm_usage_logs（route=x・この回）: 0行 ===");
  t("out.log: 数えの行が無い回は sessions 0（0円の回と分ける）", none.sessions === 0 && none.toolUsd === 0 && !none.noCapCheck && none.capStops.length === 0);
  t("out.log: 「新しく呼んだ」の前の空白の数が違っても読む", examLogCostOf("新しく呼んだ 3回 $0.1000").toolCalls === 3);
}
{ // ② その回の記録の route（brain-exam.ts の setupLlmTest の名・60字で切る）
  const r = examRoutesOf("nmk1890-off");
  t("route: 本番・選び・判定の比べ・判定の合わせの4つ（script: の頭）", JSON.stringify(r) === JSON.stringify(["script:brain-exam-nmk1890-off", "script:brain-exam-sel-nmk1890-off", "script:brain-exam-jc-nmk1890-off", "script:brain-exam-jcal-nmk1890-off"]), r);
  const long = "x".repeat(70), lr = examRoutesOf(long);
  t("route: 名は script: を除いて 60字で切る（brain-exam.ts と同じ）", lr.every((x) => x.length === "script:".length + 60) && lr[0] === `script:brain-exam-${"x".repeat(49)}` && lr[1] === `script:brain-exam-sel-${"x".repeat(45)}`, lr);
  const src = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
  t("自己点検: brain-exam.ts の4つの名の作り方が今も同じ（名を変えたらここで止まる）", ["setupLlmTest(`brain-exam-${LABEL}`.slice(0, 60))", "setupLlmTest(`brain-exam-sel-${LABEL}`.slice(0, 60))", "setupLlmTest(`brain-exam-jc-${LABEL || \"judge-compare\"}`.slice(0, 60))", "setupLlmTest(`brain-exam-jcal-${LABEL || \"judge-calib\"}`.slice(0, 60))"].every((s) => src.includes(s)));
  t("自己点検: out.log の字（道具の数え・上限で止める・上限を見ない）が今の出力の文と合う", /新しく呼んだ   \$\{t\.real\}回 \$\$\{t\.realUsd\.toFixed\(4\)\}/.test(readFileSync(join(__dirname, "..", "llm-cassette.ts"), "utf8"))
    && src.includes("⏹ 費用の上限 $${MAX_USD.toFixed(2)} に届いた（使った額 約 $${spentUsdNow().toFixed(3)}）") && /＝上限を見ない/.test(readFileSync(join(__dirname, "..", "exam-openai-spare.ts"), "utf8")));
  t("自己点検: 判定は llm_usage_logs に1行ずつ書く（exam_judge・既定 on）＝記録の中（書かなくなったら足し方を考え直す）", /recordAltUsageChecked\(\{ model, action: sys\.includes\("下書きを採点"\) \? "exam_judge_draft" : "exam_judge"/.test(src) && /dbOn: \(process\.env\.EXAM_JUDGE_USAGE_LOG \?\? ""\)\.trim\(\)\.toLowerCase\(\) !== "off"/.test(src));
}
{ // 2027-01-01 作業員W2（#2202）: out.log の組の route（前を作る子・台本の子）も回の記録に数える
  // 12/31 の fin-aims-after-aix-too-1231 の out.log の形（字は作り物・route と数だけ）: 前の子の下見（0回）→ 前の子の実行（30回）→ 本番（10回）
  const head = (route: string) => `=== テスト「${route.slice(7)}」 最後の確かめ（本番と同じ組み合わせ・Claude を使う） ===\n  env=local:final-claude route=${route} 開始=2026-12-31T17:52:56.520Z`;
  const end = (route: string, calls: number, usd: string, rows: number) => `=== この回の API（試験の道具の数え・record）===\n  新しく呼んだ   ${calls}回 $${usd}\n  再生で済んだ   0回（呼んでいたら $0.0000）\n\n=== llm_usage_logs（route=${route}・この回）: ${rows}行 ===`;
  const P = "script:brain-exam-main-164b99a-ed35abd5f0-pmybv2x8m", K = "script:brain-exam-main-164b99a-ed35abd5f0-rmybv6akb", M = "script:brain-exam-fin-aims-after-aix-too-1231";
  const log = [head(P), end(P, 0, "0.0000", 0), "  main の作業ツリー … で「前」を回す: npx tsx … --label=main-164b99a-ed35abd5f0-rmybv6akb", head(K), end(K, 30, "0.5547", 26), head(M), end(M, 10, "0.1221", 13),
    `  前（main）を作る子 ${K}: Claude 11回 $0.2308（許した 0・漏れ 0）／DeepSeek 等 15回 $0.0931`].join("\n");
  t("組の route: 前の子の下見・前の子の実行・本番の3つ（出た順・重ねない）", JSON.stringify(examLogRoutesOf(log)) === JSON.stringify([P, K, M]), examLogRoutesOf(log));
  const rr = examRunRoutesOf("fin-aims-after-aix-too-1231", log);
  t("回の route: 名札の4つが先・組の子の2つを後ろに（本番の route は名札の側にあるので重ねない）", JSON.stringify(rr) === JSON.stringify([...examRoutesOf("fin-aims-after-aix-too-1231"), P, K]), rr);
  t("回の route: 道具の数え（新しく呼んだの和）は組の3つの和のまま", examLogCostOf(log).toolUsd === 0.677 && examLogCostOf(log).sessions === 3);
  t("組でない: 後ろに route の行が無い「新しく呼んだ」（落ちた）は足さない", JSON.stringify(examLogRoutesOf(`  新しく呼んだ   3回 $0.1000\n…\n${end(M, 1, "0.0100", 1)}`)) === JSON.stringify([M]));
  t("組でない: 前に「新しく呼んだ」が無い route の行（録音の層が無い・切られた子）は足さない（前にも後ろにも）",
    examLogRoutesOf(`${head(K)}\n=== llm_usage_logs（route=${K}・この回）: 26行 ===\n${end(M, 1, "0.0100", 1)}`).join() === M
    && examLogRoutesOf(`${end(M, 1, "0.0100", 1)}\n${head(K)}\n=== llm_usage_logs（route=${K}・この回）: 26行 ===`).join() === M);
  t("組でない: 「新しく呼んだ」が2つ続いて route の行が1つなら後ろの1つだけ（前の1つは組にならない）", examLogRoutesOf(`  新しく呼んだ   3回 $0.1000\n${end(K, 30, "0.5547", 26)}`).join() === K);
  t("組: 読めない回の route の行（数は分からない）も route は組にする", examLogRoutesOf(`  新しく呼んだ   3回 $0.1000\n=== llm_usage_logs（route=${K}・この回）: 読めない（x）＝数は分からない ===`).join() === K);
  t("組でない: 子の報告の1行（前（main）を作る子 script:…）は組に数えない（route の行だけ）", !examLogRoutesOf(`  新しく呼んだ   3回 $0.1000\n  前（main）を作る子 ${K}: Claude 11回`).length);
  t("組: 空・null は空", examLogRoutesOf("").length === 0 && examLogRoutesOf(null as unknown as string).length === 0);
  // 12/30〜12/31 の本物の数（道具の数え・記録は 01/01 朝に llm_usage_logs を route ごとに読んだ額・数だけ）
  const night = examRunRoutesOf("night-base-2026-12-30", [0, 1, 2, 3, 4].map((i) => `  新しく呼んだ   ${i}回 $0.1000\n=== llm_usage_logs（route=script:brain-exam-main-cead28b-f9ac86032e-r${i}・この回）: 1行 ===`).join("\n"));
  t("晩の基準（子だけの回）: 子の5本が全部入る（名札の記録は $0 だった）", night.length === 9 && night.slice(4).every((r) => r.startsWith("script:brain-exam-main-cead28b-")), night);
  const v1 = runVerdictOf("night-base-2026-12-30", "t", C({ toolUsd: 1.392, toolCalls: 503, sessions: 5 }), 1.391, { routes: 5, recordUsd: 1.391 });
  t("晩の基準: 子の記録を足すと 1.001 で ok・子の数と額を出す（記録の内数）", v1.state === "ok" && v1.ratio === 1.001 && v1.kidRoutes === 5 && v1.kidRecordUsd === 1.391, v1);
  const v0 = runVerdictOf("night-base-2026-12-30", "t", C({ toolUsd: 1.392, toolCalls: 503, sessions: 5 }), 0);
  t("晩の基準（前の数え）: 名札の記録だけだと $0 で比の出ない赤＝今朝の形", v0.state === "red" && v0.ratio === null && v0.kidRoutes === undefined, v0);
  const vk = runVerdictOf("fin-aims-after-aix-too-1231", "t", C({ toolUsd: 0.677, toolCalls: 40, sessions: 3 }), 0.419, { routes: 2, recordUsd: 0.324 });
  t("fin-aims: 子を足すと 7.141 → 1.616（まだ赤＝残りはバッチの半額の差・録音の側で直す）", vk.state === "red" && vk.ratio === 1.616 && vk.kidRoutes === 2, vk);
  t("子の無い回は子の欄を出さない（routes 0 も出さない）", runVerdictOf("a", null, C({ toolUsd: 1 }), 1, { routes: 0, recordUsd: 0 }).kidRoutes === undefined && runVerdictOf("a", null, C({ toolUsd: 1 }), 1).kidRecordUsd === undefined);
  // 台本: 記録は組の route で読む（名札の route だけで読まない）・多い時は分けて読む
  const code = readFileSync(join(__dirname, "..", "..", "cost-record-watch.ts"), "utf8");
  t("台本: ③ の記録は examRunRoutesOf(r.label, r.log) の route を RUN_ROUTES_PER_READ ずつ読む", /routes = examRunRoutesOf\(r\.label, r\.log\)/.test(code) && /i \+= RUN_ROUTES_PER_READ/.test(code) && /\.in\("route", part\)/.test(code) && RUN_ROUTES_PER_READ === 40);
  t("台本: 子の数は名札の route の外の行で数え、回の判定に渡す", /kids = \{ routes: routes\.length - own\.length, recordUsd: rows\.filter\(\(x\) => !own\.includes\(String\(x\.route \?\? ""\)\)\)/.test(code) && /runVerdictOf\(r\.label, r\.at, cost, recordUsd, kids\)/.test(code));
  t("自己点検: 組の2行の字が今の出力の文と合う（llm-test-harness の usageHeadOf）", /=== llm_usage_logs（route=\$\{route\}・この回）/.test(readFileSync(join(__dirname, "..", "llm-test-harness.ts"), "utf8")));
}
{ // ②③ 回ごとの判定
  const v = runVerdictOf("nmk1890-off", "2026-12-29T04:50:51.825Z", C({ toolUsd: 1.649, toolCalls: 141 }), 1.649);
  t("回: 道具 $1.649 ÷ 記録 $1.649 = 1 → ok", v.state === "ok" && v.ratio === 1 && !v.earlyStop && v.capUsd === null, v);
  const at = (tool: number, rec: number) => runVerdictOf("a", null, C({ toolUsd: tool }), rec).state;
  t("線の上と下: 0.95 と 1.05 ちょうどは ok・0.949 と 1.051 は赤", at(0.95, 1) === "ok" && at(1.05, 1) === "ok" && at(0.949, 1) === "red" && at(1.051, 1) === "red");
  t("回: 記録 0 で道具の額がある → 比が出ない赤（記録に残らない呼び出し）", (() => { const x = runVerdictOf("a", null, C({ toolUsd: 0.5 }), 0); return x.state === "red" && x.ratio === null; })());
  t("回: 道具も記録も $0.05 未満は small（数えない）・片方が $0.05 以上なら比べる", at(0.01, 0.02) === "small" && at(0.01, 0.06) === "red" && at(0.049, 0.049) === "small");
  t("回: 数えの行が無い回は no_tool（道具の数えが 0 円と分ける）", runVerdictOf("a", null, C({ sessions: 0 }), 1).state === "no_tool");
  const capped = (rec: number, caps: number[]) => runVerdictOf("a", null, C({ toolUsd: rec, capStops: caps.map((x) => ({ capUsd: x, usedUsd: x })) }), rec);
  t("上限で止まった回: 記録が上限の9割より少ない → 早く止まった（ちょうど9割は早くない）", capped(1.2, [1.5]).earlyStop && !capped(1.35, [1.5]).earlyStop && !capped(1.5, [1.5]).earlyStop && capped(1.2, [1.5]).capUsd === 1.5);
  t("上限で止まった回: 止めた所が2つなら上限は足す（選びと本番）", capped(2.0, [1.5, 1.5]).capUsd === 3 && capped(2.0, [1.5, 1.5]).earlyStop && !capped(2.8, [1.5, 1.5]).earlyStop);
  t("上限を見ない回・時刻は回の判定にそのまま残す", (() => { const x = runVerdictOf("a", "t", C({ toolUsd: 1, noCapCheck: true }), 1); return x.noCapCheck && x.at === "t" && x.state === "ok"; })());
}
{ // ④ 試験の OpenAI の止める線（試験と同じ控えの1行の答え → 今の線・null の続き）
  t("線: 止める線が決まらないのが2回続いたら赤", STOP_LINE_NULL_RED_RUNS === 2);
  const eb = { openaiUsd: 393.456, allowanceUsd: 500, stopShare: 0.95 };
  const ok = stopLineStateOf(eb, 450, 3);
  t("止める線: 決まる → ok・使用と線は2桁・null の続きは 0 に戻す・線の下は送る", ok.state === "ok" && ok.openaiUsd === 393.46 && ok.stopAtUsd === 450 && ok.nullRun === 0 && !ok.stopping, ok);
  t("止める線: 使用が線ちょうど・線の上 → stopping（試験の OpenAI は送らない）", stopLineStateOf({ ...eb, openaiUsd: 450 }, 450, 0).stopping && stopLineStateOf({ ...eb, openaiUsd: 451 }, 450, 0).stopping && !stopLineStateOf({ ...eb, openaiUsd: 449.99 }, 450, 0).stopping);
  const n1 = stopLineStateOf(null, null, 0), n2 = stopLineStateOf(null, null, n1.nullRun);
  t("止める線: 控えが無い（examBudgetNow が null）→ null・続きの数は前＋1", n1.state === "null" && n1.nullRun === 1 && n2.nullRun === 2 && n1.stopAtUsd === null && !n1.stopping, [n1, n2]);
  t("止める線: 控えはあるが線が決まらない（枠が無い）→ null・使用は残す", (() => { const x = stopLineStateOf(eb, null, 1); return x.state === "null" && x.nullRun === 2 && x.openaiUsd === 393.46; })());
  t("止める線: 使用が数でない・線が数でない → null", stopLineStateOf({ ...eb, openaiUsd: Number.NaN }, 450, 0).state === "null" && stopLineStateOf(eb, Number.NaN, 0).state === "null");
  t("止める線: 前の続きの数が壊れている（NaN・負・小数）→ 0 と 1 として数える", stopLineStateOf(null, null, Number.NaN).nullRun === 1 && stopLineStateOf(null, null, -3).nullRun === 1 && stopLineStateOf(null, null, 1.7).nullRun === 2);
}
{ // ⑤ 関所の数え: provider-auto.jsonl の1行（本物の planExamProvider の答えから brain-exam と同じ形で作る）
  const base = { mode: "on" as const, manual: { brain: true, writer: false }, gate: { hold: false, why: null, nightLeftUsd: 3.44, perCallUsd: 0.051, skipped: false }, reps: 25, draftReps: 0, partner: "none" as const, resume: null, profileOk: { brain: true, writer: true }, skip: null };
  const lineOf = (i: Parameters<typeof planExamProvider>[0], label = "night-oa-x", at = "2026-12-29T13:21:00.000Z") => {
    const plan = planExamProvider(i), gate = i.gate;
    const row: ProviderPlanLine = { at, label, mode: i.mode, action: plan.action, apply: plan.apply, estUsd: plan.estUsd, nightLeftUsd: Math.round(gate.nightLeftUsd * 100) / 100, partner: i.partner, manual: i.manual.brain || i.manual.writer, roles: plan.roles, resume: i.resume ?? null, why: plan.why, extraLeftUsd: 0, capUsd: plan.capUsd, countUsd: plan.countUsd };
    return JSON.stringify(row);
  };
  const capped = providerAutoRowOfLine(lineOf({ ...base, capUsd: 3 }));
  t("12/28 の night-oa の形を今の数え（回の上限 $3）で: 見込み $6.38 でも数えた額 $3 ≤ 残り $3.44 → keep（止めない）", capped?.action === "keep" && capped.countUsd === 3 && capped.capUsd === 3 && capped.estUsd > 6 && capped.manual, capped);
  t("12/28 の night-oa の形: 止めない行は残りの内なのに止めたにしない", capped != null && !providerAutoVerdictOf(capped, 2.845).heldInBudget);
  const over = providerAutoRowOfLine(lineOf({ ...base, capUsd: null }))!;
  t("上限の無い名指しの回: 見込み $6.38 ＞ 残り $3.44 → 残りを越える止め（別の訳でない・本当に越える＝赤にしない）", over.action === "hold" && !isOtherReasonHold(over) && !providerAutoVerdictOf(over, 0).heldInBudget, over.why);
  const regress: ProviderAutoRow = { ...over, countUsd: 3 };
  t("戻り（数えた額 $3 なのに見込みで比べて止めた）→ 残りの内なのに止めた（赤）", providerAutoVerdictOf(regress, 0).heldInBudget);
  const gateOf = (why: string, left: number) => ({ hold: true, why, nightLeftUsd: left, perCallUsd: 0.051, skipped: false });
  const gateHold = providerAutoRowOfLine(lineOf({ ...base, capUsd: 3, gate: gateOf("今の使用 $451.00 が試験の線 $450.00 に届いた", 5) }))!;
  t("関所の止め（試験の線に届いた）は残りの内でも赤にしない（別の訳）", gateHold.action === "hold" && isOtherReasonHold(gateHold) && !providerAutoVerdictOf(gateHold, 0).heldInBudget && gateHold.countUsd! <= gateHold.leftUsd, gateHold.why);
  const gateHold2 = providerAutoRowOfLine(lineOf({ ...base, capUsd: 3, gate: gateOf("今夜の分 $9.50 が 今夜の残り $0.00 を越える", 5) }))!;
  t("関所の止めの訳に「今夜の残り … を越える」の字が入っても関所の止め（赤にしない）", gateHold2.action === "hold" && isOtherReasonHold(gateHold2) && !providerAutoVerdictOf(gateHold2, 0).heldInBudget, gateHold2.why);
  const resumeHold = providerAutoRowOfLine(lineOf({ ...base, capUsd: 3, resume: { brain: false, writer: true } }))!;
  t("同じ label の続きを別の送り先で回さない止めは赤にしない", resumeHold.action === "hold" && isOtherReasonHold(resumeHold) && !providerAutoVerdictOf(resumeHold, 0).heldInBudget && resumeHold.countUsd! <= resumeHold.leftUsd, resumeHold.why);
  const partnerOver = providerAutoRowOfLine(lineOf({ ...base, manual: { brain: false, writer: false }, partner: "openai", capUsd: null }))!;
  t("前の組が OpenAI で残りを越える止めも同じ線（名指しでなくても）", partnerOver.action === "hold" && !isOtherReasonHold(partnerOver) && !partnerOver.manual && providerAutoVerdictOf({ ...partnerOver, countUsd: 1 }, 0).heldInBudget, partnerOver.why);
  const partnerGate = providerAutoRowOfLine(lineOf({ ...base, manual: { brain: false, writer: false }, partner: "openai", capUsd: 1, gate: gateOf("余りの見込みが無い", 5) }))!;
  t("前の組が OpenAI で関所が回さない止めは赤にしない", partnerGate.action === "hold" && isOtherReasonHold(partnerGate) && !providerAutoVerdictOf(partnerGate, 0).heldInBudget && partnerGate.countUsd! <= partnerGate.leftUsd, partnerGate.why);
  const profileHold = providerAutoRowOfLine(lineOf({ ...base, manual: { brain: false, writer: false }, partner: "openai", capUsd: 1, profileOk: { brain: false, writer: true } }))!;
  t("使い方の表の版で止めた行は赤にしない", profileHold.action === "hold" && isOtherReasonHold(profileHold) && !providerAutoVerdictOf(profileHold, 0).heldInBudget && profileHold.countUsd! <= profileHold.leftUsd, profileHold.why);
  const unknownHold = (count: number) => providerAutoVerdictOf({ ...regress, why: "これから増える訳の分からない止め", countUsd: count, leftUsd: 3.44 }, 0).heldInBudget;
  t("訳の分からない止めは、残りの内なら赤・残りを越えていれば赤にしない", unknownHold(1) && !unknownHold(4));
  t("止めでない行（keep・to_openai）は残りの内でも赤にしない・別の訳の止めでもない", !providerAutoVerdictOf(capped!, 0).heldInBudget && !providerAutoVerdictOf({ ...regress, action: "to_openai" }, 0).heldInBudget && !isOtherReasonHold({ action: "keep", why: "関所の止め" }));
  t("竹内さんの足しの字（足しを使う）が入った止めも、残りの内なら赤", providerAutoVerdictOf({ ...regress, why: "名指しの OpenAI の回・見込み $3.00 が 今夜の残り $3.44（うち竹内さんの足し 07d4d82a $1.00・足しを使う） を越える（DeepSeek に替えると前との比べが壊れる）" }, 0).heldInBudget);
  const at = (count: number, left: number) => providerAutoVerdictOf({ ...regress, countUsd: count, leftUsd: left }, 0).heldInBudget;
  t("線の上と下: 数えた額が残りちょうどは内（赤）・1セント越えは外", at(3.44, 3.44) && !at(3.45, 3.44) && at(0.5, 3.44));
  const oldForm = providerAutoRowOfLine('{"at":"2026-12-28T19:21:39.000Z","label":"night-oa-2026-12-28","mode":"shadow","action":"hold","apply":false,"estUsd":6.3896,"nightLeftUsd":3.44,"partner":"none","manual":true,"roles":{"brain":true,"writer":false},"resume":null,"why":"名指しの OpenAI の回・見込み $6.39（答え 25・うち下書き 0・1回 $0.051） が 今夜の残り $3.44 を越える（DeepSeek に替えると前との比べが壊れる）","extraLeftUsd":0}')!;
  const ov = providerAutoVerdictOf(oldForm, 2.845);
  t("前の形（12/28 19:21Z の本物の行の形・countUsd が無い）: 見込みで数え、前の形の印・記録を並べる", oldForm.countUsd === null && oldForm.capUsd === null && ov.oldForm && ov.countUsd === 6.39 && ov.recordUsd === 2.845 && !ov.heldInBudget && !ov.apply, ov);
  const capOf = (cap: unknown) => providerAutoRowOfLine(JSON.stringify({ at: "2026-12-29T00:00:00Z", label: "a", action: "keep", estUsd: 1, nightLeftUsd: 1, capUsd: cap, countUsd: 1 }))?.capUsd;
  t("1行: 回の上限が 0・負・数でないは無い扱い（null）・記録が無い時は null", capOf(0) === null && capOf(-1) === null && capOf("3") === null && capOf(1.45) === 1.45 && providerAutoVerdictOf(over, null).recordUsd === null);
  t("1行: 壊れた行・null・配列・名札の無い行・空の名札・見込みの無い行・時刻でない行は捨てる（null）",
    ["{", "", "null", "[]", '{"at":"2026-12-29T00:00:00Z","action":"keep","estUsd":1,"nightLeftUsd":1}', '{"at":"2026-12-29T00:00:00Z","label":"","action":"keep","estUsd":1,"nightLeftUsd":1}',
      '{"at":"2026-12-29T00:00:00Z","label":"a","action":"keep","nightLeftUsd":1}', '{"at":"きのう","label":"a","action":"keep","estUsd":1,"nightLeftUsd":1}', '{"at":"2026-12-29T00:00:00Z","label":"a","estUsd":1,"nightLeftUsd":1}'].every((l) => providerAutoRowOfLine(l) === null));
  const src = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
  t("自己点検: brain-exam.ts の回の頭の1行が今も数えた額・回の上限・今夜の残り・名指しを書く（形を変えたらここで止まる）", src.includes("capUsd: plan.capUsd, countUsd: plan.countUsd") && src.includes("nightLeftUsd: Math.round(gate.nightLeftUsd * 100) / 100") && src.includes("manual: manual.brain || manual.writer") && src.includes('appendFileSync(join(dir, "provider-auto.jsonl")'));
  const alt = readFileSync(join(__dirname, "..", "..", "..", "app", "lib", "llm-alt-provider.ts"), "utf8");
  const body = alt.slice(alt.indexOf("async function examOpenaiStopWhy"), alt.indexOf("async function examOpenaiStopWhy") + 1400);
  t("自己点検: 試験の止める線は examBudgetNow（控えの1行）と openaiStopAtUsdFor(\"exam\") で決まる＝見張りと同じ読み", /examBudgetNow\(supabase, examRealNowMs\(\)\)/.test(body) && /openaiStopAtUsdFor\("exam", \{ allowanceUsd: eb\.allowanceUsd, stopShare: eb\.stopShare \}, process\.env\)/.test(body), body.slice(0, 200));
}
{ // 朝の1行
  const okB = balanceWindowOf(R("2026-12-28T13:05:00Z", 30), R("2026-12-28T22:10:00Z", 29), 1.02);
  const runOk = runVerdictOf("nmk1890-off", "t", C({ toolUsd: 1.649, toolCalls: 141, noCapCheck: true }), 1.649);
  const line = costWatchLineOf({ at: "2026-12-28T22:10:00Z", balance: okB, runs: [runOk] });
  t("朝の1行: 赤が無ければ頭に 🔴 が無い・窓の時刻は JST・線の数・回の数・上限を見ない", line.startsWith("- 費用の記録（#2037）: ") && !line.includes("🔴") && line.includes("$1 ÷ 記録 $1.02 = 0.98") && line.includes("12/28 22:05〜12/29 07:10") && line.includes("0.9〜1.1") && line.includes("試験の回 1: 道具÷記録 0.95〜1.05 の外 0") && line.includes("上限を見ない 1"), line);
  const redB = balanceWindowOf(R("2026-12-29T06:32:00Z", 29.53), R("2026-12-29T07:27:00Z", 28.29), 0.14);
  const l2 = costWatchLineOf({ at: "x", balance: redB, runs: [] });
  t("朝の1行: 残高の窓が赤 → 頭に 🔴・比の後にも 🔴", l2.startsWith("- 🔴 費用の記録（#2037）") && /= [\d.]+ 🔴（/.test(l2), l2);
  const redRun = runVerdictOf("frs-oa-x", "t", C({ toolUsd: 1.2, toolCalls: 9 }), 0.6);
  const l3 = costWatchLineOf({ at: "x", balance: okB, runs: [runOk, redRun] });
  t("朝の1行: 回が赤 → 頭に 🔴・名札と比を出す", l3.startsWith("- 🔴 ") && l3.includes("の外 1（frs-oa-x 2）"), l3);
  const early = runVerdictOf("vo2008-on", "t", C({ toolUsd: 0.4, toolCalls: 9, capStops: [{ capUsd: 1.5, usedUsd: 1.51 }] }), 0.4);
  const l4 = costWatchLineOf({ at: "x", balance: okB, runs: [early] });
  t("朝の1行: 上限で早く止まった → 頭に 🔴・記録と上限を出す", l4.startsWith("- 🔴 ") && l4.includes("早く止まった 1（vo2008-on 記録 $0.4／上限 $1.5）"), l4);
  t("朝の1行: 残高を読んでいない（--no-balance）・数えの行が無い回の数", (() => { const x = costWatchLineOf({ at: "x", balance: null, runs: [runVerdictOf("a", null, C({ sessions: 0 }), 0)] }); return x.includes("DeepSeek の残高: 読んでいない") && x.includes("試験の回 0") && x.includes("数えの行が無い 1") && !x.includes("🔴"); })());
  const st = (b: ReturnType<typeof balanceWindowOf>) => costWatchLineOf({ at: "x", balance: b, runs: [] });
  t("朝の1行: 初めて・読めない・入金・少ない は字で出し赤にしない", st(balanceWindowOf(null, R("2026-12-29T13:05:00Z", 28), 0)).includes("初めての控え") && st(balanceWindowOf(null, R("2026-12-29T13:05:00Z", null, 0), 0)).includes("残高を読めない")
    && st(balanceWindowOf(R("a", 10), R("b", 20), 0)).includes("入金があった窓") && st(balanceWindowOf(R("a", 10), R("b", 9.9), 0.05)).includes("少ない窓")
    && [balanceWindowOf(null, R("b", 28), 0), balanceWindowOf(R("a", 10), R("b", 20), 0), balanceWindowOf(R("a", 10), R("b", 9.9), 0.05)].every((b) => !st(b).includes("🔴")));
  t("朝の1行: 前の窓の比も出す（赤なら 🔴）", (() => { const x = costWatchLineOf({ at: "x", balance: okB, prevBalance: redB, runs: [] }); return /前の窓 [\d.]+🔴/.test(x) && !x.startsWith("- 🔴"); })());
  const many = ["a", "b", "c", "d", "e"].map((l) => runVerdictOf(l, "t", C({ toolUsd: 2, toolCalls: 1 }), 1));
  t("朝の1行: 赤の回が5つ以上なら4つまで名を出して「ほか」", (() => { const x = costWatchLineOf({ at: "x", balance: okB, runs: many }); return x.includes("の外 5（a 2・b 2・c 2・d 2 ほか）") && !x.includes("e 2"); })());
}
{ // 朝の1行: ④ 止める線・⑤ 関所の数え
  const okB = balanceWindowOf(R("2026-12-28T13:05:00Z", 30), R("2026-12-28T22:10:00Z", 29), 1.02);
  const L = (o: Partial<Parameters<typeof costWatchLineOf>[0]>) => costWatchLineOf({ at: "x", balance: okB, runs: [], ...o });
  t("朝の1行: ④⑤ を読まない回（undefined）は字を出さない（前の形の要約と同じ1行）", !L({}).includes("止める線") && !L({}).includes("関所の数え") && L({}) === costWatchLineOf({ at: "x", balance: okB, runs: [] }));
  const sOk = stopLineStateOf({ openaiUsd: 393.4, allowanceUsd: 500, stopShare: 0.95 }, 450, 0);
  t("朝の1行: 止める線が決まる → 線と使用（赤にしない）", L({ stopLine: sOk }).includes("｜試験の止める線 $450（OpenAI の使用 $393.4）") && !L({ stopLine: sOk }).includes("🔴"), L({ stopLine: sOk }));
  t("朝の1行: 線の上 → 試験の OpenAI は送らない（赤にしない＝線が効いている）", (() => { const x = L({ stopLine: stopLineStateOf({ openaiUsd: 451, allowanceUsd: 500, stopShare: 0.95 }, 450, 0) }); return x.includes("線の上＝試験の OpenAI は送らない") && !x.includes("🔴"); })());
  const s1 = stopLineStateOf(null, null, 0), s2 = stopLineStateOf(null, null, 1);
  t("朝の1行: 決まらない1回目は字だけ（赤にしない）・2回続けたら頭と後ろに 🔴", L({ stopLine: s1 }).includes("試験の止める線が決まらない") && L({ stopLine: s1 }).includes("1回続けて") && !L({ stopLine: s1 }).includes("🔴")
    && L({ stopLine: s2 }).startsWith("- 🔴 ") && L({ stopLine: s2 }).includes("2回続けて 🔴"), [L({ stopLine: s1 }), L({ stopLine: s2 })]);
  t("朝の1行: 要約の止める線が null（読めない）→ そう出す", L({ stopLine: null }).includes("｜試験の止める線: 読めない"));
  const row = (label: string, manual: boolean, count: number, cap: number | null, left: number, action = "keep", why = "", mode = "on"): ProviderAutoRow => ({ at: "2026-12-29T13:00:00Z", label, mode, action, apply: action !== "keep", manual, estUsd: 9, leftUsd: left, capUsd: cap, countUsd: count, why });
  const v1 = providerAutoVerdictOf(row("frs-oa-x", true, 1.45, 1.45, 3), 1.2), v2 = providerAutoVerdictOf(row("night-base", false, 2, null, 3), 1.243);
  const p1 = L({ providerAuto: [v2, v1] });
  t("朝の1行: 関所の数え → 名指しを先に・数えた額／回の上限（無い＝なし）／記録を並べる・赤にしない", p1.includes("｜関所の数え 2: 数えた額／回の上限／記録（frs-oa-x〈名指し〉 $1.45／$1.45／$1.2・night-base $2／なし／$1.243）・残りの内なのに止めた 0") && !p1.includes("🔴"), p1);
  const heldV = providerAutoVerdictOf(row("vo2008-on", true, 1.5, 1.5, 3.44, "hold", "名指しの OpenAI の回・見込み $4.00 が 今夜の残り $3.44 を越える（x）"), 0);
  const p2 = L({ providerAuto: [heldV] });
  t("朝の1行: 残りの内なのに止めた → 頭に 🔴・名札と数えた額と残り", heldV.heldInBudget && p2.startsWith("- 🔴 ") && p2.includes("残りの内なのに止めた 1 🔴（vo2008-on 数えた $1.5 ≤ 残り $3.44）"), p2);
  const heldS = providerAutoVerdictOf(row("vo2008-off", true, 1.5, 1.5, 3.44, "hold", "名指しの OpenAI の回・見込み $4.00 が 今夜の残り $3.44 を越える（x）", "shadow"), 0);
  t("朝の1行: 数えるだけの段の止め（止めたつもり）も赤・（数えるだけ）と出す", heldS.heldInBudget && heldS.mode === "shadow" && L({ providerAuto: [heldS] }).includes("（vo2008-off（数えるだけ） 数えた $1.5 ≤ 残り $3.44）"));
  t("1行: 段（mode）を読む・無い行は空", providerAutoRowOfLine('{"at":"2026-12-29T00:00:00Z","label":"a","mode":"shadow","action":"keep","estUsd":1,"nightLeftUsd":1}')?.mode === "shadow" && providerAutoRowOfLine('{"at":"2026-12-29T00:00:00Z","label":"a","action":"keep","estUsd":1,"nightLeftUsd":1}')?.mode === "");
  const many = ["a", "b", "c", "d"].map((l, i) => providerAutoVerdictOf(row(l, i === 3, 1, null, 3), null));
  const p3 = L({ providerAuto: many });
  t("朝の1行: 4行以上は3つまで（名指しを先に）と「ほか」・記録が無い回は -", p3.includes("（d〈名指し〉 $1／なし／-・a $1／なし／-・b $1／なし／- ほか）") && !p3.includes("c $1"), p3);
  const oldV = providerAutoVerdictOf({ ...row("night-oa-2026-12-28", true, 0, null, 3.44, "hold"), countUsd: null, estUsd: 6.3896 }, 2.845);
  t("朝の1行: 前の形の行の数を出す（赤にしない）", L({ providerAuto: [oldV] }).includes("・前の形（回の上限が行に無い）1") && !L({ providerAuto: [oldV] }).includes("🔴"));
  t("朝の1行: 関所の行が0 → 0 と出す", L({ providerAuto: [] }).includes("｜関所の数え 0: 数えた額／回の上限／記録・残りの内なのに止めた 0"));
}
{ // 朝の頁が読む1行（新しさ・形）
  const now = Date.parse("2026-12-30T07:30:00Z");
  t("頁の1行: 新しい → 数の時刻（JST）を後ろに", costWatchSummaryLineOf({ at: "2026-12-29T22:10:00Z", line: "- 費用の記録（#2037）: x" }, now) === "- 費用の記録（#2037）: x（12/30 07:10）");
  t("頁の1行: 30時間より古い → 🔴 古い・何時間前", /（🔴 古い: 12\/28 22:10 の数・33時間前）$/.test(costWatchSummaryLineOf({ at: "2026-12-28T13:10:00Z", line: "- x" }, Date.parse("2026-12-29T22:10:00Z"))));
  t("頁の1行: ちょうど30時間は古くない", !costWatchSummaryLineOf({ at: "2026-12-28T16:10:00Z", line: "- x" }, Date.parse("2026-12-29T22:10:00Z")).includes("古い"));
  t("頁の1行: 形が違う（line・at が無い・時刻でない・null）はそう出す", [null, {}, { line: "- x" }, { at: "2026-12-29T00:00:00Z" }, { at: "きのう", line: "- x" }, "x"].every((j) => costWatchSummaryLineOf(j, now).includes("形が違う")));
}
{ // 台本（scripts/cost-record-watch.ts）: 書くのは cost-watch/ の2つだけ・DB は読むだけ（線の下の日の確認事項の1行だけ書く・#2199）・鍵は env からで画面に出さない・残高の口は GET（lib の1つ）
  const src = readFileSync(join(__dirname, "..", "..", "cost-record-watch.ts"), "utf8").replace(/\r\n/g, "\n");
  const code = src.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  t("台本: DB に直に書かない（insert・upsert・update・delete・rpc が無い）", !/\.(insert|upsert|update|delete|rpc)\s*\(/.test(code));
  // 2027-01-01 作業員W2（#2199・統括役 01/01 7時台「🔴 が出た日に、竹内さんへの確認事項（owner_questions）に「DeepSeek の入金」の1行を作る。1日1行まで」）:
  //   DB に書くのはその1行だけ（型は scripts/lib/red-owner-ask.ts の writeRedOwnerAsk・前の日の行が開いている間は足さない・--no-ask で書かない）
  t("台本: DB に書くのは線の下の日の確認事項の1行だけ（writeRedOwnerAsk の1か所・見張り ds-topup・--no-ask で書かない）", (code.match(/writeRedOwnerAsk\(/g) ?? []).length === 1
    && /const row = NO_ASK \? null : dsTopupAskOf\(low, nowMs\);/.test(code) && /writeRedOwnerAsk\(sb as unknown as RedOwnerAskDb, row, DS_TOPUP_WATCH\)/.test(code));
  const writes = [...code.matchAll(/\b(writeFileSync|appendFileSync|renameSync|unlinkSync|rmSync|copyFileSync)\s*\(\s*([A-Za-z_]+)/g)].map((m) => `${m[1]}(${m[2]}`);
  t("台本: 書くのは控え（balP へ足す）と要約（sumP へ上書き）の2つだけ", JSON.stringify(writes.sort()) === JSON.stringify(["appendFileSync(balP", "writeFileSync(sumP"]), writes);
  t("台本: 置き場は <exam-cache>/cost-watch/ の2つのファイル", /const DIR = join\(examCacheRoot\(\), COST_WATCH_DIR\)/.test(code) && /balP = join\(DIR, COST_WATCH_BALANCE_FILE\), sumP = join\(DIR, COST_WATCH_SUMMARY_FILE\)/.test(code));
  // 2027-01-01 作業員W2（#2199・統括役 01/01 7時台「残高の口を読む作りは lib に1つだけ置き、係と cost-record-watch の両方がそれを使う」）: 鍵と口の点検は lib（ds-balance-read.ts）を見る
  const dsr = readFileSync(join(__dirname, "..", "ds-balance-read.ts"), "utf8").replace(/\r\n/g, "\n");
  const dsrCode = dsr.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  t("台本: 鍵は env の DEEPSEEK_API_KEY だけ（lib の口が読む・台本は env を渡すだけ）・画面に出す行に鍵の名が無い", !/DEEPSEEK_API_KEY/.test(code) && /readDsBalance\(\{ dir: DIR, env: process\.env \}\)/.test(code)
    && (dsrCode.match(/DEEPSEEK_API_KEY/g) ?? []).length === 1 && /\(o\.env \?\? process\.env\)\.DEEPSEEK_API_KEY/.test(dsrCode)
    && ![code, dsrCode].some((c) => c.split("\n").some((l) => /console\.(log|warn|error)/.test(l) && /\b(skey|key|Authorization|Bearer)\b/.test(l))));
  // 2026-12-30 統括役: 前の (s?key) を同じ意味の (skey|key) に（関所 regex-lost-backslash が s? を \s? の抜けと見て main e8f1521f8 で落ちた・意味は1字も変えない）
  t("台本: 残高の口は GET（method を書かない）・15秒で切る（lib の口・台本は fetch を持たない）", !/\bfetch\s*\(/.test(code)
    && /const res = await fetchImpl\(DS_BALANCE_URL, \{ headers: \{ Authorization: `Bearer \$\{key\}`, Accept: "application\/json" \}, signal: ac\.signal \}\);/.test(dsrCode)
    && /export const DS_BALANCE_URL = "https:\/\/api\.deepseek\.com\/user\/balance";/.test(dsrCode) && !/method\s*:/.test(dsrCode)
    && /export const DS_BALANCE_TIMEOUT_MS = 15_000;/.test(dsrCode) && /setTimeout\(\(\) => ac\.abort\(\), timeoutMs\)/.test(dsrCode));
  t("台本: 記録の窓は DeepSeek の行（model が deepseek で始まる）・混雑2倍の値段（altUsageUsd・記録の時刻）・判定の額を足さない", /\.ilike\("model", "deepseek%"\)/.test(code) && /recordUsd = rows\.reduce\(\(s, x\) => s \+ altUsageUsd\(x\), 0\)/.test(code) && /created_at, model,/.test(code) && /balanceWindowOf\(prev, now, recordUsd\)/.test(code));
  t("台本: 回の記録は route の4つで引き、Claude の行は Claude の値段", /\.in\("route", examRoutesOf\(r\.label\)\)/.test(code) && /claudePriceOf\(r\.model\) \? claudeUsageUsd\(r\) : altUsageUsd\(r\)/.test(code));
  // 2027-01-01（#2202）: 回の記録は route の列も読む（子の分を数える）＝型は UsageRow & { route }。数は今まで通り3つ
  t("台本: 頁は fetchAllRows で読む（1,000行で切れない・回・残高の窓・関所の名札の3つ）", (code.match(/fetchAllRows<UsageRow(?: & \{ route: string \| null \})?>\(/g) ?? []).length === 3);
  t("台本: 止める線は試験と同じ控えの1行（examBudgetNow・待ちは長め 15秒）と openaiStopAtUsdFor(\"exam\")・前の null の続きを要約から読む",
    /const eb = await examBudgetNow\(sb, nowMs, 15_000\)/.test(code) && /openaiStopAtUsdFor\("exam", \{ allowanceUsd: eb\.allowanceUsd, stopShare: eb\.stopShare \}, process\.env\)/.test(code)
    && /const prevNullRun = Number\(old\.stopLine\?\.nullRun \?\? 0\) \|\| 0;/.test(code) && /stopLineStateOf\(null, null, prevNullRun\)/.test(code));
  t("台本: 関所の行は SPARE_DIR の provider-auto.jsonl・--hours の内・下ごしらえと下見の名札（isAuxLegLabel）は外す",
    /const paP = join\(SPARE_DIR\(\), "provider-auto\.jsonl"\)/.test(code) && /Date\.parse\(x\.at\) >= sinceMs && !isAuxLegLabel\(x\.label\)/.test(code));
  t("台本: 関所の名札の記録は結果のある回（数えの行がある回）の記録を使い、無い名札だけ route で引く", /verdicts\.filter\(\(v\) => v\.state !== "no_tool"\)\.map\(\(v\) => \[v\.label, v\.recordUsd\]\)/.test(code) && /if \(rec === undefined\) \{/.test(code));
  t("台本: 要約に止める線と関所の数えと残高の線（low・ask・#2199）を書き、1行にも渡す", /costWatchLineOf\(\{ at, balance, prevBalance, runs: verdicts, stopLine, providerAuto, low, ask \}\)/.test(code)
    && /JSON\.stringify\(\{ at, line, balance, prevBalance, windows, runs: verdicts, stopLine, providerAuto, low: low \?\? null, ask \}/.test(code));
  t("台本: 終わりは process.exitCode（process.exit を呼ばない）", !/process\.exit\(/.test(code) && /process\.exitCode = 1/.test(code));
  t("台本: 会話・本文の列を読まない（llm_usage_logs の数の列だけ）", /const USAGE_COLS = "created_at, model, input_uncached, cache_read, cache_write, cache_write_5m, cache_write_1h, output_tokens, request_id"/.test(code) && !/select\("\*"\)/.test(code));
}
{ // 朝の頁（self-improve）の1行
  const si = readFileSync(join(__dirname, "..", "..", "self-improve.ts"), "utf8");
  t("朝の頁: cost-watch/summary.json を costWatchSummaryLineOf で読む・無い時は 🔴 の1行", /join\(examCacheRootTm\(\), "cost-watch", "summary\.json"\)/.test(si) && /costWatchSummaryLineOf\(cw, Date\.now\(\)\)/.test(si) && si.includes("- 🔴 費用の記録（#2037）: 見張りの数なし"));
}
console.log(`cost-record-watch: ${passed} OK / ${failed} NG`);
if (failed) process.exitCode = 1;
