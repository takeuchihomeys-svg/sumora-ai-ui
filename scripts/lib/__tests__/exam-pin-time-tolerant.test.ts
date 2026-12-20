// 相対の時刻のずれだけの要求を同じとみる（scripts/lib/exam-pin-time-tolerant.ts）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/exam-pin-time-tolerant.test.ts（全 PASS で exit 0）
// 例の文は 12/09 の下見で最初に違った所の実物（録音の本文の一節・お客様の情報を含まない所）
import { pinTimeTolerantOn, splitRelTimes, sameExceptRelTime } from "../exam-pin-time-tolerant";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

ok("スイッチは既定 off・on で始める", !pinTimeTolerantOn({}) && pinTimeTolerantOn({ EXAM_PIN_TIME_TOLERANT: "on" }));
ok("相対の時刻を抜く", splitRelTimes("最新:property_send[12-08 10:00・20分前] → 2回前:x[・39時間前]（3.7日経過）").toks.map((t) => `${t.v}${t.unit}${t.tail}`).join(",") === "20分前,39時間前,3.7日経過");
ok("日付・件数・％は抜かない", splitRelTimes("30番のうち 53% が・6件・91日").toks.length === 0);

const timing = (x: string) => `【⏱ 送信と返信のバランス】\n- 直前にこちらが送ったのは【物件オススメ】で、お客様はまだ返していない（${x}経過）\n  実測(180日・386通): 最終的に返信あり 72.8%`;
ok("実物: 3.7日経過→3.8日経過 は同じとみる", sameExceptRelTime(timing("3.7日"), timing("3.8日")));
ok("実物: 16.7時間経過→16.9時間経過 は同じとみる（5%以内）", sameExceptRelTime(timing("16.7時間"), timing("16.9時間")));
ok("3.2日経過→3.7日経過 は違う（0.5日は1刻みを越える）", !sameExceptRelTime(timing("3.2日"), timing("3.7日")));
const aix = (a: number, b: number) => `【直近AIXアクション（新→旧順）】最新:property_recommendation[<md> <hm>・${a}分前] → 2回前:property_send[<md> <hm>・${b}分前]`;
ok("実物: 12分前→11分前 は同じとみる", sameExceptRelTime(aix(12, 16), aix(11, 16)));
ok("2つとも1分ずれ も同じとみる", sameExceptRelTime(aix(12, 16), aix(11, 15)));
ok("3分ずれは違う", !sameExceptRelTime(aix(12, 16), aix(9, 16)));
ok("実物: 39時間前→40時間前 は同じとみる（1刻み）", sameExceptRelTime("ヒアリング締め)[・39時間前] → 3回前", "ヒアリング締め)[・40時間前] → 3回前"));
ok("26時間前→38時間前 は違う", !sameExceptRelTime("締め)[・26時間前]", "締め)[・38時間前]"));
ok("単位が違えば違う", !sameExceptRelTime("（59分前）", "（1時間前）"));
ok("時刻以外の字が違えば違う", !sameExceptRelTime(aix(12, 16) + "propose", aix(11, 16) + "promise_make"));
ok("時刻の個数が違えば違う", !sameExceptRelTime(aix(12, 16), aix(11, 16) + "・5分前"));
ok("全く同じは false（普通の一致で拾う）", !sameExceptRelTime(aix(12, 16), aix(12, 16)));
ok("時刻が無い違いは false", !sameExceptRelTime("押された27件中 同じ AIX 8件", "押された30件中 同じ AIX 10件"));
ok("前/経過の違いは違う", !sameExceptRelTime("（3分前）", "（3分経過）".replace("3", "4")));

console.log(`exam-pin-time-tolerant: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
