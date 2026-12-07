// app/lib/__tests__/uptake-desk.test.ts — 受け取られ方を AIX の統括へ事実の1行で（UPTAKE_TO_AIX_DESK・既定 off）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { uptakeToAixDeskOn, uptakeDeskLine } from "../uptake-desk";
import type { OurSendUptakeRow } from "../our-send-uptake";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

t("既定 off", uptakeToAixDeskOn({}) === false);
t("on で読む", uptakeToAixDeskOn({ UPTAKE_TO_AIX_DESK: "on" }) === true);
t("無ければ空", uptakeDeskLine(null) === "" && uptakeDeskLine([]) === "");

const rows: OurSendUptakeRow[] = [
  { part: "梅田のお部屋 8.2万円", kind: "property", uptake: "answered", hook: "hooked", degree: "strong", point: "家賃", cue: "いいですね" },
  { part: "ご入居はいつ頃", kind: "question", uptake: "passed", hook: null, degree: null, point: null, cue: null },
  { part: "内覧いかがですか", kind: "invite", uptake: "accepted", hook: null, degree: null, point: null, cue: null },
  { part: "別のお部屋", kind: "proposal", uptake: "answered", hook: "not_hooked", degree: null, point: "駅・場所", cue: null },
];
const ln = uptakeDeskLine(rows);
t("種類と受け取られ方", ln.includes("送った物件＝答えた・触れた") && ln.includes("聞いた事＝触れずに流した") && ln.includes("誘い（内覧・申込）＝了承した"), ln);
t("刺さった点と強さ", ln.includes("刺さった: 家賃・かなり"), ln);
t("刺さらなかった点", ln.includes("刺さらなかった: 駅・場所"), ln);
t("こちらの文の抜き出しは入れない", !ln.includes("梅田") && !ln.includes("8.2万") && !ln.includes("いいですね"), ln);
t("次の一手・ボタンの言葉を入れない", !/すべき|ボタン|AIX|物件確認|ピックアップ|オススメ|見積|次は/.test(ln), ln);
t("事実だけの見出し", ln.startsWith("直前のこちらの送信の受け取られ方（事実だけ）"), ln);
t("5つまで", uptakeDeskLine(Array.from({ length: 8 }, () => rows[1])).split("／").length === 5);

// 配線: AIX の統括の前で取り出す（同じ値）・段階で読む時だけ印
const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
const iDecl = src.indexOf("const uptakeParsed: OurSendUptakeRow[] | null = BRAIN_OUR_SEND_UPTAKE_ON");
const iDesk = src.indexOf("let aixDesk: NonNullable<SuggestedAixMeta>");
t("取り出しは AIX の統括の前・1か所", iDecl > 0 && iDecl < iDesk && src.indexOf("const uptakeParsed", iDecl + 10) < 0, { iDecl, iDesk });
t("印はスイッチが on の時だけ", /if \(ud\.uptakeToAixDeskOn\(\)\) \{ uptakeDeskLineNow = ud\.uptakeDeskLine\(uptakeParsed\); if \(uptakeDeskLineNow\) materialMarks\.uptake_desk/.test(src));
t("状況のまとめに入る", src.includes('brought.join("・")}` : "", uptakeDeskLineNow].filter(Boolean).join("／")'));

console.log(`uptake-desk: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
