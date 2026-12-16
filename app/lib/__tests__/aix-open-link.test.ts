// 実行: npx tsx app/lib/__tests__/aix-open-link.test.ts
import { buildOpenAixHref, parseOpenAixLink } from "../aix-open-link";
let pass = 0, fail = 0;
const t = (name: string, c: boolean) => { if (c) pass++; else { fail++; console.log(`  ✗ ${name}`); } };
const id = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7";
const href = buildOpenAixHref(id, "property_check_result");
t("作れる", href === `/?conv=${id}&open_aix=property_check_result`);
t("読める（作った物を読み戻す）", JSON.stringify(parseOpenAixLink(href!.slice(1))) === JSON.stringify({ conv: id, aix: "property_check_result" }));
t("会話 id が無いと作らない", buildOpenAixHref(null, "property_check_result") === null && buildOpenAixHref("x", "property_check_result") === null);
t("知らない種類は開かない", parseOpenAixLink(`?conv=${id}&open_aix=property_send`) === null);
t("会話が無いと開かない", parseOpenAixLink(`?open_aix=property_check_result`) === null);
t("ほかの URL（ピックアップの handoff）は読まない", parseOpenAixLink(`?conv=${id}&aix=property_send&pickup=1`) === null);
console.log(`aix-open-link: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
