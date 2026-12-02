// 実行: npx tsx app/lib/__tests__/lifeline-rule-v2.test.ts（決定論・LLM/DB なし）
// 2026-12-02 作業員A（竹内さんの決め 12/02 昼）: 返信の決まりのライフライン（LIFELINE_RULE_V2・読み込みの時に1回だけ決まる）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LIFELINE_RULE_1202, REAL_ESTATE_RULES } from "../line-reply-prompts";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
t("新しい文: 資料にあれば即答・無ければ約束を挟まず AIX【確認した（条件・交渉）→…ライフラインについて】", /資料に書いてあれば本文で即答/.test(LIFELINE_RULE_1202) && /確認の約束の返信を挟まず/.test(LIFELINE_RULE_1202) && /ライフラインについて】ですぐ送る/.test(LIFELINE_RULE_1202));
t("新しい文: 「資料に記載がなかったため」とは書かない・手続きの方法は案内しない・別途ご案内の約束は無い", /「資料に記載がなかったため」とは書かない/.test(LIFELINE_RULE_1202) && /返信では案内しない/.test(LIFELINE_RULE_1202) && !/別途ご案内させて頂きます！！/.test(LIFELINE_RULE_1202));
t("既定 off: 決まりのブロックは今まで通り（別途ご案内の文）", /別途ご案内させて頂きます！！/.test(REAL_ESTATE_RULES) && !REAL_ESTATE_RULES.includes(LIFELINE_RULE_1202));
const src = readFileSync(join(__dirname, "..", "line-reply-prompts.ts"), "utf8").replace(/\r\n/g, "\n");
t("読み込みの時に1回だけ決まる（会話ごとに切り替えない＝前置きのキャッシュを崩さない）", /const LIFELINE_RULE_V2 = \(\(\): boolean => \{/.test(src) && /const LIFELINE_RULE = LIFELINE_RULE_V2 \? LIFELINE_RULE_1202 : /.test(src));
console.log(`lifeline-rule-v2: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
