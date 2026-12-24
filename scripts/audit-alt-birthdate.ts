// scripts/audit-alt-birthdate.ts — 年つきの生年月日が DeepSeek に渡る文に残るか（作り物の値だけ・DB/LLM なし・2026-12-24 作業員W1）
//   統括役 12/24 10:30 の頼み: 本番で DeepSeek にお客様の文を渡す道ごとに、入口の伏せ（道ごとの本番の関数）→ 出口の門（llm-alt-provider を通る道だけ）→
//   fetch の包み（llm-request-sanitize・DeepSeek に出る全部の呼び出しが通る一番内側）を通して、宛先に届く本文に年月（1996年5月・平成8年5月・1996/5）が残るかを表にする。
//   「今」＝ALT_BIRTHDATE_MASK=off・入口の統括の比べは素の文／「直し」＝出口で生年月日を伏せる（既定 on）・入口の統括の比べは伏せた写し（intakeDsUser）。
//   本物の会話の値は使わない（名前も日付も作り物）。
//   実行: npx tsx scripts/audit-alt-birthdate.ts [--json]
import { maskPII, maskPIIForAlt, buildAltNameMask } from "../app/lib/pii-mask";
import { altPiiSignal, maskAltBody } from "../app/lib/alt-pii-gate";
import { memoLlmMessages } from "../app/lib/customer-memo";
import { createMasker } from "../app/lib/pii-pseudonym";
import { shadowDsMaskBody, shadowDsBodyText } from "../app/lib/brain-shadow-pii";
import { wrapFetchWithLlmSanitizer } from "../app/lib/llm-request-sanitize";
import { intakeDsUser } from "../app/lib/conductor-intake-server";

const NAME = "架空 太郎";
const MASK = buildAltNameMask([NAME], [NAME]);
export const BIRTH_INPUTS: Array<{ id: string; text: string }> = [
  { id: "I1 欄：漢字", text: "生年月日：1996年5月14日" },
  { id: "I2 欄 空白：漢字", text: "生年月日 1996年5月14日" },
  { id: "I3 欄は：漢字", text: "生年月日は1996年5月14日です" },
  { id: "I4 生まれ：漢字", text: "1996年5月14日生まれです" },
  { id: "I5 生まれ：和暦", text: "平成8年5月14日生まれです" },
  { id: "I6 欄 空白：和暦", text: "生年月日 平成8年5月14日" },
  { id: "I7 日付が先：斜線", text: "1996/5/14が生年月日です" },
  { id: "I8 欄は：斜線", text: "生年月日は1996/5/14です" },
  { id: "I9 欄 改行：漢字", text: "生年月日\n1996年5月14日" },
  { id: "I10 誕生日は：漢字", text: "誕生日は1996年5月14日です" },
  { id: "I11 生まれ：点", text: "1996.05.14生まれです" },
  { id: "I12 見出し無し：漢字", text: "よろしくお願いします。1996年5月14日です" },
  { id: "I13 全角：漢字", text: "１９９６年５月１４日生まれです" },
];
/** 年月が残っているか（日まで残る・月に丸めた・斜線・全角のどれでも） */
export const YEAR_MONTH_LEFT = /(?:1996|１９９６)\s*年\s*[0０]?[5５]\s*月|平成\s*[8８]\s*年\s*[0０]?[5５]\s*月|1996\s*[/.\-]\s*0?5/;

const DS_URL = "https://api.deepseek.com/v1/chat/completions";
/** fetch の包み（本番の wrapFetchWithLlmSanitizer そのもの）を通して、DeepSeek に届く本文の文字を返す */
async function wire(text: string, fix: boolean): Promise<string> {
  let captured = "";
  const stub = (async (_i: RequestInfo | URL, init?: RequestInit) => { captured = String(init?.body ?? ""); return new Response("{}"); }) as typeof fetch;
  const prev = process.env.ALT_BIRTHDATE_MASK;
  process.env.ALT_BIRTHDATE_MASK = fix ? "on" : "off";
  try {
    await wrapFetchWithLlmSanitizer(stub)(DS_URL, { method: "POST", body: JSON.stringify({ model: "deepseek-v4-flash", messages: [{ role: "system", content: "指示文" }, { role: "user", content: text }] }) });
  } finally {
    if (prev === undefined) delete process.env.ALT_BIRTHDATE_MASK; else process.env.ALT_BIRTHDATE_MASK = prev;
  }
  const j = JSON.parse(captured) as { messages: Array<{ content: string }> };
  return j.messages.map((m) => m.content).join("\n");
}
type Pre = { text: string } | { stop: string };
const gate = (t: string): Pre => { const g = altPiiSignal(`指示文\n${t}`); return g ? { stop: `網で止める（${g}）` } : { text: t }; };
const masker = () => createMasker({ conversationId: "conv-test-0000", customerName: NAME, knownNames: [], partyAliases: [], thisYear: 2026 });

