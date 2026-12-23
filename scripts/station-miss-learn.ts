// scripts/station-miss-learn.ts — 拡張が押せなかった駅・直せなかった言葉を根で分け、学ぶ物の案を出す（読むだけが既定・LLM なし・軽い読みだけ＝昼も可）
//
// 2026-12-23 W2（竹内さん 12/23・KB 1c8fe0f8「拡張が押せへんかった駅…自己学習できる方法にしたい」・統括役の頼み）
//   読む物: search_audit_causes（station_missing／route_missing／area_unresolved の行だけ・260行ほど）・station_map（819行ほど・要る列だけ）・
//           search_audits（30日まで・JSON の要る所だけ: 押せた駅・読み戻しの駅・案内の画面の札・押せなかった駅の見本）・拡張の表（コードのまま）
//   判定は app/lib/station-miss-learn.ts（純関数・試験 app/lib/__tests__/station-miss-learn.test.ts）
//   書く物: 既定は無し。--apply-close の時だけ、後で押せた原因の行を status=fixed・fixed_in_version（その回の版）で閉じる（本番の DB を書く＝統括役か竹内さんの OK の後）
//   読み替えの表（site_station_aliases）は竹内さんの OK 待ちの新しい表なので、ここでは案（JSON）を出すだけ
// 実行: npx tsx --env-file=.env.local scripts/station-miss-learn.ts [--json=<書き出す先>] [--show=12] [--apply-close]
import { createClient } from "@supabase/supabase-js";
import { createRequire } from "module";
import { writeFileSync } from "fs";
import {
  parseCauseKey, rootOf, summarizeRoots, closeByLaterPress, aliasCandidatesOf, stationMapServable, isNotPlaceWord, linesDisjoint, oneCharSwap,
  MISS_ROOT_LABEL, MISS_ROOT_FIX, MISS_ROOT_DECISIONS, LINE_EQUIV, OUT_OF_AREA_RE,
  type MissFeatures, type ClassifiedCause, type LaterPress, type CauseLite, type MissRoot,
} from "../app/lib/station-miss-learn";
import { AREA_TOWN_WORDS, AREA_TOWN_STATIONS } from "../app/lib/area-town-words";
import { ALIASES as GEO_ALIASES } from "../app/lib/osaka-geo";

const require_ = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-require-imports */
const P = require_("../chrome-extension/realpro-guide-plan.js") as {
  stationKey(n: string): string; STATION_NAME_ALIASES: Record<string, string[]>;
};
const IT = require_("../chrome-extension/itandi-guide-plan.js") as {
  stationKeyIt(n: string): string; ITANDI_STATION_ALIAS_MAP: Record<string, string[]>;
};
const T = require_("../chrome-extension/osaka-transit.js") as {
  isKnownStation(n: string): boolean; normStation(n: string): string; linesOf(n: string): string[]; lines: Record<string, string[]>;
};
require_("../chrome-extension/resolution-core.js");
/* eslint-enable @typescript-eslint/no-require-imports */
type Resolved = { station_names?: string[]; route_ids?: unknown[]; city_codes?: unknown[]; unknown_tokens?: string[] };
const R = (globalThis as unknown as { SUMORA_RESOLUTION: {
  STATION_LINE_MAP: Record<string, string[]>; NEIGHBORHOOD_WARD_MAP: Record<string, string>; ITANDI_LINE_MAP_FILL: Record<string, string | string[]>; WARD_CODE_MAP: Record<string, unknown>;
  resolveConditionsLocal(c: Record<string, unknown>, o: { isWide: boolean; learned: unknown }): Resolved | null;
} }).SUMORA_RESOLUTION;

const arg = (k: string, d = "") => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split("=").slice(1).join("=");
const has = (k: string) => process.argv.includes(`--${k}`);
const SHOW = Number(arg("show", "12")) || 12;
const DAY = 86_400_000;

type SmRow = { token: string; realpro_lines: string[] | null; itandi_lines: string[] | null; source: string | null; confidence: number | null };
type AuditRow = {
  run_id: string; created_at: string; site: string | null; status: string | null; ext_version: string | null; checks: Array<{ cause_key?: string }> | null;
  ok: string[] | null; fs: string[] | null; gs: { page_labels?: string[] } | null; sm: Array<{ name: string; label_count?: number; sample?: string[] }> | null;
};

