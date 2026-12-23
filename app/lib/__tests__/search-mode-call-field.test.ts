// 2026-12-08 作業員C（統括役の決め）: 検索の形の出力の欄（SEARCH_MODE_BRAIN）は STATIC_BRAIN_SYSTEM（読み込み時の定数）に入るので、表の yuma・pct では足されなかった。
//   searchModeCallField が、今の番（入れ物の中）で on の時だけ会話ごとの材料（顧客条件の行の後ろ）に同じ欄を足す。
//   守り ① off の会話ではプロンプトが1文字も変わらない ② YUMA の時に足されるのは system の固定部分の外（キャッシュの区切りの外）
//   （実行: npx tsx app/lib/__tests__/search-mode-call-field.test.ts）
import { readFileSync } from "node:fs";
import { join } from "node:path";

process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://localhost:1";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "dummy";
process.env.ANTHROPIC_API_KEY ||= "dummy";
// 2026-12-23 作業員W1（統括役の決め C）: コードの既定が all になった（表も 12/09 から all）。この試験は env=off（戻した時）の起動で、表の yuma・pct が会話ごとに欄を足す形を見る
process.env.SEARCH_MODE_BRAIN = "off";
delete process.env.SEARCH_MODE_BRAIN_STAGE;

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };

(async () => {
  const { searchModeCallField, searchModeSchemaField, SEARCH_MODE_FIELD } = await import("../search-mode-brain");
  const { runWithSwitchStage, STAGED_SWITCHES } = await import("../switch-stage");
  const { YUMA_CONVERSATION_ID } = await import("../test-conversations");
  const { bucketOf } = await import("../rollout");
  const bc = await import("../brain-core");
  const ctx = (cid: string, stage: string) => ({ conversationId: cid, overrides: [{ switch_name: "SEARCH_MODE_BRAIN", stage, reason: "test" }] }) as never;
  const OTHER = "00000000-0000-4000-8000-000000000001";
  const inPct = Array.from({ length: 400 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`).find((id) => bucketOf(id, "SEARCH_MODE_BRAIN") < 10)!;
  const staticHas = bc.STATIC_BRAIN_SYSTEM.includes(SEARCH_MODE_FIELD);

  // 純関数
  t("off: 空", () => searchModeCallField(false, { SEARCH_MODE_BRAIN: "off" }) === "");
  t("既定（env も表も無い）は all: 読み込み時の欄が入る＝会話ごとには足さない", () => searchModeSchemaField({}) !== "" && searchModeCallField(true, {}) === "");
  t("読み込み時に欄がある（all）: 空＝二重にしない", () => searchModeCallField(true, { SEARCH_MODE_BRAIN: "on" }) === "");
  t("on で読み込み時に欄が無い: 欄そのものが入る", () => searchModeCallField(false, { SEARCH_MODE_BRAIN: "on" }).includes(SEARCH_MODE_FIELD));

  // 実物: 段が無い起動では読み込み時の固定部分に欄が無い
  t("実物の STATIC_BRAIN_SYSTEM に欄が無い（env=off で読み込み）", () => !staticHas && searchModeSchemaField({ SEARCH_MODE_BRAIN: "off" }) === "");

  // ① off の会話ではプロンプトが変わらない（入れ物の中でも外でも空）
  t("① 入れ物の外: 空", () => searchModeCallField(staticHas) === "");
  t("① 表に行が無い会話: 空", () => runWithSwitchStage({ conversationId: OTHER, overrides: [] } as never, () => searchModeCallField(staticHas)) === "");
  t("① yuma の段で YUMA 以外の会話: 空", () => runWithSwitchStage(ctx(OTHER, "yuma"), () => searchModeCallField(staticHas)) === "");
  t("① 表の off: 空", () => runWithSwitchStage(ctx(YUMA_CONVERSATION_ID, "off"), () => searchModeCallField(staticHas)) === "");
  const sysOut = bc.buildBrainSystemBlocks({} as never);
  const sysYuma = runWithSwitchStage(ctx(YUMA_CONVERSATION_ID, "yuma"), () => bc.buildBrainSystemBlocks({} as never));
  const sysOff = runWithSwitchStage(ctx(OTHER, "yuma"), () => bc.buildBrainSystemBlocks({} as never));
  t("① system のブロックは段で1文字も変わらない（キャッシュの鍵が同じ）", () => bc.brainSysKeyFull(sysOut) === bc.brainSysKeyFull(sysYuma) && bc.brainSysKeyFull(sysOut) === bc.brainSysKeyFull(sysOff)
    && JSON.stringify(sysOut.blocks) === JSON.stringify(sysYuma.blocks));

  // YUMA・pct の番では欄が足される
  t("YUMA（yuma の段）: 欄が足される", () => runWithSwitchStage(ctx(YUMA_CONVERSATION_ID, "yuma"), () => searchModeCallField(staticHas)).includes(SEARCH_MODE_FIELD));
  t("pct:10 の枠の会話: 欄が足される", () => runWithSwitchStage(ctx(inPct, "pct:10"), () => searchModeCallField(staticHas)).includes(SEARCH_MODE_FIELD));

  // ② 足される場所は system の固定部分の外（キャッシュの区切りの外）
  t("② YUMA でも system のどのブロックにも欄が入らない", () => sysYuma.blocks.every((b) => !b.text.includes(SEARCH_MODE_FIELD)));
  const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
  const sysFn = src.slice(src.indexOf("export function buildBrainSystemBlocks("), src.indexOf("export function brainRequestBase("));
  t("② buildBrainSystemBlocks は欄を読まない", () => sysFn.length > 100 && !sysFn.includes("searchModeCallField") && !sysFn.includes("condText"));
  t("② 欄は顧客条件の行（condText＝会話ごとの材料）に足す", () => /const condText = [^\n]*\n\s*\+ searchModeCallField\(STATIC_BRAIN_SYSTEM\.includes\(SEARCH_MODE_FIELD\)\)/.test(src));
  const custFn = src.slice(src.indexOf("const buildCustomerSpecific = "), src.indexOf("const customerSpecificTextFull = "));
  t("② condText は会話ごとの材料（user 側）の両方の版に入る", () => (custFn.match(/\$\{condText\}/g) ?? []).length >= 2);

  // ③ 名簿の注意書き（読み込み時の定数は段で上げられない）
  for (const n of ["BRAIN_SEVEN_FIELDS", "BRAIN_RULE6_OPEN_PROMISE", "LIFELINE_RULE_V2"]) t(`③ ${n} に loadTimeOnly の印`, () => STAGED_SWITCHES.find((s) => s.name === n)?.loadTimeOnly === true);
  t("③ SEARCH_MODE_BRAIN は段で上げられる（印なし）", () => STAGED_SWITCHES.find((s) => s.name === "SEARCH_MODE_BRAIN")?.loadTimeOnly === undefined);

  console.log(`search-mode-call-field: ok ${ok} / ng ${ng}`);
  process.exit(ng ? 1 : 0);
})();
