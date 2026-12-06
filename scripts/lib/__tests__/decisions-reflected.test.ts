// 竹内さんの決めが本番に入っているかの分け方（2026-12-06 作業員C）
// 実行: npx tsx scripts/lib/__tests__/decisions-reflected.test.ts
import { classifyDecision, switchesIn, maskNames, quotedPhrases, defaultOnInCode, worthOrder, type Ctx, type Decision } from "../decisions-reflected";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean, extra: unknown = "") => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, extra); } };
const base = (over: Partial<Ctx> = {}): Ctx => ({ switchState: () => "absent", ledgerOf: () => [], kbIdCitedInCode: () => false, fileExists: () => false, phraseInCode: () => false, ...over });
const d = (o: Partial<Decision>): Decision => ({ key: "kb:x", src: "kb", title: "", text: "", priority: 1, tags: ["竹内さんの決定"], kbId: "abcdef12-0000-0000-0000-000000000000", ...o });

t("スイッチの名前を拾う（環境の名前の語は外す）", switchesIn("BRAIN_RULE6_OPEN_PROMISE=on で入る・LLM_TEST_MODE・AIX").join() === "BRAIN_RULE6_OPEN_PROMISE");
t("スイッチが on → 入っている", classifyDecision(d({ text: "TSUNAGI_ONE_PLACE で" }), base({ switchState: () => "on" })).status === "in");
t("スイッチが全部 off → 止めたまま", classifyDecision(d({ text: "VIEWING_SAME_DAY_ADD_ON（既定 off）" }), base({ switchState: () => "off" })).status === "built_off");
t("コードに無いスイッチ名は見ない", classifyDecision(d({ title: "新しい決め", text: "FOO_BAR_BAZ を作る予定" }), base()).status === "not_built");
t("台帳が done → 入っている", classifyDecision(d({ title: "決め" }), base({ ledgerOf: () => [{ id: 1, title: "", stage: "done", switch_name: null, kb_ids: null }] })).status === "in");
t("台帳が built_off → 止めたまま", classifyDecision(d({ title: "決め" }), base({ ledgerOf: () => [{ id: 2, title: "", stage: "built_off", switch_name: null, kb_ids: null }] })).status === "built_off");
t("台帳が todo → 台帳にあるが作りかけ", classifyDecision(d({ title: "決め" }), base({ ledgerOf: () => [{ id: 3, title: "", stage: "todo", switch_name: null, kb_ids: null }] })).status === "in_ledger");
t("コードが KB の id を引いている → 入っている", classifyDecision(d({ title: "決め" }), base({ kbIdCitedInCode: (x) => x === "abcdef12" })).status === "in");
t("applied_to のファイルがある → 入っている", classifyDecision(d({ appliedTo: "app/lib/foo.ts" }), base({ fileExists: (p) => p === "app/lib/foo.ts" })).status === "in");
t("言い回しがコードにある → 入っている", classifyDecision(d({ text: "「お申込みいただければ押さえられます」と返す" }), base({ phraseInCode: (p) => p.startsWith("お申込みいただければ") })).status === "in");
t("P0 は考え方", classifyDecision(d({ priority: 0, title: "AIX と返信の分け方" }), base()).status === "principle");
t("指示文の決め → 迷う", classifyDecision(d({ title: "返信の決め", text: "ブレインの決まりに足す" }), base()).status === "unsure");
t("何も無い → 作っていない", classifyDecision(d({ title: "店舗・事務所は仲介しない", text: "断りは短く丁寧に" }), base()).status === "not_built");
t("名前を伏せる（竹内さん・お客様は残す）", maskNames("慶次事例・未桜さん・竹内さんの決定・お客様") === "〇〇事例・〇〇さん・竹内さんの決定・お客様", maskNames("慶次事例・未桜さん・竹内さんの決定・お客様"));
t("「」の言い回し（8字以上・名前を含む物は外す）", quotedPhrases("「お申込みいただければ押さえられます」「短い」「未桜さんの件について」").join() === "お申込みいただければ押さえられます");
t("既定 on の形", defaultOnInCode("FOO_BAR", '(env.FOO_BAR ?? "").trim().toLowerCase() !== "off"') && !defaultOnInCode("FOO_BAR", '(env.FOO_BAR ?? "").trim().toLowerCase() === "on"'));
t("値打ちの順: P0→P1→新しい順", [d({ key: "a", priority: 1, createdAt: "2026-10-01" }), d({ key: "b", priority: 0 }), d({ key: "c", priority: 1, createdAt: "2026-12-01" })].sort(worthOrder).map((x) => x.key).join() === "b,c,a");
console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
