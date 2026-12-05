// app/lib/__tests__/area-phrases-transfer1.test.ts
// 2026-12-05 作業員D: area-phrases ⑬「乗り換え1回」の正規表現が、駅を「・」で長く並べた文で指数的に遅くなった（100字で18秒・380字の列では終わらない）。
//   新の transfer1Matches が旧の正規表現（TRANSFER1_OLD_RE）と同じ答えを返し、長い文でもすぐ返ることを固定する。
import { transfer1Matches, TRANSFER1_OLD_RE, readAreaPhrases } from "../area-phrases";

let passed = 0, failed = 0;
function t(name: string, ok: boolean, info?: unknown) {
  if (ok) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (info !== undefined ? "  " + JSON.stringify(info).slice(0, 400) : "")); }
}
const oldOf = (raw: string) => [...raw.matchAll(new RegExp(TRANSFER1_OLD_RE.source, "g"))].map((m) => [m[0], m[1], m.index]);
const newOf = (raw: string) => transfer1Matches(raw).map((m) => [m[0], m[1], m.index]);
const same = (s: string) => { const raw = s.normalize("NFKC"); return JSON.stringify(oldOf(raw)) === JSON.stringify(newOf(raw)); };

console.log("■ 実物の言い方（名前なし）で旧と同じ");
for (const s of [
  "野田阪神駅・住之江駅へ乗り換え1回で行けるところ",
  "谷町四丁目に乗り換え一回以内",
  "5【ご希望のエリア・駅名】⇒野田阪神駅・住之江駅へ乗り換え1回",
  "大阪駅まで乗り換え一回であれば嬉しい",
  "梅田から乗換1回、難波へは乗り換え1回まで",
  "本町と心斎橋 乗り換え1回",
  "乗り換え1回",
  "へ乗り換え1回",
  "あいうえおかきくけこさしと乗り換え1回",
]) t(s, same(s), { old: oldOf(s.normalize("NFKC")), new: newOf(s.normalize("NFKC")) });

console.log("■ 作った文（乗り換え1回が1つ）で旧と同じ");
{
  const parts = ["梅田", "駅", "・", "と", "へ", "に", "は", "まで", "から", "、", " ", "乗り換え1回", "乗換一回以内", "のりかえ", "あいうえおかきくけこさし", "谷町四丁目", "(", "で", "本町", "１回"];
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let n = 0, bad = 0, first: unknown = null;
  while (n < 20000) {
    let s = ""; const L = 1 + Math.floor(rnd() * 9);
    for (let i = 0; i < L; i++) s += parts[Math.floor(rnd() * parts.length)];
    const raw = s.normalize("NFKC");
    if (raw.length > 45 || (raw.match(/乗り?換え?\s*(?:1|１|一)\s*回/g) ?? []).length !== 1) continue;
    n++;
    if (JSON.stringify(oldOf(raw)) !== JSON.stringify(newOf(raw))) { bad++; first ??= { raw, old: oldOf(raw), new: newOf(raw) }; }
  }
  t(`2万の文で違い0（違い ${bad}）`, bad === 0, first);
}

console.log("■ 長い並びでもすぐ返る");
{
  const st = ["南巽", "北巽", "小路", "新深江", "今里", "鶴橋", "谷町九丁目", "日本橋", "なんば", "桜川", "西長堀", "阿波座", "玉川", "野田阪神", "なかもず", "新金岡", "北花田", "あびこ", "長居", "西田辺", "昭和町", "天王寺", "動物園前", "大国町", "心斎橋", "本町", "淀屋橋", "梅田", "中津", "西中島南方", "新大阪", "東三国", "江坂"];
  const long = [...st, ...st, ...st, "御堂筋線", "千日前線", "御堂筋線"].join("・");
  t("380字ほどの列", long.length > 300);
  let t0 = Date.now(); readAreaPhrases(long); const ms1 = Date.now() - t0;
  t(`readAreaPhrases が 50ms 以内（${ms1}ms）`, ms1 <= 50);
  const withTail = long + "へ乗り換え1回";
  t0 = Date.now(); const m = transfer1Matches(withTail); const ms2 = Date.now() - t0;
  t(`並びの後ろに乗り換え1回でも 50ms 以内（${ms2}ms）・起点の並びを読む`, ms2 <= 50 && m.length === 1 && m[0][1].endsWith("御堂筋線"), m[0]?.[1]?.slice(-20));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
