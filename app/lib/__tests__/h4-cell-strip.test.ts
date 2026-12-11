// H4（本質に無い確認の約束）を往復の型が方向を上書きした4型だけ出口で消す（h4-cell-strip.ts・2026-12-10 作業員F）
// 実行: npx tsx app/lib/__tests__/h4-cell-strip.test.ts
import { h4CellStrip, H4_STRIP_CELLS } from "../h4-cell-strip";
import type { TurnContract } from "../turn-contract";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + n + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const C = (asks: TurnContract["asks"] = []): TurnContract => ({ asks, leadWith: null, closeOnly: false, mustNot: [], proposals: [], alreadySaid: [], settled: [], feeling: { kind: null, acknowledge: false }, humanChecks: [], source: "brain" });
const ON = { H4_CELL_STRIP: "on" };
const DIR = "【往復の型】確認結果を受けて次へ／brain方向性（参考）: 内覧不要を受け止め、申込へ進める";
const DRAFT = "〇〇さんお世話になっております！！\nかしこまりました！！\n管理会社に確認出来次第ご連絡させて頂きます！！\nスプランディッド大阪EAST 902号室で進めさせて頂きます！！";
const base = { draft: DRAFT, contract: C(), cellId: "CR_ANY", effectiveDir: DIR, lastStaffTexts: [], env: ON };
const r = h4CellStrip(base);
t("4型 × 型が先頭 × H4 → 確認の約束の行だけ消す", !!r && !r.text.includes("確認出来次第") && r.text.includes("902号室で進め") && r.text.includes("かしこまりました"), r);
t("4型の名簿", ["CR_ANY", "ANY_QUESTION", "PS_QUESTION", "ANY_FAREWELL"].every((x) => H4_STRIP_CELLS.has(x)) && H4_STRIP_CELLS.size === 4);
t("既定 off", h4CellStrip({ ...base, env: {} }) === null);
t("守り: 型が名簿の外（PD_QUESTION・PS_POSITIVE は誤りがあった）", h4CellStrip({ ...base, cellId: "PD_QUESTION" }) === null && h4CellStrip({ ...base, cellId: "PS_POSITIVE" }) === null);
t("守り: 型なし", h4CellStrip({ ...base, cellId: null }) === null);
t("守り: 型が方向の先頭でない（ブレインが先）", h4CellStrip({ ...base, effectiveDir: "ブレインの方向: 申込へ進める" }) === null);
const promiseAsk = { quote: "エアコン", topic: "equipment", kind: "question", route: "promise", answer: "管理会社に確認してご連絡", basis: "judgement" } as unknown as TurnContract["asks"][number];
t("守り: ブレインの本質に確認の約束がある", h4CellStrip({ ...base, contract: C([promiseAsk]) }) === null);
t("守り: 本質がブレインでない（ledger）", h4CellStrip({ ...base, contract: { ...C(), source: "ledger" } }) === null);
t("守り: 行の一部だけの約束は消さない", h4CellStrip({ ...base, draft: "かしこまりました！！ 管理会社に確認出来次第ご連絡させて頂きます！！\n902号室で進めます！！" }) === null);
t("守り: 消すと本文が残らない", h4CellStrip({ ...base, draft: "管理会社に確認出来次第ご連絡させて頂きます！！" }) === null);
t("守り: 確認の約束が無い", h4CellStrip({ ...base, draft: "かしこまりました！！\n902号室で進めさせて頂きます！！" }) === null);
console.log(`h4-cell-strip: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