const BUILDING_HIDE = /(メゾン|カシータ|ハイツ|マンション|レジデンス|コーポ|ハイム|ヴィラ|パレス|コート|ガーデン|アパート|荘$|ビル$)/;
/** 報告に出す名前（物件名は出さない） */
const safeName = (n: string) => (BUILDING_HIDE.test(n) ? "（物件名）" : n);
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);

(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const since30 = new Date(Date.now() - 30 * DAY).toISOString();
  const [cq, sq, aq] = await Promise.all([
    sb.from("search_audit_causes").select("cause_key, site, count_total, count_7d, first_seen, last_seen, status, fixed_in_version")
      .or("cause_key.like.station_missing:%,cause_key.like.route_missing:%,cause_key.like.area_unresolved:%").limit(2000),
    sb.from("station_map").select("token, realpro_lines, itandi_lines, source, confidence").limit(5000),
    sb.from("search_audits").select("run_id, created_at, site, status, ext_version, ok:filled->stations_ok, fs:filled->form->stations, gs:filled->guide_stations, sm:filled->stations_missing, checks")
      .gte("created_at", since30).order("created_at").limit(2000),
  ]);
  for (const q of [cq, sq, aq]) if (q.error) throw new Error(q.error.message);
  const causes = (cq.data ?? []) as CauseLite[];
  const sm = (sq.data ?? []) as SmRow[];
  const audits = (aq.data ?? []) as AuditRow[];
  const smBy = new Map(sm.map((r) => [r.token, r] as const));

  // ── 30日で押せた駅（閉じる証拠）・リアプロの画面の札の辞書（読み替えの候補） ──
  const presses: LaterPress[] = audits.filter((a) => a.site).map((a) => ({
    at: a.created_at, site: String(a.site), ext_version: a.ext_version, run_id: a.run_id, pressed: [...new Set([...arr(a.ok), ...arr(a.fs)])],
  }));
  const rpLabels = new Set<string>();
  for (const a of audits.filter((x) => x.site === "realpro")) {
    arr(a.fs).forEach((s) => rpLabels.add(s));
    arr(a.gs?.page_labels).forEach((s) => rpLabels.add(s));
    for (const m of a.sm ?? []) arr(m.sample).forEach((s) => rpLabels.add(s));
  }
  const samplesOf = new Map<string, string[]>();
  for (const a of audits) for (const m of a.sm ?? []) if (m?.name) samplesOf.set(`${a.site}:${m.name}`, [...(samplesOf.get(`${a.site}:${m.name}`) ?? []), ...arr(m.sample)]);

  // ── 拡張の表（今のコード） ──
  const itandiLineNames = new Set<string>();
  const itToRp = new Map<string, string>();
  for (const [rp, v] of Object.entries(R.ITANDI_LINE_MAP_FILL)) for (const it of Array.isArray(v) ? v : [v]) { itandiLineNames.add(it); if (!itToRp.has(it)) itToRp.set(it, rp); }
  const graphStations = new Set<string>(); for (const ss of Object.values(T.lines)) ss.forEach((s) => graphStations.add(s));
  // 配る口の守りのあと（stationMapServable）に拡張が持つ「学んだ駅」
  const learnedServable = { wards: {}, lineOrder: {}, stations: Object.fromEntries(sm.filter(stationMapServable).map((r) => [r.token, { ward: null, realpro_lines: arr(r.realpro_lines), itandi_lines: arr(r.itandi_lines), reins_line: null }])) };
  const learnedNow = { wards: {}, lineOrder: {}, stations: Object.fromEntries(sm.map((r) => [r.token, { ward: null, realpro_lines: arr(r.realpro_lines), itandi_lines: arr(r.itandi_lines), reins_line: null }])) };
  const resolveWith = (learned: unknown, w: string) => R.resolveConditionsLocal({ desired_area: w }, { isWide: false, learned }) ?? {};
  const placeFrom = (r: Resolved, w: string) => !arr(r.unknown_tokens).includes(w) && (arr(r.station_names).length + arr(r.route_ids).length + arr(r.city_codes).length) > 0;

  // 同じ駅の別の字（osaka-geo の別名の表を逆に引く・あびこ⇔我孫子）
  const ALT_NAMES = new Map<string, string[]>();
  for (const [alias, canon] of Object.entries(GEO_ALIASES)) ALT_NAMES.set(canon, [...(ALT_NAMES.get(canon) ?? []), alias]);
  // 同じ回（サイト・路線・最後に出た分）に押せなかった駅の数
  const BATCH = new Map<string, number>();
  for (const c of causes) { const q = parseCauseKey(c.cause_key); if (q.kind !== "station_missing") continue; const k = `${q.site}|${q.line ?? "-"}|${String(c.last_seen ?? "").slice(0, 16)}`; BATCH.set(k, (BATCH.get(k) ?? 0) + 1); }
  const GEO_PREFIX_RE = /^(大阪メトロ|地下鉄|JR|阪急|阪神|京阪|近鉄|南海|北大阪急行|北急|大阪モノレール|モノレール|能勢電|阪堺)/;
  const keyOfSite = (site: string) => (site === "itandi" ? IT.stationKeyIt : P.stationKey);
  const siteAliasOf = (site: string, n: string): string[] => {
    if (site === "itandi") return (IT.ITANDI_STATION_ALIAS_MAP[n] ?? []).filter((x) => x !== n);
    const k = P.stationKey(n); const out = [...(P.STATION_NAME_ALIASES[k] ?? []), ...(P.STATION_NAME_ALIASES[k.replace(/^JR/, "")] ?? [])];
    if (/^JR./.test(k)) out.push(k.slice(2));
    return out;
  };

  const featuresOf = (c: CauseLite): MissFeatures | null => {
    const p = parseCauseKey(c.cause_key);
    if (!p.kind) return null;
    const name = p.name;
    const site = p.site;
    const row = smBy.get(name) ?? null;
    const isStation = name !== "all" && T.isKnownStation(name);
    const canonical = isStation ? T.normStation(name) : name;
    const servedLines = row && stationMapServable(row) ? arr(row.realpro_lines) : [];
    const ourLines = servedLines.length ? servedLines : (R.STATION_LINE_MAP[name] ?? R.STATION_LINE_MAP[canonical] ?? []);
    const graphLines = isStation ? T.linesOf(name) : [];
    const k = keyOfSite(site)(name);
    // 字の形の違い: サイトの鍵で字が変わる（全角・丁目の数字）・ヶ/ケ・リアプロは「JR」の有無（おおさか東線の札は JR が付かない・realpro-guide-plan altKeys）
    const notation = k !== name || /[ケヶヵ]/.test(name) || /\d(?=丁目)/.test(name) || (site === "realpro" && /^JR./.test(k));
    const siteAlias = siteAliasOf(site, name).length > 0;
    const samples = samplesOf.get(`${site}:${name}`) ?? [];
    const sampleLines = new Set(samples.flatMap((s) => T.linesOf(s)));
    const otherListShown = samples.length > 0 && graphLines.length > 0 ? !graphLines.some((l) => sampleLines.has(l)) : undefined;
    const triedRp = p.line ? (itToRp.get(p.line) ?? p.line) : null;
    // 誤字＝自分の表（station_map）がその字の行を駅として持っていて、路線図は別の名前に直す（香花園→香櫨園）。お客様の言い方（阪神尼崎・天六）は誤字にしない
    const typo = String(row?.source ?? "").startsWith("typo:")
      || (!!row && stationMapServable(row) && isStation && !graphStations.has(name) && oneCharSwap(P.stationKey(name), P.stationKey(canonical)));
    const readingAlias = !!GEO_ALIASES[name] || !!P.STATION_NAME_ALIASES[name];
    const wardShort = !isStation && !!R.WARD_CODE_MAP[`大阪市${name.replace(/区$/, "")}区`];
    // サイトの札になりうる別の字だけ（略称＝2字以上短い・会社名の前置きは札にならない）
    const altNames = isStation ? (ALT_NAMES.get(canonical) ?? []).filter((x) => x !== name && x.length >= canonical.length - 1 && !GEO_PREFIX_RE.test(x) && !oneCharSwap(x, canonical)) : [];
    const batchMiss = p.kind === "station_missing" ? (BATCH.get(`${site}|${p.line ?? "-"}|${String(c.last_seen ?? "").slice(0, 16)}`) ?? 0) : 0;
    const resolvesNow = p.kind === "area_unresolved" ? placeFrom(resolveWith(learnedServable, name), name) : undefined;
    return {
      kind: p.kind, site, name, line: triedRp, isStation: isStation || siteAlias, canonical, ourLines, graphLines,
      townWord: !!(AREA_TOWN_WORDS[name] || AREA_TOWN_STATIONS[name] || R.NEIGHBORHOOD_WARD_MAP[name] || String(row?.source ?? "").startsWith("town:")),
      readsNow: notation || siteAlias, notation, resolvesNow,
      lineNameGone: p.kind === "route_missing" ? !itandiLineNames.has(name) : undefined,
      typo, outOfArea: OUT_OF_AREA_RE.test(name), otherListShown, readingAlias, wardShort, altNames, batchMiss,
    };
  };

  const classified: Array<ClassifiedCause & { f: MissFeatures }> = [];
  for (const c of causes) {
    const f = featuresOf(c);
    if (!f) continue;
    classified.push({ ...c, parsed: parseCauseKey(c.cause_key), verdict: rootOf(f), f });
  }

  // ── ① 根×サイトの数 ──
  const st = (s: string | null | undefined) => String(s ?? "");
  const open = classified.filter((c) => st(c.status) === "open");
  console.log(`■ 押せなかった駅・直せなかった言葉の原因の行 ${classified.length}種（open ${open.length}・fixed ${classified.filter((c) => c.status === "fixed").length}・ignored ${classified.filter((c) => c.status === "ignored").length}）・30日の回 ${audits.length}`);
  const rows = summarizeRoots(classified, 6);
  console.log("\n① 根×サイト（種類／回数／7日の回数／迷う数・見本）");
  for (const r of rows) console.log(`  ${MISS_ROOT_LABEL[r.root]}｜${r.site}｜${r.kinds}種／${r.times}回／7日${r.times7d}${r.unsure ? `／迷う${r.unsure}` : ""}｜${r.examples.map(safeName).join("・")}`);
  const byRoot = new Map<MissRoot, { kinds: number; times: number }>();
  for (const r of rows) { const cur = byRoot.get(r.root) ?? { kinds: 0, times: 0 }; cur.kinds += r.kinds; cur.times += r.times; byRoot.set(r.root, cur); }
  console.log("  合計: " + [...byRoot.entries()].sort((a, b) => b[1].times - a[1].times).map(([k, v]) => `${k} ${v.kinds}種/${v.times}回`).join("・"));

  // ── ①b 場所が1つも入っていない（all）の回を、押せた駅があったかで分ける（30日） ──
  const allRuns = audits.filter((a) => (a.checks ?? []).some((c) => /^area_unresolved:[a-z]+:all$/.test(String(c?.cause_key ?? ""))));
  const allPressed = allRuns.filter((a) => arr(a.ok).length + arr(a.fs).length > 0);
  console.log(`  (f) の30日の回 ${allRuns.length}: 押せた駅があった（点検の読み違い）${allPressed.length}・押す前に止まった／押せていない ${allRuns.length - allPressed.length}（うち abandoned ${allRuns.filter((a) => a.status === "abandoned").length}）`);

  // ── ①c 根ごとに、直す時に守る竹内さんの決め（W1 の指摘の帳面の検索・地図の行と突き合わせた物・lib の MISS_ROOT_DECISIONS） ──
  console.log("\n①c 直す時に守る竹内さんの決め（根ごと・KB と指摘の帳面の id）");
  for (const root of byRoot.keys()) {
    const ds = MISS_ROOT_DECISIONS[root];
    console.log(`  ${MISS_ROOT_LABEL[root]}: ${ds.length ? ds.map((d) => `${d.rule}（KB ${d.kb}・帳面 #${d.pointer}）`).join("／") : "決めは帳面に無い（迷えば竹内さんへ）"}`);
  }

  // ── ② 閉じる案（後で押せた） ──
  const closes = open.map((c) => closeByLaterPress(c, presses, keyOfSite(c.parsed.site), (n) => siteAliasOf(c.parsed.site, n))).filter((x): x is NonNullable<typeof x> => !!x);
  console.log(`\n② 後で押せたので閉じてよい行 ${closes.length}（30日の回で同じサイト・同じ駅を押せた）`);
  closes.slice(0, SHOW).forEach((x) => console.log(`  ${x.cause_key} → fixed_in_version ${x.fixed_in_version ?? "?"}（${x.at.slice(5, 16)}）`));
  const readsNowWait = open.filter((c) => c.verdict.root === "reads_now" && !closes.some((x) => x.cause_key === c.cause_key));
  console.log(`  今の読み替えで読める・押せた記録待ち ${readsNowWait.length}（note に書く案）`);

  // ── ③ 配る口の守り（学んだ駅として配ってはいけない行） ──
  const notServed = sm.filter((r) => !stationMapServable(r));
  const bySrc: Record<string, number> = {};
  for (const r of notServed) { const s = st(r.source).replace(/:.*/, ":"); bySrc[s] = (bySrc[s] ?? 0) + 1; }
  const wordsAsStationNow = open.filter((c) => (c.verdict.root === "not_place" || c.verdict.root === "place_word" || c.verdict.root === "off_area") && c.parsed.name !== "all")
    .map((c) => c.parsed.name).filter((w, i, a) => a.indexOf(w) === i);
  const becomeStationNow = wordsAsStationNow.filter((w) => arr(resolveWith(learnedNow, w).station_names).includes(w));
  const becomeStationAfter = wordsAsStationNow.filter((w) => arr(resolveWith(learnedServable, w).station_names).includes(w));
  console.log(`\n③ station_map で駅として配ってはいけない行 ${notServed.length}（${Object.entries(bySrc).map(([k, v]) => `${k}${v}`).join("・")}）`);
  console.log(`  場所でない言葉・町・対象外の言葉 ${wordsAsStationNow.length}種のうち、今の配り方だと拡張が駅にしてしまう ${becomeStationNow.length}種 → 守りのあと ${becomeStationAfter.length}種`);
  console.log(`  例: ${becomeStationNow.slice(0, 10).map(safeName).join("・")}`);
  // 実際に押しに行った: 押せなかった駅（station_missing）の名前が、配ってはいけない行にしか無い物（＝学んだ駅として配られて押しに行った）
  const notServedTok = new Map(notServed.map((r) => [r.token, st(r.source)]));
  const pressedPoison = classified.filter((c) => c.parsed.kind === "station_missing" && notServedTok.has(c.parsed.name));
  console.log(`  実際に押しに行った（押せなかった駅の名前が配ってはいけない行にある）${pressedPoison.length}種／${pressedPoison.reduce((n, c) => n + (c.count_total ?? 0), 0)}回: ${pressedPoison.slice(0, 12).map((c) => `${safeName(c.parsed.name)}（${notServedTok.get(c.parsed.name)}）`).join("・")}`);

  // ── ④ 学ぶ物の案 ──
  const lineFix = open.filter((c) => c.verdict.root === "line_master" && c.f.graphLines.length)
    .map((c) => ({ token: c.parsed.name, site: c.parsed.site, now: c.f.ourLines, graph: [...new Set(c.f.graphLines.map((l) => LINE_EQUIV[l] ?? l))], disjoint: linesDisjoint(c.f.ourLines, c.f.graphLines) }))
    .filter((x, i, a) => a.findIndex((y) => y.token === x.token) === i);
  const typoFix = open.filter((c) => c.verdict.root === "our_typo").map((c) => ({ token: c.parsed.name, canonical: c.f.canonical, servedNow: !!smBy.get(c.parsed.name) && stationMapServable(smBy.get(c.parsed.name)!) }))
    .filter((x, i, a) => a.findIndex((y) => y.token === x.token) === i);
  const notPlace = [...new Set(open.filter((c) => c.verdict.root === "not_place" && c.parsed.name !== "all").map((c) => c.parsed.name))];
  const placeWords = [...new Set(open.filter((c) => c.verdict.root === "place_word").map((c) => c.parsed.name))];
  const aliasRp = open.filter((c) => c.parsed.site === "realpro" && c.parsed.kind === "station_missing" && (c.verdict.root === "route_open" || c.verdict.root === "alias_needed"))
    .map((c) => ({ name: c.parsed.name, ...aliasCandidatesOf(c.parsed.name, [...rpLabels], P.stationKey, (n) => (T.isKnownStation(n) ? T.normStation(n) : "")) }))
    .filter((x) => !!x.sure);
  console.log(`\n④ 学ぶ物の案`);
  console.log(`  駅の路線を直す（line_master）${lineFix.length}: ${lineFix.slice(0, SHOW).map((x) => `${x.token}［今 ${x.now.join("・") || "空"} → 路線図 ${x.graph.join("・")}］`).join("／")}`);
  console.log(`  自分の表の誤字（our_typo）${typoFix.length}: ${typoFix.map((x) => `${x.token}→${x.canonical}${x.servedNow ? "（今も駅として配っている）" : ""}`).join("・")}`);
  console.log(`  場所でない言葉（not_place・条件の読みで止める）${notPlace.length}種`);
  console.log(`  場所の言葉で表に無い（place_word・町／略称／路線名／市区）${placeWords.length}種: ${placeWords.slice(0, 20).map(safeName).join("・")}`);
  console.log(`  リアプロの札の読み替え（30日の画面の札 ${rpLabels.size}字から・路線図の正式名が同じ札が1つだけの物）${aliasRp.length}: ${aliasRp.slice(0, SHOW).map((x) => `${x.name}→${x.sure}`).join("／") || "なし"}`);
  const altAsk = open.filter((c) => c.verdict.root === "alias_needed" && c.f.altNames?.length).map((c) => `${c.parsed.site}:${c.parsed.name}（${c.f.altNames!.slice(0, 3).join("・")}?）`);
  if (altAsk.length) console.log(`  サイトの札が別の字かもしれない駅（聞く・画面で確かめる）${altAsk.length}: ${altAsk.slice(0, SHOW).join("・")}`);

  // ── ⑤ 迷う物（竹内さんに聞く候補・おすすめ付き） ──
  const unsure = open.filter((c) => !c.verdict.sure);
  const qByRoot = new Map<MissRoot, string[]>();
  for (const c of unsure) qByRoot.set(c.verdict.root, [...(qByRoot.get(c.verdict.root) ?? []), `${c.parsed.site}:${safeName(c.parsed.name)}`]);
  console.log(`\n⑤ 迷う物 ${unsure.length}（根ごとに1つの問いにまとめる）`);
  for (const [root, names] of qByRoot) console.log(`  ${MISS_ROOT_LABEL[root]} ${names.length}: ${names.slice(0, 12).join("・")}${names.length > 12 ? ` ほか${names.length - 12}` : ""}\n    おすすめ: ${MISS_ROOT_FIX[root]}`);

  const out = arg("json");
  if (out) {
    writeFileSync(out, JSON.stringify({
      at: new Date().toISOString(), counts: rows, closes, readsNowWait: readsNowWait.map((c) => c.cause_key),
      notServed: { total: notServed.length, bySource: bySrc, wordsAsStationNow: becomeStationNow.map(safeName), afterGuard: becomeStationAfter.map(safeName) },
      learn: { lineFix, typoFix, notPlace: notPlace.map(safeName), placeWords: placeWords.map(safeName), aliasRp },
      unsure: Object.fromEntries(qByRoot),
      classified: classified.map((c) => ({ cause_key: c.parsed.kind === "area_unresolved" && isNotPlaceWord(c.parsed.name) && BUILDING_HIDE.test(c.parsed.name) ? `${c.parsed.kind}:${c.parsed.site}:（物件名）` : c.cause_key, root: c.verdict.root, sure: c.verdict.sure, why: c.verdict.why, times: c.count_total, d7: c.count_7d, last: c.last_seen })),
    }, null, 1));
    console.log(`\n書き出した: ${out}`);
  }

  if (has("apply-close")) {
    let n = 0;
    for (const x of closes) {
      const { error } = await sb.from("search_audit_causes").update({ status: "fixed", fixed_in_version: x.fixed_in_version, fixed_at: new Date().toISOString(), note: `後で押せた（${x.run_id}・${x.at.slice(0, 16)}・station-miss-learn）` })
        .eq("cause_key", x.cause_key).eq("status", "open");
      if (error) console.error(`閉じられない ${x.cause_key}: ${error.message}`); else n++;
    }
    console.log(`閉じた: ${n}/${closes.length}`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
