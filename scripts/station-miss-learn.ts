// scripts/station-miss-learn.ts — 拡張が押せなかった駅・直せなかった言葉を根で分け、学ぶ物の案を出す（読むだけが既定・LLM なし・軽い読みだけ＝昼も可）
//
// 2026-12-23 W2（竹内さん 12/23・KB 1c8fe0f8「拡張が押せへんかった駅…自己学習できる方法にしたい」・統括役の頼み）
//   読む物: search_audit_causes（station_missing／route_missing／area_unresolved の行だけ・260行ほど）・station_map（819行ほど・要る列だけ）・
//           search_audits（既定30日まで・--since=YYYY-MM-DD でその日から＝読むだけ・夜だけ・JSON の要る所だけ: 押せた駅・読み戻しの駅・案内の画面の札・押せなかった駅の見本）・拡張の表（コードのまま）
//   判定は app/lib/station-miss-learn.ts（純関数・試験 app/lib/__tests__/station-miss-learn.test.ts）
//   書く物: 既定は無し（⑥ に確かな3つの案を出すだけ）。
//     2026-12-26 W2（#1445・竹内さん 12/26「はい、聞かずに入れる（おすすめ）」KB b7a0c71e）: --apply-sure で確かな3つだけ当てる（案と控えは app/lib/station-learn-apply.ts）
//       ① 路線図の駅並びと合う路線の直し（station_map・印 miss_learn:MMDD）② コードの表にある誤字の印（station_map・source typo:正しい駅）③ 後で同じサイトで押せた原因の行を閉じる
//       当てる前に前の値を控える（<exam-cache>/station-learn/apply-<id>.json・1行ずつ結果を足す）→ 戻す道は --revert=<id> の1つ（今の値が当ての後のままの行だけ）
//       1回 --max（既定 20）を超える案は1つも当てない・前に戻した物は2度と当てない・STATION_LEARN_APPLY=off で案だけ（止める）
//       毎朝の鎖（exam-night-jobs の STATION_LEARN_MORNING_STEP）が回す・点検 station_learn_closing が 閉じた／直した／戻した を数える
//     2026-12-26 昼（統括役の足し・竹内さんの答え 問い d596a38e・KB bd51a29b）: 竹内さんが所在地と決めた町の語（area-town-words AREA_TOWN_WARDS・柏里・野里・花川→西淀川区）も
//       ④ 配る表 region_map に語→区の1行（印 owner:<KB>・priority 100）⑤ station_map のその語の行に町の印（town:<区>）を同じ道で当てる（控え・戻す道は同じ）
//     2026-12-26 昼（統括役の足し・竹内さんの答え 問い 461b7e11「はい、学ばない（おすすめ）」・KB a56c86d6）: 大阪の外の駅・区（京都・神戸・名古屋 等・三ノ宮と尼崎は除く）の
//       押せなかった原因の行（open）を ⑥ status ignored にする（外れに数えない・学ばない・読みは station-learn-apply.outsideOsakaOf・控えと戻す道は同じ）。
//       竹内さんへの問いの答え待ちの語（PENDING_OWNER_TOKENS）はどの種類も当てない（昭和区は 12/26 昼に答え ef2dd425 が来て表から消した）
//     2026-12-26 昼（統括役の足し・竹内さんの答え 問い 72a522ea「駅でない印を付けて残す（おすすめ）」・KB ef2dd425）: AI が駅として学んだ行が駅でない語の時
//       ⑦ station_map のその行を消さず source not_station・確かさ 0 に（路線の列は元のまま・竹内さんが決めた語 OWNER_NOT_STATION の AI の学びの行だけ・控えと戻す道は同じ）。
//       ⑦' 同じ型（根が大阪の外・場所でない言葉と確かに分かった語の AI の学びの行）は当てずに「統括役へ」として止めた物に出す（朝の1行に数が出る）
//     --apply-close は --apply-sure --only=close と同じ（前の書き方・控えあり）
//   読み替えの表（site_station_aliases）は竹内さんの OK 待ちの新しい表なので、ここでは案（JSON）を出すだけ。迷う物（町→駅・名前だけでは大阪の外と分からない駅・消すしかない行）は今まで通り聞く
//   2026-12-28 作業員W2（台帳 #2022・竹内さん 12/28 14時台の答え「作る（オススメ）」・KB d58ff188 の決め「…スタッフが手で押した記録やサイトの札から学んで貯める表 site_station_aliases を作る…」・
//     統括役 12/28 14時台「学ぶ所…スイッチは既定 off（本番に書くのは統括役が on にしてから）。確かな物だけ書く（1回だけの物・駅の表に無い名は書かない）」）:
//     ⑦ 読み替えの表: その回の押せなかった駅（案内の missing・自動の stations_missing）と画面の札（page_labels・見本 sample）・人の回にスタッフが押した札
//     （form.stations・前の自動の回の印 filled.prev_run_id＝拡張の頼み 14章 ②）から、確かな物だけを表 site_station_aliases に書く（app/lib/site-station-aliases.ts）。
//     書くのは --apply-sure（毎朝の鎖）か --apply-alias で、スイッチ SITE_STATION_ALIAS_LEARN（段で読む・既定 off）が on・表が読める時だけ。書く前に控え
//     （<exam-cache>/station-learn/alias-<id>.json）・戻す道は --revert-alias=<id>（--yes で書く・書いた行は is_current=false＝消さない・数を直した行は前の値へ）
// 実行: npx tsx --env-file=.env.local scripts/station-miss-learn.ts [--json=<書き出す先>] [--show=12] [--since=YYYY-MM-DD（読むだけ・夜だけ）] [--apply-sure [--max=20] [--only=line,typo,close,ward,town,ignore,not_station]] [--revert=<sml-…> [--yes]]
import { createClient } from "@supabase/supabase-js";
import { createRequire } from "module";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import {
  parseCauseKey, rootOf, summarizeRoots, closeByLaterPress, aliasCandidatesOf, stationMapServable, isNotPlaceWord, linesDisjoint, oneCharSwap, kanjiTypoSwap,
  MISS_ROOT_LABEL, MISS_ROOT_FIX, MISS_ROOT_DECISIONS, LINE_EQUIV, OUT_OF_AREA_RE,
  type MissFeatures, type ClassifiedCause, type LaterPress, type CauseLite, type MissRoot,
} from "../app/lib/station-miss-learn";
import {
  planSureApply, journalOf, parseApplyJournal, revertDecisionOf, foldSummary, parseSummary, changeKeyOf, countByKind, applyIdOf, codeTableTypoOf, sureApplyLine, outsideOsakaOf, zeroKinds,
  STATION_LEARN_DIR, STATION_LEARN_SUMMARY_FILE, STATION_LEARN_MAX_DEFAULT, SURE_KINDS,
  type SureChange, type SureKind, type ChangeResult, type ApplyJournal, type StationLearnSummary, type LineFixInput, type TypoInput, type CauseRowLite,
  type TownWardInput, type RegionRowLite, type OutsideInput, type NotStationInput, type NotStationSuspect, OWNER_NOT_STATION,
} from "../app/lib/station-learn-apply";
import { AREA_TOWN_WORDS, AREA_TOWN_STATIONS, AREA_TOWN_WARDS } from "../app/lib/area-town-words";
import { ALIASES as GEO_ALIASES, stationKeyOf } from "../app/lib/osaka-geo";
import {
  aliasEvidenceOf, aliasInsertRowOf, aliasLearnPlanOf, aliasPairsOf, aliasPlanLine, CODE_SEED_ALIASES, SITE_STATION_ALIAS_LEARN, SITE_STATION_ALIAS_TABLE,
  type AliasPlan, type AliasRow, type AliasRun, type AliasSite,
} from "../app/lib/site-station-aliases";
import { loadSwitchStageCtx, runWithSwitchStage, stagedOn } from "../app/lib/switch-stage";
import { fetchAllRows, fetchAllRowsResult, type PageResult } from "./lib/fetch-all-rows";
import { examCacheRoot } from "./lib/llm-cassette";
import { stationLearnWindowOf } from "./lib/station-learn-window";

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

