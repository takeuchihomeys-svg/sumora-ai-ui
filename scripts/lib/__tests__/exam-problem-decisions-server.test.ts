// 2026-12-29 作業員W2（台帳 #2060・#1623 の子）: 退役の見張りの読み（exam-problem-decisions-server.ts の loadRetiredRows・loadRetiredTexts）の試験。
//   DB には行かない（読みの鎖を真似た偽の入れ物）。行の中身はすべて作った物（設計知見の本物の題・本文は使わない）
import { loadRetiredRows, loadRetiredTexts, retiredTextsOf } from "../exam-problem-decisions-server";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };

type Call = { table: string; cols: string; eq: [string, unknown]; order: string; range: [number, number] };
/** 読みの鎖（from → select → eq → order → range）を真似る。pagesOf＝range ごとに返す行 */
function fakeSb(pagesOf: (from: number) => unknown[], calls: Call[]) {
  return {
    from: (table: string) => ({
      select: (cols: string) => ({
        eq: (k: string, v: unknown) => ({
          order: (o: string) => ({
            range: async (a: number, b: number) => { calls.push({ table, cols, eq: [k, v], order: o, range: [a, b] }); return { data: pagesOf(a), error: null }; },
          }),
        }),
      }),
    }),
  };
}

(async () => {
  const calls: Call[] = [];
  const row = (i: number) => ({ id: `${(0x10000000 + i).toString(16)}-0000-4000-8000-000000000000`, title: `作った題${i}『作った言葉${i}』`, insight: "中身", rationale: null, context: "状況", created_at: "2026-10-20T00:42:35Z" });
  const sb = fakeSb((from) => (from === 0 ? Array.from({ length: 1000 }, (_, i) => row(i)) : [row(1000), { id: "ABCDEF12-0000-4000-8000-000000000000", title: null, insight: null, rationale: null, context: null, created_at: null }]), calls);
  const rows = await loadRetiredRows(sb as never);
  t("退役した行だけを作った日の列つきで1回の頁読みで読む", () => calls.length === 2 && calls.every((c) => c.table === "system_design_thinking" && c.cols === "id, title, insight, rationale, context, created_at" && c.eq[0] === "is_current" && c.eq[1] === false && c.order === "id")
    && calls[0].range.join() === "0,999" && calls[1].range.join() === "1000,1999");
  t("行の形: 頭8字（小文字）・題・作った日・本文（題・中身・根拠・状況を改行でつなぐ）", () => rows.length === 1002 && rows[0].kb === "10000000" && rows[0].title === "作った題0『作った言葉0』" && rows[0].createdAt === "2026-10-20T00:42:35Z"
    && rows[0].text === "作った題0『作った言葉0』\n中身\n\n状況");
  t("空の欄は空の文字・作った日の無い行は null", () => { const r = rows[1001]; return r.kb === "abcdef12" && r.title === "" && r.createdAt === null && r.text === "\n\n\n"; });
  const calls2: Call[] = [];
  const texts = await loadRetiredTexts(fakeSb(() => [row(7)], calls2) as never);
  t("本文の読み（決めが名指し）は前と同じ形（頭8字 → 本文）・読みは1回", () => calls2.length === 1 && texts.size === 1 && texts.get("10000007") === "作った題7『作った言葉7』\n中身\n\n状況"
    && retiredTextsOf(rows).get("10000000") === rows[0].text);
  console.log(`exam-problem-decisions-server: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})().catch((e) => { console.log("NG 落ちた", e instanceof Error ? e.message : e); process.exit(1); });
