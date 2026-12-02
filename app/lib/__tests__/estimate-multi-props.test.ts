// 実行: npx tsx app/lib/__tests__/estimate-multi-props.test.ts（決定論・LLM/DB なし・名前と文は作った物）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { estimateMultiPropsOf, mergeMultiFirst, deixisCount, estimateMultiPropsOn, currentPropertiesWithMulti } from "../estimate-multi-props";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const T = Date.parse("2026-10-12T07:22:00+09:00");
const at = (min: number) => new Date(T - min * 60_000).toISOString();
const sent = [
  { property_name: "サンプル前の家", room_no: "402", sent_at: at(60 * 24 * 3) },   // 3日前（まとまりの外）
  { property_name: "テスト北タワー", room_no: "704", sent_at: at(2) },
  { property_name: "テスト南ハイツ", room_no: "1006", sent_at: at(2) },
  { property_name: "テスト東テラス", room_no: "602", sent_at: at(1) },
];
t("既定 off", !estimateMultiPropsOn({}) && estimateMultiPropsOn({ ESTIMATE_MULTI_PROPS: "on" }));
t("「この3つ」の数", deixisCount("この3つ全部初期費用知りたいです") === 3 && deixisCount("こちらの二件の見積") === 2 && deixisCount("見積ください") === null);
// ① 指し示し（ad97cd40 の形）
const d = estimateMultiPropsOf({ turnText: "この3つ全部初期費用知りたいです！", turnAtMs: T, sent });
t("①「この3つ全部初期費用」→ 直前のまとまりの3件（前の物件は入らない）", !!d && d.why === "deixis" && eq(d.names, ["テスト北タワー 704", "テスト南ハイツ 1006", "テスト東テラス 602"]));
t("① 見積の問いでない指し示しは出さない", estimateMultiPropsOf({ turnText: "この3つ全部いいですね！", turnAtMs: T, sent }) === null);
t("① 60分より前のまとまりしか無い時は出さない", estimateMultiPropsOf({ turnText: "この2つの見積ください", turnAtMs: T + 3 * 3600_000, sent }) === null);
// ② 名前で2件（043502cc の形）
const n = estimateMultiPropsOf({ turnText: "テスト北タワー テスト東テラス の見積もいただくことは可能でしょうか", turnAtMs: T + 5 * 3600_000, sent });
t("② 名前で2件挙げた見積の問い → その2件", !!n && n.why === "named" && eq(n.names, ["テスト北タワー 704", "テスト東テラス 602"]));
t("② 名前が1件だけは出さない", estimateMultiPropsOf({ turnText: "テスト北タワーの見積ください", turnAtMs: T + 5 * 3600_000, sent }) === null);
// ③ 2件の見積の約束（615499ba の形）
const c = estimateMultiPropsOf({ turnText: "ありがとうございます！", turnAtMs: T, sent: [], estimateDeclaredFor: ["メゾンA", "コートB"] });
t("③ 2件の見積を約束した後の番 → 2件とも", !!c && c.why === "declared" && eq(c.names, ["メゾンA", "コートB"]));
t("③ 1件の約束は出さない", estimateMultiPropsOf({ turnText: "ありがとうございます", turnAtMs: T, sent: [], estimateDeclaredFor: ["メゾンA"] }) === null);
t("並び: まとまりを先・ブレインの物件は後ろ・同じ物件は1つ", eq(mergeMultiFirst(["テスト北タワー 704", "テスト東テラス 602"], ["サンプル前の家 402", "テスト北タワー 704"]), ["テスト北タワー 704", "テスト東テラス 602", "サンプル前の家 402"]));
const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
t("配線: current_properties は1つの口（currentPropertiesWithMulti）", /\.currentPropertiesWithMulti\(currentPropertiesOf\(currentProperty, propertyThreadNoteText\)/.test(src));
{ const marks: Record<string, number> = {}; const base = ["サンプル前の家 402"];
  t("口: off は base のまま", JSON.stringify(currentPropertiesWithMulti(base, { isCustomerTurn: true, turnText: "この3つ全部初期費用知りたいです！", turnAtIso: new Date(T).toISOString(), sent, ledgerEntries: [] }, marks, null, {})) === JSON.stringify(base));
  const r = currentPropertiesWithMulti(base, { isCustomerTurn: true, turnText: "この3つ全部初期費用知りたいです！", turnAtIso: new Date(T).toISOString(), sent, ledgerEntries: [] }, marks, null, { ESTIMATE_MULTI_PROPS: "on" });
  t("口: on でまとまりを先頭・印", r[0] === "テスト北タワー 704" && r[r.length - 1] === "サンプル前の家 402" && marks.estimate_multi_props === 3); }
console.log(`estimate-multi-props: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
