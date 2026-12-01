// app/lib/__tests__/promise-read-mark.test.ts — 約束の統一の読みを書き手の側で使った所の印（#152・記録だけ）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { notePromiseRead } from "../promise-read-mark";
import { withPromiseReadMarks, promiseReadMarksNow } from "../promise-read-mark-server";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

(async () => {
  notePromiseRead("compose_blueprint"); // 器の外: 何もしない・落ちない
  t("器の外は null", promiseReadMarksNow() === null);
  const r = await withPromiseReadMarks(async () => {
    notePromiseRead("compose_blueprint");
    await new Promise((res) => setTimeout(res, 5));
    notePromiseRead("exchange_ledger"); notePromiseRead("exchange_ledger");
    // 入れ子は同じ器
    await withPromiseReadMarks(async () => { notePromiseRead("writing_blueprint"); });
    return promiseReadMarksNow();
  });
  t("器の中で数える（await を挟んでも）", r?.total === 4 && r.sites.exchange_ledger === 2 && r.sites.compose_blueprint === 1 && r.sites.writing_blueprint === 1, r);
  t("0件の器は null", (await withPromiseReadMarks(async () => promiseReadMarksNow())) === null);
  // 2つの器は混ざらない
  const [a, b] = await Promise.all([
    withPromiseReadMarks(async () => { notePromiseRead("conductor_focus"); await new Promise((res) => setTimeout(res, 3)); return promiseReadMarksNow(); }),
    withPromiseReadMarks(async () => { await new Promise((res) => setTimeout(res, 1)); notePromiseRead("second_message"); notePromiseRead("second_message"); return promiseReadMarksNow(); }),
  ]);
  t("並んだ器は混ざらない", a?.total === 1 && a.sites.conductor_focus === 1 && b?.total === 2 && !b.sites.conductor_focus, { a, b });

  // 6か所の配線（統一の読みの枝の中だけ）
  const read = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");
  const sites: Array<[string, RegExp]> = [
    ["compose-blueprint.ts", /promiseReadUnifiedOn\(\) \? \(isPromiseSentence\(s\) \? \(notePromiseRead\("compose_blueprint"\), true\) : false\)/],
    ["conductor-focus.ts", /if \(promiseReadUnifiedOn\(\)\) \{[^\n]*if \(p\) notePromiseRead\("conductor_focus"\)/],
    ["conductor-our-side.ts", /if \(promiseReadUnifiedOn\(\)\) \{[^\n]*if \(p\) notePromiseRead\("conductor_our_side"\)/],
    ["exchange-ledger.ts", /notePromiseRead\("exchange_ledger"\)/],
    ["second-message-materials.ts", /if \(o && promiseReadUnifiedOn\(o\.env\)\) \{[^\n]*notePromiseRead\("second_message"\)/],
    ["writing-blueprint.ts", /if \(promiseReadUnifiedOn\(\)\) notePromiseRead\("writing_blueprint"\)/],
  ];
  for (const [f, re] of sites) t(`配線 ${f}`, re.test(read(f)));
  const route = readFileSync(join(__dirname, "..", "..", "api", "generate-reply", "route.ts"), "utf8");
  // 2026-12-01: 書き手の印の一般の器（writer-mark-server）で包む
  t("generate-reply は器で包む", /export async function POST\(req: NextRequest\) \{\n\s*const \{ withWriterMarks \} = await import\("@\/app\/lib\/writer-mark-server"\);\n\s*return withWriterMarks\(\(\) => postGenerateReply\(req\)\);/.test(route.replace(/\r\n/g, "\n")));
  console.log(`promise-read-mark: ${pass} 通過 / ${fail} 失敗`);
  if (fail) process.exit(1);
})();
