// 2026-12-28 作業員W1（台帳 #1972・統括役 12/28 の決め）: 学んだ AIX の意味の表（aix-catalog-learned.ts・生成物）と、作る側（scripts/learn-aix-meanings.ts）の網の点検。
//   ② 網に当たるお手本は選ばれない: 作る側の関所 screeningGate（決まった文を外した後の網 screeningSignalOfMaterial を渡す）が、
//      piiGate と同じ所＝お手本と手打ちのお手本の2か所にある・関所そのものの働き（当たる文は理由を返す・決まった文だけなら通す）
//   ③ 生成物の、呼び出しに載る全部の静的な文（purpose・writeContains・nextStep・before・exemplars と、その文を組む aixMeaningForGenerator・learnedLine の文）が網に当たらない
//      ＝作り直しで網に当たる文が戻ったら落ちる自己点検（12/28 に手で外した mgmt_guarantor のお手本1つ＝他のお客様の会話から作った材料）。
//      handExemplars は今どの呼び出しにも載らない（読む口が無い）ので数えない＝読む口ができたらここが落ちる（その時は網の点検に入れる）
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { AIX_LEARNED } from "../aix-catalog-learned";
import { aixMeaningForGenerator } from "../aix-catalog";
import { learnedLine } from "../aix-meaning-learn";
import { screeningSignalOfMaterial } from "../screening-static-texts";
import { SCREENING_STATIC_TEXTS_EXTRA } from "../screening-static-texts-extra";
import { screeningGate, piiGate } from "../../../scripts/lib/exam-question-candidates";
import { deskSceneHitsNet } from "../aix-desk-cards-build";
import { GUARANTOR_TYPE_SCREENING_NOTE } from "../guarantor-companies";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const root = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

// ── ② 作る側の関所 ──
{
  const gen = read("scripts/learn-aix-meanings.ts");
  const both = "if (piiGate([masked], gate) || screeningGate([masked], screeningSignalOfMaterial)) continue;";
  ok(gen.split(both).length - 1 === 2, "お手本と手打ちのお手本の2か所で piiGate と並んで網の関所がある");
  ok(!gen.includes("if (piiGate([masked], gate)) continue;"), "お手本を選ぶ所に網の関所の無い piiGate だけの行が残っていない");
  ok(gen.includes('import { screeningSignalOfMaterial } from "../app/lib/screening-static-texts";'), "網は screening-static-texts の口（決まった文を外した後）から読む");
  // 関所そのもの: 当たる文は理由を返す・お客様の事情が無い文は通す・こちらの決まった文（足し分）だけなら通す
  ok(screeningGate(["（物件名）〇〇号室の保証会社が全保連となり、信用情報も見る審査となります！！"], screeningSignalOfMaterial) === "審査の事情（借金・滞納・信用）", "網に当たる文（信用情報）は選ばない");
  ok(screeningGate(["お客様: 前に家賃の滞納があって審査が不安です"], screeningSignalOfMaterial) === "審査の事情（借金・滞納・信用）", "お客様の滞納のある文は選ばない");
  ok(screeningGate(["お待たせ致しました！！\n（物件名）〇〇号室の保証会社が全保連となります！！"], screeningSignalOfMaterial) === null, "事情の無い文は通す");
  ok(screeningGate([`${SCREENING_STATIC_TEXTS_EXTRA[0]}を確かめてからお送りします`], screeningSignalOfMaterial) === null, "こちらの決まった文（足し分）だけなら通す（外した後の網）");
  ok(screeningGate(["", "お客様: 夜職なのですが大丈夫ですか"], screeningSignalOfMaterial) !== null, "空の文は飛ばし、後ろの文も見る");
  // piiGate と同じ形（理由の文字列か null）
  ok(piiGate(["お待たせ致しました"], { piiValueSignal: () => null, applicationMaterialReason: () => null }) === null && typeof screeningGate(["信用情報"], screeningSignalOfMaterial) === "string", "piiGate と同じ形（null＝通る・文字列＝理由）");
}

