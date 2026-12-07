// app/lib/__tests__/resolve-area-known.test.ts
// 2026-12-05 作業員D: resolve-area は駅を58個以上並べた desired_area で realpro の駅が0個になった（Haiku の JSON が max_tokens で切れた）。
//   名簿に当たる駅は LLM の前に決まった計算で駅に直し、直らない語だけ LLM に渡す。駅が100・150個でも全部名簿の側で読めることを固定する。
import { splitKnownStations, lookupNames, tokensForLlm, isPureList } from "../resolve-area-known";
import { STATION_LINES, normStation } from "../osaka-geo";
import { prefOfStation } from "../station-direct";

let passed = 0, failed = 0;
function t(name: string, ok: boolean, info?: unknown) {
  if (ok) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (info !== undefined ? "  " + JSON.stringify(info).slice(0, 300) : "")); }
}
// resolve-area の parseTokens と同じ分け方（「・」で分けて「駅」を外す）
const tokensOf = (s: string) => s.split(/[、・,/\s　〜～]+/).map((x) => x.replace(/駅|周辺|付近|近く|近辺|沿線|エリア|あたり/g, "").trim()).filter((x) => x.length >= 2);

const osaka = [...STATION_LINES.keys()].filter((s) => prefOfStation(s) === "大阪府" && s.length >= 2 && !/[都道府県市区郡]/.test(s));
for (const n of [62, 100, 150]) {
  const list = osaka.slice(0, n);
  const text = list.map((s) => `${s}駅`).join("・");
  const toks = tokensOf(text);
  const { known, rest } = splitKnownStations(toks);
  t(`${n}駅の列: 全部が名簿の駅（${known.length}/${toks.length}）`, known.length === toks.length && rest.length === 0, rest.slice(0, 5));
  const got = new Set(lookupNames(known));
  t(`${n}駅の列: 全部直れば LLM に渡す語は0（LLM を呼ばない）`, tokensForLlm(toks, got).length === 0);
}

console.log("■ 文脈の要る語は LLM に残す");
{
  const toks = tokensOf("梅田駅・なんば駅・守口市駅・梅田から20分圏内・茨木市");
  const { known, rest } = splitKnownStations(toks);
  t("梅田・なんばは名簿", known.includes("梅田") && known.includes("なんば"));
  t("守口市・茨木市（駅か地域か）と通勤の言い方は LLM", ["守口市", "茨木市", "梅田から20分圏内"].every((x) => rest.includes(x)), rest);
  const got = new Set(["梅田"]);
  t("直らなかった名簿の語（なんば）も LLM に戻す", JSON.stringify(tokensForLlm(toks, got)) === JSON.stringify(["なんば", "守口市", "梅田から20分圏内", "茨木市"]), tokensForLlm(toks, got));
}
t("表記の揺れ（難波）は寄せた形でも問い合わせる", lookupNames(["難波"]).includes(normStation("難波")) && lookupNames(["難波"]).includes("難波"));
t("名簿に無い語は名簿にしない", splitKnownStations(["すい所", "梅田に出"]).known.length === 0);

console.log("■ 名前と区切りだけの文の時だけ LLM を呼ばない（直近150人の比べ 12/05）");
for (const [txt, want] of [
  ["京橋駅・桜ノ宮駅・天満駅", true], ["都島駅・桜ノ宮駅・京橋", true],
  ["中央区(日本橋近く)・天王寺・谷町9丁目", false], ["環状線エリア・桜川・なんば・谷町九丁目エリア", false],
  ["なんば周辺", false], ["難波駅・梅田駅まで電車で30分以内", false],
] as const) t(`${txt} → ${want ? "呼ばない" : "全文を LLM"}`, isPureList(txt, tokensOf(txt)) === want);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
