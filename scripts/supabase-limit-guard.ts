/**
 * supabase の読みの 1,000行切れの関所（名簿との比べ）
 *
 * 2026-12-24 作業員W1（KB 4dfe36db・統括役の頼み「戻らない関所」）:
 *   .limit(N>1000)／.range(0, 1999) は PostgREST の max-rows で 1,000行に静かに切れる。
 *   名簿 scripts/lib/supabase-limit-allow.json（「ファイル|表」ごとの数）と違えば落とす: 増えた＝直す／減った＝同じコミットで --tighten（12/24 統括役「下げていない時も落とす」）。
 *   直し方: scripts は scripts/lib/fetch-all-rows.ts の fetchAllRows／fetchAllRowsResult、app は app/lib/read-all-rows.ts の readRowsUpTo（.order("id").range(a, b)）。
 *   12/24 統括役「関所を正本に」: 2つ目の種類「頁なし」（大きな10表の limit も range も無い select・名簿の鍵「ファイル|表|頁なし」）も数える。
 *   hazard-audit (b) は自分で数えず、この関所の結果（名簿どおりか・増減の数）を1行で出す。
 *
 *   npx tsx scripts/supabase-limit-guard.ts            名簿と比べる（増えた・減ったで exit 1）
 *   npx tsx scripts/supabase-limit-guard.ts --list     今の場所を全部出す（--table=work_items・--kind=nolimit|limit|range|limit1000 で絞る）
 *   2026-12-25 W2: 3つ目の種類「1000ちょうど」（.limit(1000) ちょうど・鍵「ファイル|表|1000ちょうど」・統括役 12/25 の決め）
 *   npx tsx scripts/supabase-limit-guard.ts --tighten  減った所だけ名簿を下げて書き直す（上げない・足さない）
 *   試験: npx tsx scripts/lib/__tests__/supabase-limit-guard.test.ts
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scanRepo, guardVerdictOf, tightenAllow, countByKey, kindCountsOf, ALLOW_REL, type AllowList } from "./lib/supabase-limit-scan";

const ROOT = join(__dirname, "..");
export const ALLOW_PATH = join(ROOT, ALLOW_REL);
const argv = process.argv.slice(2);
const has = (k: string) => argv.includes(`--${k}`);
const val = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);

type AllowFile = { _note: string; sites: AllowList };
const readAllow = (): AllowFile => JSON.parse(readFileSync(ALLOW_PATH, "utf8")) as AllowFile;
const writeAllow = (sites: AllowList) => {
  const note = "1,000行切れの名簿（2026-12-24 作業員W1・KB 4dfe36db）。「ファイル|表」ごとの .limit(1000超)・.range(1000行超) の数と、「ファイル|表|頁なし」ごとの大きな10表の limit も range も無い select の数と、「ファイル|表|1000ちょうど」ごとの .limit(1000) ちょうどの数（2026-12-25 作業員W2・統括役の決め・その日の場所を1回だけ足した土台）。減らした時は同じコミットで --tighten で下げる（下げないと関所が落ちる）・手で上げない／足さない。";
  writeFileSync(ALLOW_PATH, `${JSON.stringify({ _note: note, sites }, null, 1)}\n`);
};

const sites = scanRepo(ROOT);
if (has("init")) {
  if (existsSync(ALLOW_PATH)) { console.error("名簿はもうある（足すのは禁止・下げるのは --tighten）"); process.exit(1); }
  const m = countByKey(sites);
  writeAllow(m);
  console.log(`名簿を作った: ${sites.length}か所・${Object.keys(m).length}行`);
} else if (has("list")) {
  const t = val("table"), k = val("kind");
  for (const s of sites.filter((x) => (!t || x.table === t) && (!k || x.kind === k))) console.log(`${s.file}:${s.line}\t${s.table}\t${s.kind === "nolimit" ? "頁なし" : s.kind === "limit1000" ? "1000ちょうど" : `${s.kind}(${s.n})`}`);
} else if (has("tighten")) {
  const before = readAllow().sites;
  const after = tightenAllow(sites, before);
  writeAllow(after);
  const sum = (a: AllowList) => Object.values(a).reduce((x, y) => x + y, 0);
  console.log(`名簿を下げた: ${sum(before)} → ${sum(after)}か所`);
} else {
  const v = guardVerdictOf(sites, readAllow().sites);
  for (const l of v.lines) console.log(l);
  const kc = kindCountsOf(sites);
  console.log(`今 ${sites.length}か所（1000超 ${kc.over}・頁なし ${kc.nolimit}・1000ちょうど ${kc.at1000}）・増えた ${v.grew}・減った ${v.shrank}${v.ok ? "・名簿どおり" : ""}`);
  if (!v.ok) process.exit(1);
}