// ── ③ 生成物の呼び出しに載る文 ──
const textsOf = (m: (typeof AIX_LEARNED)[string]): Array<[string, string]> => {
  const out: Array<[string, string]> = [];
  out.push(["purpose", m.purpose]);
  for (const [f, arr] of [["writeContains", m.writeContains], ["nextStep", m.nextStep], ["before", m.before], ["exemplars", m.exemplars]] as const) (arr ?? []).forEach((x, i) => out.push([`${f}[${i}]`, x]));
  return out;
};
const hitsOf = (table: Readonly<Record<string, (typeof AIX_LEARNED)[string]>>) => {
  const hits: string[] = [];
  for (const [k, m] of Object.entries(table)) for (const [f, t] of textsOf(m)) { const h = screeningSignalOfMaterial(t); if (h) hits.push(`${k}.${f}: ${h.category}`); }
  return hits;
};
{
  const keys = Object.keys(AIX_LEARNED);
  ok(keys.length > 0, "学んだ表がある");
  const hits = hitsOf(AIX_LEARNED);
  ok(hits.length === 0, `生成物の静的な文は網に当たらない（当たり: ${hits.join("／")}）`);
  // 組んだ文（呼ぶ所は今 maxExemplars: 0 だが、お手本を渡す形にしても当たらない）
  for (const k of keys) {
    const [a, p] = k.includes("/") ? [k.slice(0, k.indexOf("/")), k.slice(k.indexOf("/") + 1)] : [k, null];
    const t = aixMeaningForGenerator(a, p, { maxExemplars: 3 });
    ok(screeningSignalOfMaterial(t) === null, `aixMeaningForGenerator（お手本3つまで）は当たらない: ${k}`);
    ok(screeningSignalOfMaterial(learnedLine(AIX_LEARNED[k])) === null, `learnedLine は当たらない: ${k}`);
  }
  // 12/28 に外した1つ: mgmt_guarantor のお手本は2つ（ほかの欄はそのまま）
  const g = AIX_LEARNED["property_check_result/mgmt_guarantor"];
  ok(!!g && g.exemplars.length === 2 && g.counts.owner === 3 && (g.handExemplars?.length ?? 0) === 3, "mgmt_guarantor はお手本だけ1つ減った（数え・手打ちのお手本はそのまま）");
  // 自己点検: 網に当たる文が表に戻れば落ちる（壊す: 作り直しで戻った時）
  const broken = { ...AIX_LEARNED, ["property_check_result/mgmt_guarantor"]: { ...g, exemplars: [...g.exemplars, "（物件名）〇〇号室の保証会社が全保連となり、信用情報も見る審査となります！！"] } };
  ok(hitsOf(broken).length === 1 && hitsOf(broken)[0].startsWith("property_check_result/mgmt_guarantor.exemplars[2]"), "網に当たるお手本が戻ると当たりが出る（自己点検が働く）");
}
// handExemplars は呼び出しに載らない＝読む口が型の定義と作る所だけ
{
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(join(root, d))) { const p = `${d}/${f}`; if (f === "node_modules" || f === "__tests__" || f.startsWith(".")) continue; const st = statSync(join(root, p)); if (st.isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(f)) files.push(p); } };
  walk("app"); walk("scripts");
  const readers = files.filter((p) => p !== "app/lib/aix-catalog-learned.ts" && read(p).includes("handExemplars"));
  ok(readers.sort().join(",") === "app/lib/aix-meaning-learn.ts,scripts/learn-aix-meanings.ts", `handExemplars を読むのは型と作る所だけ（${readers.join(",")}）＝読む口ができたら網の点検に入れる`);
}
// ── ④ 担当の札を作る側（aix-desk-cards-build.ts）の関所（2026-12-28 統括役の決め 案A）──
//   札は他のお客様の番の呼び出し（【候補の担当の札】）に毎回入る＝札に載せる会話の文（竹内さんの番・従業員の番・押し間違いの例）は、
//   決まった文を外しても網に当たる物を載せない。外しは試験のスイッチに関係なくいつも効く（本番の cron でも同じ＝種類の説明の良いお手本は残る）
{
  const b = read("app/lib/aix-desk-cards-build.ts");
  ok(b.split("if (!deskSceneHitsNet(s.cust, s.sent)) sc.push(s);").length - 1 === 1, "竹内さんの番を選ぶ所に関所がある");
  ok(b.split("if (!deskSceneHitsNet(s.cust, s.sent)) scE.push(s);").length - 1 === 1, "従業員の番を選ぶ所に関所がある");
  ok(b.split("if (!deskSceneHitsNet(one(ex, 100))) v.ex = ex;").length - 1 === 1, "押し間違いの例を選ぶ所に関所がある");
  ok(!/\.push\(\{ cust: one\(safe\(/.test(b) && !/v\.ex = safe\(/.test(b), "関所を通らずに札へ会話の文を入れる所が残っていない");
  ok(b.includes('import { screeningSignalOfMaterial } from "./screening-static-texts";'), "網は screening-static-texts の口（決まった文をいつも外す）から読む");
  // 働き（作り文・お客様の文は写さない）: 本番の env（LLM_TEST_MODE なし・段 off）・試験・表を off にした試験のどれでも同じ答え
  const withEnv = <T,>(env: Record<string, string>, f: () => T): T => {
    const keys = ["LLM_TEST_MODE", "SCREENING_STATIC_TEXTS_EXTRA"] as const;
    const saved = keys.map((k) => process.env[k]);
    for (const k of keys) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
    try { return f(); } finally { keys.forEach((k, i) => { if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i]; }); }
  };
  for (const env of [{}, { LLM_TEST_MODE: "deepseek-all" }, { LLM_TEST_MODE: "deepseek-all", SCREENING_STATIC_TEXTS_EXTRA: "off" }] as Array<Record<string, string>>) {
    const tag = JSON.stringify(env);
    ok(withEnv(env, () => deskSceneHitsNet("保証会社はどこですか？", `テスト館の保証会社はテスト保証と${GUARANTOR_TYPE_SCREENING_NOTE.shinyou}`)) === false, `種類の説明の竹内さんの番は載る ${tag}`);
    ok(withEnv(env, () => deskSceneHitsNet("前に家賃の滞納があって不安です", "ご相談ありがとうございます！！")) === true, `お客様の滞納の番は載せない ${tag}`);
    ok(withEnv(env, () => deskSceneHitsNet("保証会社はどこですか？", `テスト館の保証会社はテスト保証と${GUARANTOR_TYPE_SCREENING_NOTE.shinyou}\nお客様: 実は前に滞納があります`)) === true, `種類の説明があってもお客様の滞納は当たる ${tag}`);
    ok(withEnv(env, () => deskSceneHitsNet("審査は大丈夫ですか？", "テスト系の保証会社となり、信用情報を見る審査ではありません")) === true, `元のコードに無い種類の説明（作り文）は載せない ${tag}`);
    ok(withEnv(env, () => deskSceneHitsNet("駐車場はありますか？", "敷地内に駐車場ございます！！")) === false, `審査の事情の無い番は載る ${tag}`);
  }
}
console.log(`aix-learned-screening ok ${n}`);