/** 入口の伏せ＋出口の門（道ごと・本番のコードと同じ関数）。fix＝直しの後（入口の統括の比べだけ入口も変わる） */
export const CHAINS: Array<{ id: string; routes: string; pre: (s: string, fix: boolean) => Promise<Pre> }> = [
  { id: "A 要約", routes: "customer_memo（直の口 callDeepSeekRead・網なし）", pre: async (s) => {
    const m = memoLlmMessages([{ sender: "customer", text: s, createdAt: "2026-12-01T00:00:00Z" }], [NAME], (x) => maskPIIForAlt(x, MASK));
    return m.length ? { text: m.map((x) => String(x.text)).join("\n") } : { stop: "入口で落とす（申込の書類の値）" };
  } },
  { id: "B 条件の節", routes: "condition_summary（直の口・節ごとに altPiiSignal）", pre: async (s) => gate(maskPIIForAlt(s, MASK)) },
  { id: "C 名前の伏せ＋網", routes: "pref_read_customer・brain_researcher・aix_second_reread（直の口）", pre: async (s) => gate(maskPIIForAlt(s, MASK)) },
  { id: "H 入口の統括の比べ", routes: "conductor_intake の5番に1番（直の口・網は素の文に1回）", pre: async (s, fix) => {
    const g = gate(s);
    if ("stop" in g) return g;
    if (!fix) return g;
    const u = await intakeDsUser(s, "conv-test-0000", {}, async () => MASK);
    return u === null ? { stop: "名前が読めない（比べない）" } : { text: u };
  } },
  { id: "E1 AIX・返信（印 all）", routes: "property_recommendation・property_send・estimate_sheet・reply_generate ほか（llm-alt-provider）", pre: async (s) => gate(masker().maskBlock(s)) },
  { id: "E2 AIX・返信（印 cut/masked）", routes: "同（線のある会話・REAPPLY_MASK_INSTEAD）", pre: async (s) => {
    const mk = maskAltBody({ system: [{ type: "text", text: "指示文" }], messages: [{ role: "user", content: [{ type: "text", text: masker().maskBlock(s) }] }] });
    if (mk.remain) return { stop: `伏せきれない（${mk.remain}）` };
    return gate(mk.masked.messages.map((m) => (m.content as Array<{ text: string }>).map((b) => b.text).join("")).join("\n"));
  } },
  { id: "F 最終チェック", routes: "final_check_*（keepDates・本番の DeepSeek は YUMA だけ）", pre: async (s) => gate(maskPII(s, [NAME], { keepDates: true })) },
  { id: "S 影の比べ", routes: "brain_fresh/brain_full/aix_desk_*/conductor_intake の :bshadow（shadowDsMaskBody）", pre: async (s) => {
    const r = shadowDsMaskBody({ system: [{ type: "text", text: "指示文" }], messages: [{ role: "user", content: [{ type: "text", text: s }] }] }, [NAME]);
    return r.stop ? { stop: `止める（${r.stop}）` } : { text: shadowDsBodyText({ messages: r.body.messages }) };
  } },
];

export type MatrixRow = { chain: string; input: string; fix: boolean; result: string; leak: boolean };
export async function runMatrix(fix: boolean): Promise<MatrixRow[]> {
  const out: MatrixRow[] = [];
  for (const c of CHAINS) {
    for (const i of BIRTH_INPUTS) {
      const pre = await c.pre(i.text, fix);
      if ("stop" in pre) { out.push({ chain: c.id, input: i.id, fix, result: `${pre.stop} → 送らない／Claude`, leak: false }); continue; }
      const sent = await wire(pre.text, fix);
      const leak = YEAR_MONTH_LEFT.test(sent);
      const shown = sent.replace(/^指示文\n/, "").replace(/\n/g, "⏎");
      out.push({ chain: c.id, input: i.id, fix, result: leak ? `渡る: ${shown}` : `伏せて渡す: ${shown}`, leak });
    }
  }
  return out;
}

if (require.main === module) {
  void (async () => {
    const rows = [...await runMatrix(false), ...await runMatrix(true)];
    if (process.argv.includes("--json")) { console.log(JSON.stringify(rows, null, 1)); return; }
    for (const fix of [false, true]) {
      console.log(`\n━━ ${fix ? "直し（ALT_BIRTHDATE_MASK 既定 on・比べは伏せた写し）" : "今（ALT_BIRTHDATE_MASK=off・比べは素の文）"}`);
      let cur = "";
      for (const r of rows.filter((x) => x.fix === fix)) { if (r.chain !== cur) { cur = r.chain; console.log(`\n■ ${cur}`); } console.log(`  ${r.leak ? "✕" : "○"} ${r.input.padEnd(14)} ${r.result}`); }
    }
    console.log("\n道ごとの年月が渡る数（今 → 直し）");
    for (const c of CHAINS) {
      const n = (fix: boolean) => rows.filter((r) => r.chain === c.id && r.fix === fix && r.leak).length;
      console.log(`  ${c.id.padEnd(22)} ${n(false)}/${BIRTH_INPUTS.length} → ${n(true)}/${BIRTH_INPUTS.length}  ${c.routes}`);
    }
    console.log(`合計: ${rows.filter((r) => !r.fix && r.leak).length}/${rows.length / 2} → ${rows.filter((r) => r.fix && r.leak).length}/${rows.length / 2}`);
  })();
}