type SmRow = { token: string; realpro_lines: string[] | null; itandi_lines: string[] | null; reins_line: string | null; source: string | null; confidence: number | null };
type CauseRow = CauseLite & { fixed_in_version?: string | null; fixed_at?: string | null; note?: string | null };
type AuditRow = {
  run_id: string; created_at: string; site: string | null; status: string | null; ext_version: string | null; checks: Array<{ cause_key?: string }> | null;
  ok: string[] | null; fs: string[] | null; gs: { page_labels?: string[]; missing?: string[]; lines?: string[] } | null; sm: Array<{ name: string; label_count?: number; sample?: string[] }> | null;
  /** 2026-12-28 #2022: 人の回の前の自動の回（拡張の頼み 14章 ②・まだ来ていない） */
  prev?: unknown;
};

const BUILDING_HIDE = /(メゾン|カシータ|ハイツ|マンション|レジデンス|コーポ|ハイム|ヴィラ|パレス|コート|ガーデン|アパート|荘$|ビル$)/;
/** 報告に出す名前（物件名は出さない） */
const safeName = (n: string) => (BUILDING_HIDE.test(n) ? "（物件名）" : n);
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);

(async () => {
  // 2026-12-28 作業員W2（#2022 ⑦ の 9/28 からの数え直し）: 読む窓は既定30日のまま（引数が無ければ出力も1字も変わらない）。--since=YYYY-MM-DD は読むだけ・夜だけ
  //   （窓と門は scripts/lib/station-learn-window.ts）。統括役 12/28「22時より後に読むだけ（LLM 0・書かない）で回してください」→ 書く・戻すの引数と一緒・昼なら DB に触る前に止める
  const win = stationLearnWindowOf(arg("since"), Date.now(), { writeAsked: has("apply-sure") || has("apply-alias") || has("apply-close") || !!arg("revert") || !!arg("revert-alias"), bareSince: has("since") });
  if (!win.ok) { console.error(win.error); process.exit(1); }
  const sinceIso = win.iso, winLabel = win.label;
  if (win.since) console.log(`読む窓: ${winLabel}（--since=${win.since}・読むだけ・書かない）`);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  // 2026-12-26 W2（#1445）: 1,000行で黙って切れる .limit(N) をやめて頁で全部読む（統括役 12/26「.limit(1000) は使わず fetchAllRows で」）
  const [causes, sm, audits] = await Promise.all([
    fetchAllRows<CauseRow>((a, b) => sb.from("search_audit_causes").select("cause_key, site, count_total, count_7d, first_seen, last_seen, status, fixed_in_version, fixed_at, note")
      .or("cause_key.like.station_missing:%,cause_key.like.route_missing:%,cause_key.like.area_unresolved:%").order("cause_key").range(a, b), { label: "search_audit_causes" }),
    fetchAllRows<SmRow>((a, b) => sb.from("station_map").select("token, realpro_lines, itandi_lines, reins_line, source, confidence").order("token").range(a, b), { label: "station_map" }),
    fetchAllRows<AuditRow>((a, b) => sb.from("search_audits").select("run_id, created_at, site, status, ext_version, ok:filled->stations_ok, fs:filled->form->stations, gs:filled->guide_stations, sm:filled->stations_missing, prev:filled->prev_run_id, checks")
      .gte("created_at", sinceIso).order("created_at").order("run_id").range(a, b) as unknown as PromiseLike<PageResult<AuditRow>>, { label: "search_audits" }), // 2026-12-26 統括役: JSON の欄（filled->…）の型が Json になり AuditRow と合わない tsc の誤り（TS2322）→ 他の台本と同じ付け替え・動きは同じ
  ]);
  const smBy = new Map(sm.map((r) => [r.token, r] as const));

  // ── 窓（既定30日）で押せた駅（閉じる証拠）・リアプロの画面の札の辞書（読み替えの候補） ──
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
    // 拡張の組み込みの表（拡張は学んだ表より先に見る・resolution-core _stationLines）。ourLines は DB を先に見る（学びの表の値）
    const codeLines = arr(R.STATION_LINE_MAP[name] ?? R.STATION_LINE_MAP[canonical]);
    const ourLines = servedLines.length ? servedLines : codeLines;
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
      || (!!row && stationMapServable(row) && isStation && !graphStations.has(name) && kanjiTypoSwap(P.stationKey(name), P.stationKey(canonical)));
    const readingAlias = !!GEO_ALIASES[name] || !!P.STATION_NAME_ALIASES[name];
    const wardShort = !isStation && !!R.WARD_CODE_MAP[`大阪市${name.replace(/区$/, "")}区`];
    // サイトの札になりうる別の字だけ（略称＝2字以上短い・会社名の前置きは札にならない）
    const altNames = isStation ? (ALT_NAMES.get(canonical) ?? []).filter((x) => x !== name && x.length >= canonical.length - 1 && !GEO_PREFIX_RE.test(x) && !oneCharSwap(x, canonical)) : [];
    const batchMiss = p.kind === "station_missing" ? (BATCH.get(`${site}|${p.line ?? "-"}|${String(c.last_seen ?? "").slice(0, 16)}`) ?? 0) : 0;
    const resolvesNow = p.kind === "area_unresolved" ? placeFrom(resolveWith(learnedServable, name), name) : undefined;
    return {
      kind: p.kind, site, name, line: triedRp, isStation: isStation || siteAlias, canonical, ourLines, graphLines,
      townWord: !!(AREA_TOWN_WORDS[name] || AREA_TOWN_STATIONS[name] || AREA_TOWN_WARDS[name] || R.NEIGHBORHOOD_WARD_MAP[name] || String(row?.source ?? "").startsWith("town:")),
      readsNow: notation || siteAlias, notation, resolvesNow,
      lineNameGone: p.kind === "route_missing" ? !itandiLineNames.has(name) : undefined,
      typo, outOfArea: OUT_OF_AREA_RE.test(name), outsideOsaka: outsideOsakaOf(name) ?? undefined, otherListShown, readingAlias, wardShort, altNames, batchMiss, codeLines,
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
  console.log(`■ 押せなかった駅・直せなかった言葉の原因の行 ${classified.length}種（open ${open.length}・fixed ${classified.filter((c) => c.status === "fixed").length}・ignored ${classified.filter((c) => c.status === "ignored").length}）・${winLabel}の回 ${audits.length}`);
  const rows = summarizeRoots(classified, 6);
  console.log("\n① 根×サイト（種類／回数／7日の回数／迷う数・見本）");
  for (const r of rows) console.log(`  ${MISS_ROOT_LABEL[r.root]}｜${r.site}｜${r.kinds}種／${r.times}回／7日${r.times7d}${r.unsure ? `／迷う${r.unsure}` : ""}｜${r.examples.map(safeName).join("・")}`);
  const byRoot = new Map<MissRoot, { kinds: number; times: number }>();
  for (const r of rows) { const cur = byRoot.get(r.root) ?? { kinds: 0, times: 0 }; cur.kinds += r.kinds; cur.times += r.times; byRoot.set(r.root, cur); }
  console.log("  合計: " + [...byRoot.entries()].sort((a, b) => b[1].times - a[1].times).map(([k, v]) => `${k} ${v.kinds}種/${v.times}回`).join("・"));

  // ── ①b 場所が1つも入っていない（all）の回を、押せた駅があったかで分ける（窓・既定30日） ──
  const allRuns = audits.filter((a) => (a.checks ?? []).some((c) => /^area_unresolved:[a-z]+:all$/.test(String(c?.cause_key ?? ""))));
  const allPressed = allRuns.filter((a) => arr(a.ok).length + arr(a.fs).length > 0);
  console.log(`  (f) の${winLabel}の回 ${allRuns.length}: 押せた駅があった（点検の読み違い）${allPressed.length}・押す前に止まった／押せていない ${allRuns.length - allPressed.length}（うち abandoned ${allRuns.filter((a) => a.status === "abandoned").length}）`);

  // ── ①c 根ごとに、直す時に守る竹内さんの決め（W1 の指摘の帳面の検索・地図の行と突き合わせた物・lib の MISS_ROOT_DECISIONS） ──
  console.log("\n①c 直す時に守る竹内さんの決め（根ごと・KB と指摘の帳面の id）");
  for (const root of byRoot.keys()) {
    const ds = MISS_ROOT_DECISIONS[root];
    console.log(`  ${MISS_ROOT_LABEL[root]}: ${ds.length ? ds.map((d) => `${d.rule}（KB ${d.kb}・帳面 #${d.pointer}）`).join("／") : "決めは帳面に無い（迷えば竹内さんへ）"}`);
  }

  // ── ② 閉じる案（後で押せた） ──
  const closes = open.map((c) => closeByLaterPress(c, presses, keyOfSite(c.parsed.site), (n) => siteAliasOf(c.parsed.site, n))).filter((x): x is NonNullable<typeof x> => !!x);
  console.log(`\n② 後で押せたので閉じてよい行 ${closes.length}（${winLabel}の回で同じサイト・同じ駅を押せた）`);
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
  console.log(`  リアプロの札の読み替え（${winLabel}の画面の札 ${rpLabels.size}字から・路線図の正式名が同じ札が1つだけの物）${aliasRp.length}: ${aliasRp.slice(0, SHOW).map((x) => `${x.name}→${x.sure}`).join("／") || "なし"}`);
  const altAsk = open.filter((c) => c.verdict.root === "alias_needed" && c.f.altNames?.length).map((c) => `${c.parsed.site}:${c.parsed.name}（${c.f.altNames!.slice(0, 3).join("・")}?）`);
  if (altAsk.length) console.log(`  サイトの札が別の字かもしれない駅（聞く・画面で確かめる）${altAsk.length}: ${altAsk.slice(0, SHOW).join("・")}`);

  // ── ⑤ 迷う物（竹内さんに聞く候補・おすすめ付き） ──
  const unsure = open.filter((c) => !c.verdict.sure);
  const qByRoot = new Map<MissRoot, string[]>();
  for (const c of unsure) qByRoot.set(c.verdict.root, [...(qByRoot.get(c.verdict.root) ?? []), `${c.parsed.site}:${safeName(c.parsed.name)}`]);
  console.log(`\n⑤ 迷う物 ${unsure.length}（根ごとに1つの問いにまとめる）`);
  for (const [root, names] of qByRoot) console.log(`  ${MISS_ROOT_LABEL[root]} ${names.length}: ${names.slice(0, 12).join("・")}${names.length > 12 ? ` ほか${names.length - 12}` : ""}\n    おすすめ: ${MISS_ROOT_FIX[root]}`);

  // ── ⑥ 確かな3つだけ当てる案（#1445・竹内さん 12/26 KB b7a0c71e・案と控えは app/lib/station-learn-apply.ts） ──
  const nowMs = Date.now(), nowIso = new Date(nowMs).toISOString();
  const LDIR = join(examCacheRoot(), STATION_LEARN_DIR);
  const summaryPath = join(LDIR, STATION_LEARN_SUMMARY_FILE);
  const readSummary = (): StationLearnSummary | null => { try { return parseSummary(JSON.parse(readFileSync(summaryPath, "utf8"))); } catch { return null; } };
  const writeSummary = (s: StationLearnSummary) => { mkdirSync(LDIR, { recursive: true }); writeFileSync(summaryPath, JSON.stringify(s, null, 1)); };
  // 前に戻した物は2度と当てない（要約の名簿＋戻しの控えのファイル＝要約が消えても覚えている）
  const blocked = new Set<string>((readSummary()?.blocked ?? []).map((b) => b.key));
  if (existsSync(LDIR)) for (const f of readdirSync(LDIR).filter((x) => /^revert-.*\.json$/.test(x))) {
    try {
      const rs = (JSON.parse(readFileSync(join(LDIR, f), "utf8")) as { restored?: unknown }).restored;
      if (Array.isArray(rs)) for (const k of rs) if (typeof k === "string") blocked.add(k);
    } catch { /* 読めない控えは飛ばす */ }
  }
  const isExact = (n: string) => T.isKnownStation(n) && T.normStation(n) === n;
  // ① 根が line_master の駅（押せなかった駅・言葉の原因の行から＝決め b7a0c71e「学びのうち」）
  const lineInputs: LineFixInput[] = open.filter((c) => c.verdict.root === "line_master" && c.parsed.kind !== "route_missing" && c.f.graphLines.length)
    .map((c) => ({ token: c.parsed.name, graphLines: c.f.graphLines, codeLines: c.f.codeLines ?? [], exact: isExact(c.parsed.name) }));
  // ② コードの別名の表（osaka-geo ALIASES）が漢字1字違いの別の駅に直す字で、押せなかった原因の行がある物だけ当てる（決め b7a0c71e「学びのうち」）。
  //   表の行だけの同じ型（押した記録なし）は数えて出すだけ（12/26 の dry: 別名の表だけで引くと 中埠頭・八戸の里 の言い方の違いまで入った＝kanjiTypoSwap で外した）
  const typoDeps = { aliasOf: (t: string) => GEO_ALIASES[t], keyOf: P.stationKey, isGraphStation: (t: string) => graphStations.has(t), isExactStation: isExact };
  const typoInputs: TypoInput[] = open.filter((c) => c.verdict.root === "our_typo")
    .flatMap((c) => { const canonical = codeTableTypoOf(c.parsed.name, typoDeps); return canonical ? [{ token: c.parsed.name, canonical, from: "cause" as const }] : []; });
  const typoTableOnly = sm.filter((r) => stationMapServable(r) && !typoInputs.some((x) => x.token === r.token))
    .flatMap((r) => { const canonical = codeTableTypoOf(r.token, typoDeps); return canonical ? [{ token: r.token, canonical, source: r.source }] : []; });
  const onlyArg = has("apply-close") ? "close" : arg("only");
  const only = onlyArg ? new Set(onlyArg.split(",").map((s) => s.trim()).filter((s): s is SureKind => (SURE_KINDS as readonly string[]).includes(s))) : undefined;
  // ④⑤ 竹内さんが所在地と決めた町の語（AREA_TOWN_WARDS・3語）: 配る表 region_map の今の行を読む（軽い読み・語の数だけ）
  const townKeys = Object.keys(AREA_TOWN_WARDS);
  const REGION_COLS = "token, ward, confidence, source, priority";
  const rg = townKeys.length ? await sb.from("region_map").select(REGION_COLS).in("token", townKeys) : { data: [], error: null };
  if (rg.error) console.error(`  region_map を読めなかった（町→所在地は今回は案に出さない）: ${rg.error.message.slice(0, 120)}`);
  const regionRows = (rg.error ? [] : (rg.data ?? [])) as RegionRowLite[];
  const townInputs: TownWardInput[] = rg.error ? [] : townKeys.map((token) => ({ token, ward: AREA_TOWN_WARDS[token].ward, kb: AREA_TOWN_WARDS[token].kb, basis: AREA_TOWN_WARDS[token].basis }));
  // ⑥ 大阪の外（竹内さんの決め 12/26・KB a56c86d6・問い 461b7e11）: 根 off_area で大阪の外と読めた open の行（三ノ宮・尼崎・路線の名前は読みで外れる・案の側でも読み直す）
  const outsideInputs: OutsideInput[] = open.filter((c) => c.verdict.root === "off_area" && !!c.f.outsideOsaka && (c.parsed.kind === "station_missing" || c.parsed.kind === "area_unresolved"))
    .map((c) => ({ cause_key: c.cause_key, token: c.parsed.name, reason: c.f.outsideOsaka ?? "" }));
  // ⑦ 竹内さんが駅でないと決めた語（OWNER_NOT_STATION・昭和区＝KB ef2dd425）と ⑦' 同じ型の疑い（根が大阪の外・場所でない言葉と確かに分かった語・行の状態は問わない＝
  //   学びの表に AI の学びの駅の行が残っている間は毎朝出す）。表の行は sm（全部の行）から案の側が引く
  const notStationInputs: NotStationInput[] = Object.entries(OWNER_NOT_STATION).map(([token, d]) => ({ token, kb: d.kb, basis: d.basis }));
  const suspectInputs: NotStationSuspect[] = [];
  for (const c of classified) {
    if (!c.verdict.sure || (c.verdict.root !== "off_area" && c.verdict.root !== "not_place") || suspectInputs.some((x) => x.token === c.parsed.name)) continue;
    suspectInputs.push({ token: c.parsed.name, why: c.verdict.why });
  }
  const maxN = Number(arg("max", String(STATION_LEARN_MAX_DEFAULT)));
  let applyId = applyIdOf(nowMs);
  for (let i = 2; existsSync(join(LDIR, `apply-${applyId}.json`)); i++) applyId = `${applyIdOf(nowMs)}-${i}`;
  const plan = planSureApply({ applyId, nowIso, lines: lineInputs, typos: typoInputs, closes, rows: sm, causes: causes as CauseRowLite[], towns: townInputs, regions: regionRows, outside: outsideInputs, notStations: notStationInputs, suspects: suspectInputs, blocked, max: Number.isFinite(maxN) ? maxN : STATION_LEARN_MAX_DEFAULT, only });
  const pn = countByKind(plan.changes);
  console.log(`\n⑥ 確かな3つだけ当てる案（KB b7a0c71e・${applyId}）: 路線 ${pn.line}・誤字 ${pn.typo}・閉じる ${pn.close}・町→所在地 配る表${pn.ward}・町の印${pn.town}・大阪の外 ${pn.ignore}・駅でない印 ${pn.not_station}／止めた ${plan.held.length}・済み 路線${plan.already.line}・誤字${plan.already.typo}・閉じ${plan.already.close}・配る表${plan.already.ward}・町の印${plan.already.town}・外し${plan.already.ignore}・駅でない印${plan.already.not_station}／拡張の組み込みの表の直し（カーソルへ）${plan.codeStale.length}${plan.over ? `／上限 ${plan.max} を超えた＝1つも当てない` : ""}${blocked.size ? `／前に戻した物 ${blocked.size}（当てない）` : ""}`);
  for (const c of plan.changes.slice(0, SHOW)) {
    const detail = c.kind === "line" ? `［${(c.before.realpro_lines ?? []).join("・") || "空"} → ${(c.after.realpro_lines ?? []).join("・")}・ITANDI ${(c.after.itandi_lines ?? []).join("・")}・REINS ${c.after.reins_line}・source ${c.before.source ?? "空"} → ${c.after.source}］`
      : c.kind === "typo" || c.kind === "town" ? `［source ${c.before.source ?? "空"} → ${c.after.source}］`
      : c.kind === "not_station" ? `［source ${c.before.source ?? "空"}・確かさ ${c.before.confidence ?? "空"} → ${c.after.source}・確かさ ${c.after.confidence}（行と路線の列は残す）］`
      : c.kind === "ward" ? `［region_map ${c.before ? `${c.before.ward ?? "空"}（${c.before.source ?? "空"}）` : "行なし（足す）"} → ${c.after.ward}（${c.after.source}・priority ${c.after.priority}）］`
      : c.kind === "ignore" ? `［状態 ${c.before.status ?? "open"} → ignored（外れに数えない・学ばない）］` : `［版 ${c.after.fixed_in_version ?? "空（閉じた後に出たら再発）"}］`;
    const label = { line: "① 路線", typo: "② 誤字", close: "③ 閉じる", ward: "④ 配る表の区", town: "⑤ 町の印", ignore: "⑥ 大阪の外", not_station: "⑦ 駅でない印" }[c.kind];
    console.log(`  ${label} ${c.kind === "close" || c.kind === "ignore" ? c.cause_key : safeName(c.token)}: ${c.why}${detail}`);
  }
  for (const h of plan.held.slice(0, SHOW)) console.log(`  止めた（${h.kind}）${safeName(h.key)}: ${h.why}`);
  for (const s of plan.codeStale.slice(0, SHOW)) console.log(`  拡張の組み込みの表 ${s.token}: ${s.code.join("・")} → 路線図 ${s.graph.join("・")}（DB だけでは area_plan の無い回に効かない・頼み書きでカーソルへ）`);
  if (typoTableOnly.length) console.log(`  同じ型の表の行（押した記録なし・当てない・数えて出すだけ）${typoTableOnly.length}: ${typoTableOnly.slice(0, SHOW).map((x) => `${safeName(x.token)}→${x.canonical}（${x.source ?? "空"}）`).join("・")}`);

  // ── ⑦ 読み替えの表（#2022・竹内さんの決め d58ff188・app/lib/site-station-aliases.ts）: 押せなかった駅と、その回の画面の札・スタッフが手で押した札から確かな物だけ ──
  //   ここが落ちても、今の駅の学び（下の --apply-sure・毎朝の鎖）は止めない（1行出して先へ）
  let aliasDry: { plan: AliasPlan; tableRows: AliasRow[] | null; evidence: number } | null = null;
  try {
    const siteKeyOf = (site: AliasSite, n: string) => (site === "itandi" ? IT.stationKeyIt(n) : P.stationKey(n));
    const aliasRuns: AliasRun[] = audits.map((a) => ({
      run_id: a.run_id, site: a.site, at: a.created_at,
      missing: [...arr(a.gs?.missing), ...(a.sm ?? []).map((m) => String(m?.name ?? "")).filter(Boolean)],
      labels: [...arr(a.gs?.page_labels), ...(a.sm ?? []).flatMap((m) => arr(m?.sample))],
      pressed: [...arr(a.ok), ...arr(a.fs)],
      line: arr(a.gs?.lines).length === 1 ? arr(a.gs?.lines)[0] : null,
      human: a.run_id.startsWith("human_"), // 人の回の印（playbook-reflect-server の run_id=not.like.human_* と同じ）
      prevRunId: typeof a.prev === "string" && a.prev ? a.prev : null,
    }));
    const aliasEvidence = aliasEvidenceOf(aliasRuns, { canon: stationKeyOf, siteKey: siteKeyOf });
    // 頁で全部読む（.limit(N) で黙って切らない・#1445 と同じ・上限の関所 supabase-limit-guard）。表がまだ無い・読めない時は null
    const aliasRead = await fetchAllRowsResult<AliasRow>((a, b) => sb.from(SITE_STATION_ALIAS_TABLE).select("site, label, station, src, n, last_seen_at, is_current")
      .order("id").range(a, b) as unknown as PromiseLike<PageResult<AliasRow>>, { label: SITE_STATION_ALIAS_TABLE });
    const aliasTableRows = aliasRead.error ? null : (aliasRead.data ?? []);
    // 表がまだ無い時は、コードの種（DDL と同じ8組）を表にある物として案を作る（種と同じ組を「書く案」に出さない）
    const aliasPlan = aliasLearnPlanOf(aliasEvidence, aliasTableRows ?? CODE_SEED_ALIASES.map((x) => ({ site: x.site, label: x.label, station: x.station, src: "code_seed", is_current: true })), { canon: stationKeyOf });
    const humanRuns = aliasRuns.filter((r) => r.human);
    console.log(`\n⑦ 読み替えの表（#2022・${SITE_STATION_ALIAS_TABLE} ${aliasTableRows ? `${aliasTableRows.length}行` : "まだ無い・読めない"}）: コードの読み替え リアプロ ${aliasPairsOf(P.STATION_NAME_ALIASES).length}組・ITANDI ${aliasPairsOf(IT.ITANDI_STATION_ALIAS_MAP).length}組（種 ${CODE_SEED_ALIASES.length}）・${winLabel}の人の回 ${humanRuns.length}（スタッフが押した札あり ${humanRuns.filter((r) => (r.pressed ?? []).length).length}・前の回の印あり ${humanRuns.filter((r) => r.prevRunId).length}）`);
    console.log(`  ${aliasPlanLine(aliasPlan, { mode: "dry", table: aliasTableRows ? aliasTableRows.length : null })}`);
    for (const w of aliasPlan.write.slice(0, SHOW)) console.log(`  書く案 ${w.site}:${safeName(w.label)}→${w.station}（${w.src}・${w.n}回${w.line ? `・${w.line}` : ""}）`);
    for (const u of aliasPlan.unsure.slice(0, SHOW)) console.log(`  迷う（書かない）${u.site}:${safeName(u.label)}→${u.stations.join("／")}（${{ once: "1回だけ", conflict: "同じ札に別の駅", table_other: "表の行と別の駅" }[u.why]}・${u.runs}回）`);
    aliasDry = { plan: aliasPlan, tableRows: aliasTableRows, evidence: aliasEvidence.length };
  } catch (e) {
    console.error(`\n⑦ 読み替えの表（#2022）: 案を作れなかった（今の駅の学びは続ける）: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`);
  }

  const out = arg("json");
  if (out) {
    writeFileSync(out, JSON.stringify({
      at: new Date().toISOString(), ...(win.since ? { window: { since: win.since, from: sinceIso, label: winLabel } } : {}), counts: rows, closes, readsNowWait: readsNowWait.map((c) => c.cause_key),
      notServed: { total: notServed.length, bySource: bySrc, wordsAsStationNow: becomeStationNow.map(safeName), afterGuard: becomeStationAfter.map(safeName) },
      learn: { lineFix, typoFix, notPlace: notPlace.map(safeName), placeWords: placeWords.map(safeName), aliasRp },
      alias: aliasDry ? { table: aliasDry.tableRows ? aliasDry.tableRows.length : null, evidence: aliasDry.evidence, write: aliasDry.plan.write, touch: aliasDry.plan.touch.length, unsure: aliasDry.plan.unsure, skip: aliasDry.plan.skip, over: aliasDry.plan.over } : null,
      unsure: Object.fromEntries(qByRoot),
      sure: { applyId, changes: plan.changes, held: plan.held, codeStale: plan.codeStale, already: plan.already, over: plan.over, max: plan.max, blocked: [...blocked], typoTableOnly: typoTableOnly.map((x) => ({ ...x, token: safeName(x.token) })) },
      classified: classified.map((c) => ({ cause_key: c.parsed.kind === "area_unresolved" && isNotPlaceWord(c.parsed.name) && BUILDING_HIDE.test(c.parsed.name) ? `${c.parsed.kind}:${c.parsed.site}:（物件名）` : c.cause_key, root: c.verdict.root, sure: c.verdict.sure, why: c.verdict.why, times: c.count_total, d7: c.count_7d, last: c.last_seen })),
    }, null, 1));
    console.log(`\n書き出した: ${out}`);
  }

  const SM_COLS = "token, realpro_lines, itandi_lines, reins_line, source, confidence";
  const CAUSE_COLS = "cause_key, status, fixed_in_version, fixed_at, note";
  /** 当てる前の値と今の値を同じ並びで（控えの before と比べる） */
  const nowValsOf = (c: SureChange, r: SmRow) => (c.kind === "line"
    ? { realpro_lines: r.realpro_lines ?? null, itandi_lines: r.itandi_lines ?? null, reins_line: r.reins_line ?? null, source: r.source ?? null, confidence: r.confidence ?? null }
    : { source: r.source ?? null, confidence: r.confidence ?? null });

  // ── 戻す道（1つ）: --revert=<当ての id>（既定は案だけ・--yes で書く） ──
  const revertId = arg("revert");
  if (revertId) {
    const p = join(LDIR, `apply-${revertId}.json`);
    const j: ApplyJournal | null = existsSync(p) ? parseApplyJournal(readFileSync(p, "utf8")) : null;
    if (!j) { console.error(`控えが無いか形が違う（戻さない）: ${p}`); process.exit(1); }
    const yes = has("yes");
    const restored: string[] = [], skipped: Array<{ key: string; why: string }> = [];
    const n: Record<SureKind, number> = zeroKinds();
    for (const c of j.changes) {
      const key = changeKeyOf(c);
      const cur = c.kind === "close" || c.kind === "ignore"
        ? (await sb.from("search_audit_causes").select(CAUSE_COLS).eq("cause_key", c.cause_key).maybeSingle()).data as CauseRowLite | null
        : c.kind === "ward"
        ? (await sb.from("region_map").select(REGION_COLS).eq("token", c.token).maybeSingle()).data as RegionRowLite | null
        : (await sb.from("station_map").select(SM_COLS).eq("token", c.token).maybeSingle()).data as SmRow | null;
      const d = revertDecisionOf(c, cur, j.applyId, j.results[key]);
      if (!d.restore) { skipped.push({ key, why: d.why }); continue; }
      if (!yes) { restored.push(key); n[c.kind]++; continue; }
      // 足した区の行は消す（その語・当ての印・当ての区の3つが合う1行だけ）。ほかは前の値に戻す（今の値が当ての後のままの行だけ・閉じは fixed・外しは ignored のままの行だけ）
      const { data, error } = c.kind === "close" || c.kind === "ignore"
        ? await sb.from("search_audit_causes").update(c.before).eq("cause_key", c.cause_key).eq("status", c.kind === "close" ? "fixed" : "ignored").select("cause_key")
        : c.kind === "ward"
        ? (d.remove || !c.before
          ? await sb.from("region_map").delete().eq("token", c.token).eq("source", String(c.after.source)).eq("ward", String(c.after.ward)).select("token")
          : await sb.from("region_map").update(c.before).eq("token", c.token).eq("source", String(c.after.source)).select("token"))
        : await sb.from("station_map").update(c.before).eq("token", c.token).eq("source", String(c.after.source)).select("token");
      if (error) skipped.push({ key, why: `error:${error.message.slice(0, 160)}` });
      else if (!(data ?? []).length) skipped.push({ key, why: "書く時に値が変わっていた" });
      else { restored.push(key); n[c.kind]++; }
    }
    console.log(`\n戻す（${j.applyId}・${yes ? "書いた" : "案だけ・--yes で書く"}）: 路線 ${n.line}・誤字 ${n.typo}・閉じ ${n.close}・配る表の区 ${n.ward}・町の印 ${n.town}・大阪の外 ${n.ignore}・駅でない印 ${n.not_station}／戻さない ${skipped.length}`);
    for (const s of skipped.slice(0, SHOW)) console.log(`  戻さない ${s.key}: ${s.why}`);
    if (yes) {
      const stamp = nowIso.replace(/[:.]/g, "-");
      mkdirSync(LDIR, { recursive: true });
      writeFileSync(join(LDIR, `revert-${j.applyId}-${stamp}.json`), JSON.stringify({ applyId: j.applyId, at: nowIso, restored, skipped }, null, 1));
      writeSummary(foldSummary(readSummary(), { at: nowIso, kind: "revert", applyId: j.applyId, line: n.line, typo: n.typo, close: n.close, ward: n.ward, town: n.town, ignore: n.ignore, not_station: n.not_station, planned: j.changes.length, held: skipped.length, codeStale: 0, over: false }, nowMs, restored));
      console.log(`駅の学び（#1445）: 戻した ${restored.length}（${j.applyId}）・戻した物は次から自動で当てない`);
    }
    return;
  }

  // ── ⑦ 読み替えの表の戻す道（1つ）: --revert-alias=<id>（既定は案だけ・--yes で書く）。書いた行は is_current=false（消さない）・数を直した行は前の値へ ──
  const revertAliasId = arg("revert-alias");
  if (revertAliasId) {
    const p = join(LDIR, `alias-${revertAliasId}.json`);
    if (!existsSync(p)) { console.error(`控えが無い: ${p}`); process.exit(1); }
    const j = JSON.parse(readFileSync(p, "utf8")) as { write?: Array<{ site: string; label: string; station: string; src: string }>; touch?: Array<{ site: string; label: string; station: string; before: { n: number | null; last_seen_at: string | null } }>; results?: Record<string, string> };
    const ok = (k: string) => j.results?.[k] === "ok";
    const ws = (j.write ?? []).filter((w) => ok(`write|${w.site}|${w.label}`)), ts = (j.touch ?? []).filter((t) => ok(`touch|${t.site}|${t.label}`));
    console.log(`読み替えの表の戻す案（${revertAliasId}）: 書いた行を退役 ${ws.length}・数を前へ ${ts.length}${has("yes") ? "" : "（--yes で書く）"}`);
    if (!has("yes")) return;
    let done = 0;
    for (const w of ws) {
      const { data, error } = await sb.from(SITE_STATION_ALIAS_TABLE).update({ is_current: false, note: `revert:${revertAliasId}` }).eq("site", w.site).eq("label", w.label).eq("station", w.station).eq("src", w.src).eq("is_current", true).select("site");
      if (error) console.error(`  戻せない ${w.site}:${w.label}: ${error.message.slice(0, 120)}`); else done += (data ?? []).length;
    }
    for (const t of ts) {
      const { data, error } = await sb.from(SITE_STATION_ALIAS_TABLE).update({ n: t.before.n ?? 0, last_seen_at: t.before.last_seen_at }).eq("site", t.site).eq("label", t.label).eq("station", t.station).select("site");
      if (error) console.error(`  戻せない ${t.site}:${t.label}: ${error.message.slice(0, 120)}`); else done += (data ?? []).length;
    }
    console.log(`読み替えの表（#2022）: 戻した ${done}（${revertAliasId}）`);
    return;
  }
  // ── ⑦ 読み替えの表に書く（--apply-sure か --apply-alias・スイッチ SITE_STATION_ALIAS_LEARN が on・表が読める時だけ・既定は案と数だけ） ──
  if ((has("apply-sure") || has("apply-alias")) && aliasDry) {
    const { plan: aliasPlan, tableRows: aliasTableRows } = aliasDry;
    try {
      // 名前は直書き（段の届きの試験 stage-coverage は stagedOn("X") の直書きか同じファイルの定数だけを数える・統括役 12/28 晩の束の関所）
      const learnOn = runWithSwitchStage(await loadSwitchStageCtx(null), () => stagedOn("SITE_STATION_ALIAS_LEARN"));
      if ((process.env.STATION_LEARN_APPLY ?? "").trim().toLowerCase() === "off") console.log(`\n${aliasPlanLine(aliasPlan, { mode: "stopped" })}`);
      else if (!learnOn) console.log(`\n${aliasPlanLine(aliasPlan, { mode: "off" })}`);
      else if (!aliasTableRows) console.log(`\n${aliasPlanLine(aliasPlan, { mode: "no_table" })}`);
      else {
        mkdirSync(LDIR, { recursive: true });
        let aliasId = applyIdOf(nowMs);
        for (let i = 2; existsSync(join(LDIR, `alias-${aliasId}.json`)); i++) aliasId = `${applyIdOf(nowMs)}-${i}`;
        const byKey = new Map(aliasTableRows.map((r) => [`${r.site}|${r.label}`, r] as const));
        const touches = aliasPlan.touch.flatMap((t) => {
          const b = byKey.get(`${t.site}|${t.label}`);
          if (!b) return [];
          const n = Math.max(Number(b.n ?? 0), t.n), lastMs = Math.max(Date.parse(String(b.last_seen_at ?? "")) || 0, Date.parse(t.last_seen_at) || 0);
          if (n === Number(b.n ?? 0) && lastMs <= (Date.parse(String(b.last_seen_at ?? "")) || 0)) return [];
          return [{ site: t.site, label: t.label, station: t.station, before: { n: b.n ?? null, last_seen_at: b.last_seen_at ?? null }, after: { n, last_seen_at: new Date(lastMs).toISOString() } }];
        });
        const aj = { at: nowIso, kind: "alias", aliasId, write: aliasPlan.write, touch: touches, results: {} as Record<string, string> };
        const ajPath = join(LDIR, `alias-${aliasId}.json`);
        const saveA = () => writeFileSync(ajPath, JSON.stringify(aj, null, 1));
        saveA(); // 書く前に控える
        let written = 0, touched = 0;
        for (const w of aliasPlan.write) {
          const { data, error } = await sb.from(SITE_STATION_ALIAS_TABLE).upsert(aliasInsertRowOf(w), { onConflict: "site,label", ignoreDuplicates: true }).select("site");
          const r = error ? `error:${error.message.slice(0, 160)}` : (data ?? []).length ? "ok" : "skip:もう行があった";
          aj.results[`write|${w.site}|${w.label}`] = r; saveA();
          if (r === "ok") written++; else console.error(`  書かない ${w.site}:${w.label}: ${r}`);
        }
        for (const t of touches) {
          const { data, error } = await sb.from(SITE_STATION_ALIAS_TABLE).update(t.after).eq("site", t.site).eq("label", t.label).eq("station", t.station).eq("is_current", true).select("site");
          const r = error ? `error:${error.message.slice(0, 160)}` : (data ?? []).length ? "ok" : "skip:行が変わった";
          aj.results[`touch|${t.site}|${t.label}`] = r; saveA();
          if (r === "ok") touched++;
        }
        console.log(`\n${aliasPlanLine(aliasPlan, { mode: "apply", written, touched })}（控え alias-${aliasId}.json）`);
      }
    } catch (e) {
      console.error(`\n⑦ 読み替えの表（#2022）: 書く所で落ちた（今の駅の学びは続ける・控えを見る）: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`);
    }
  }

  // ── 当てる: --apply-sure（--apply-close は閉じだけ）。既定は案だけ ──
  const wantApply = has("apply-sure") || has("apply-close");
  if (!wantApply) { console.log(`\n${sureApplyLine({ mode: "dry", plan })}`); return; }
  if ((process.env.STATION_LEARN_APPLY ?? "").trim().toLowerCase() === "off") { console.log(`\n${sureApplyLine({ mode: "stopped", plan })}`); return; }
  const applied: Record<SureKind, number> = zeroKinds();
  let journalName: string | null = null;
  if (plan.changes.length) {
    mkdirSync(LDIR, { recursive: true });
    const journal = journalOf(plan, nowIso);
    journalName = `apply-${applyId}.json`;
    const jPath = join(LDIR, journalName);
    const saveJ = () => writeFileSync(jPath, JSON.stringify(journal, null, 1));
    saveJ(); // 書く前に控える（途中で落ちても当てた物だけ戻せる）
    // ③' 決めで閉じる行は、その語の ④ 配る表の区が当たった時だけ閉じる（並びは ④ が先）
    const wardTokens = new Set(plan.changes.flatMap((c) => (c.kind === "ward" ? [c.token] : [])));
    if (!plan.over) for (const c of plan.changes) {
      let r: ChangeResult;
      if (c.kind === "close") {
        const tok = parseCauseKey(c.cause_key).name;
        if (wardTokens.has(tok) && journal.results[`ward|${tok}`] !== "ok") r = "skip:配る表の区を当てられなかった（閉じない）";
        else {
          const { data, error } = await sb.from("search_audit_causes").update(c.after).eq("cause_key", c.cause_key).eq("status", "open").select("cause_key");
          r = error ? `error:${error.message.slice(0, 160)}` : (data ?? []).length ? "ok" : "skip:状態が open でなくなった";
        }
      } else if (c.kind === "ward") {
        // ④ 配る表の区: 今の行を読み直して案の前の値と同じ時だけ（無かった行は足す・あった行は印で絞って直す）
        const { data: cur, error: e1 } = await sb.from("region_map").select(REGION_COLS).eq("token", c.token).maybeSingle();
        const g = cur as RegionRowLite | null;
        const nowW = g ? { ward: g.ward ?? null, confidence: g.confidence ?? null, source: g.source ?? null, priority: g.priority ?? null } : null;
        if (e1) r = `error:${e1.message.slice(0, 160)}`;
        else if (JSON.stringify(nowW) !== JSON.stringify(c.before)) r = "skip:案の後に値が変わった";
        else if (!c.before) {
          const { data, error } = await sb.from("region_map").insert({ token: c.token, ...c.after }).select("token");
          r = error ? `error:${error.message.slice(0, 160)}` : (data ?? []).length ? "ok" : "skip:足せなかった";
        } else {
          const base = sb.from("region_map").update(c.after).eq("token", c.token);
          const { data, error } = await (c.before.source == null ? base.is("source", null) : base.eq("source", c.before.source)).select("token");
          r = error ? `error:${error.message.slice(0, 160)}` : (data ?? []).length ? "ok" : "skip:書く時に値が変わっていた";
        }
      } else if (c.kind === "ignore") {
        // ⑥ 大阪の外（竹内さんの決め a56c86d6）: open のままの行だけ ignored に（画面の「無視」と同じ形＝版も閉じた時刻も空・note に当ての印）
        const { data, error } = await sb.from("search_audit_causes").update(c.after).eq("cause_key", c.cause_key).eq("status", "open").select("cause_key");
        r = error ? `error:${error.message.slice(0, 160)}` : (data ?? []).length ? "ok" : "skip:状態が open でなくなった";
      } else {
        const { data: cur, error: e1 } = await sb.from("station_map").select(SM_COLS).eq("token", c.token).maybeSingle();
        if (e1) r = `error:${e1.message.slice(0, 160)}`;
        else if (!cur) r = "skip:行が無くなった";
        else if (JSON.stringify(nowValsOf(c, cur as SmRow)) !== JSON.stringify(c.before)) r = "skip:案の後に値が変わった";
        else {
          const base = sb.from("station_map").update(c.after).eq("token", c.token);
          const { data, error } = await (c.before.source == null ? base.is("source", null) : base.eq("source", c.before.source)).select("token");
          r = error ? `error:${error.message.slice(0, 160)}` : (data ?? []).length ? "ok" : "skip:書く時に値が変わっていた";
        }
      }
      journal.results[changeKeyOf(c)] = r;
      saveJ();
      if (r === "ok") applied[c.kind]++;
      else console.error(`  当てない ${changeKeyOf(c)}: ${r}`);
    }
  }
  writeSummary(foldSummary(readSummary(), { at: nowIso, kind: "apply", applyId, line: applied.line, typo: applied.typo, close: applied.close, ward: applied.ward, town: applied.town, ignore: applied.ignore, not_station: applied.not_station, planned: plan.changes.length, held: plan.held.length, codeStale: plan.codeStale.length, over: plan.over }, nowMs));
  console.log(`\n${sureApplyLine({ mode: "apply", plan, applied, journalName })}`);
})().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
