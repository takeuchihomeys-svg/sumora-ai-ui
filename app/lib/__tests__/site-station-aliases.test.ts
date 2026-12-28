// サイトの駅の札の読み替えの表（app/lib/site-station-aliases.ts・台帳 #2022・竹内さん 12/28 の決め d58ff188）
// 実行: npx tsx app/lib/__tests__/site-station-aliases.test.ts（全 PASS で exit 0）
// 材料: 拡張の今の読み替え（realpro-guide-plan.js・itandi-guide-plan.js を読むだけ）・サーバーの駅の表（osaka-geo）・migrate-schema の DDL と種・
//   合成の回（お客様の名前・本文・会話 id は無い）。悪い入力（知らないサイト・札＝駅・空白・記号・長すぎ・同じ札・退役・1回だけ・別の駅）を止める所も見る
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import {
  ALIAS_LINE_MAX, ALIAS_MIN_RUNS, ALIAS_SERVE_MAX, ALIAS_SITES, ALIAS_SRCS, ALIAS_TEXT_MAX, ALIAS_WRITE_MAX, CODE_SEED_ALIASES, SITE_STATION_ALIAS_LEARN, SITE_STATION_ALIAS_TABLE,
  aliasEvidenceOf, aliasInsertRowOf, aliasLearnPlanOf, aliasNear, aliasPairsOf, aliasPlanLine, aliasRowsToServe, aliasStationCheckOf, aliasTextOk, isAliasSite,
  stationMapBodyWithAliases, type AliasEvidence, type AliasRow, type AliasRun, type AliasSite,
} from "../site-station-aliases";
import { stationKeyOf } from "../osaka-geo";
import { isNotPlaceWord, stationMapRowsToServe } from "../station-miss-learn";
import { splitSql } from "../sql-split";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };
const root = join(__dirname, "..", "..", "..");
const req = createRequire(join(root, "chrome-extension", "x.js"));
const P = req("./realpro-guide-plan.js") as { stationKey(n: string): string; STATION_NAME_ALIASES: Record<string, string[]> };
const IT = req("./itandi-guide-plan.js") as { stationKeyIt(n: string): string; ITANDI_STATION_ALIAS_MAP: Record<string, string[]> };
const siteKey = (site: AliasSite, n: string) => (site === "itandi" ? IT.stationKeyIt(n) : P.stationKey(n));
const D = { canon: stationKeyOf, siteKey };
const AT = "2026-12-20T01:00:00.000Z", AT2 = "2026-12-21T01:00:00.000Z";
const run = (o: Partial<AliasRun> & { run_id: string }): AliasRun => ({ site: "realpro", at: AT, missing: [], labels: [], ...o });
const E = (site: AliasSite, label: string, station: string, run_id: string, o: Partial<AliasEvidence> = {}): AliasEvidence => ({ site, label, station, src: "site_label", run_id, at: AT, line: null, ...o });

// ── 種（コードの今の読み替え）＝拡張の表と同じ組 ──
{
  const seedPairs = (site: AliasSite) => CODE_SEED_ALIASES.filter((x) => x.site === site).map((x) => (x.label < x.station ? `${x.label}|${x.station}` : `${x.station}|${x.label}`)).sort();
  const rp = aliasPairsOf(P.STATION_NAME_ALIASES), it = aliasPairsOf(IT.ITANDI_STATION_ALIAS_MAP);
  ok("種: リアプロの6組は拡張の STATION_NAME_ALIASES と同じ組", rp.length === 6 && JSON.stringify(seedPairs("realpro")) === JSON.stringify(rp), { seed: seedPairs("realpro"), rp });
  ok("種: ITANDI の2組は拡張の ITANDI_STATION_ALIAS_MAP と同じ組（自分への読み替え 難波→難波 は外す）", it.length === 2 && JSON.stringify(seedPairs("itandi")) === JSON.stringify(it), { seed: seedPairs("itandi"), it });
  ok("種: レインズは無し・全部で8組", seedPairs("reins").length === 0 && CODE_SEED_ALIASES.length === 8);
  ok("種: 駅は全部サーバーの駅の表の名（stationKeyOf で同じ名に戻る）", CODE_SEED_ALIASES.every((x) => stationKeyOf(x.station) === x.station), CODE_SEED_ALIASES.filter((x) => stationKeyOf(x.station) !== x.station));
  ok("種: 札は駅と違い・字として読め・場所でない言葉でない（守り on でも配れる）", CODE_SEED_ALIASES.every((x) => x.label !== x.station && aliasTextOk(x.label) && aliasTextOk(x.station) && !isNotPlaceWord(x.label)));
  ok("種: サイト×札は一意", new Set(CODE_SEED_ALIASES.map((x) => `${x.site}|${x.label}`)).size === CODE_SEED_ALIASES.length);
  ok("組: 両向きの表を順の無い組にする（自分への読み替え・空は外す）", JSON.stringify(aliasPairsOf({ 難波: ["難波", "なんば"], なんば: ["難波"], x: [""] })) === JSON.stringify(["なんば|難波"]) && aliasPairsOf(null).length === 0);
  ok("名: 表の名とスイッチの名", SITE_STATION_ALIAS_TABLE === "site_station_aliases" && SITE_STATION_ALIAS_LEARN === "SITE_STATION_ALIAS_LEARN" && isAliasSite("reins") && !isAliasSite("suumo") && !isAliasSite(null));
}

// ── 字の確かめ（悪い入力） ──
{
  ok("字: 普通の駅の字は読める・30字まで", aliasTextOk("我孫子") && aliasTextOk("あ".repeat(ALIAS_TEXT_MAX)) && ALIAS_TEXT_MAX === 30);
  ok("字: 空・前後の空白・改行・< > \" ' ` \\・31字・字でない物は読めない",
    !aliasTextOk("") && !aliasTextOk(" 梅田") && !aliasTextOk("梅田 ") && !aliasTextOk("梅\n田") && !aliasTextOk("<b>") && !aliasTextOk("梅\"田") && !aliasTextOk("梅'田")
    && !aliasTextOk("梅`田") && !aliasTextOk("梅\\田") && !aliasTextOk("あ".repeat(ALIAS_TEXT_MAX + 1)) && !aliasTextOk(null) && !aliasTextOk(3));
  ok("字: 路線は 40字まで", aliasTextOk("線".repeat(ALIAS_LINE_MAX), ALIAS_LINE_MAX) && !aliasTextOk("線".repeat(ALIAS_LINE_MAX + 1), ALIAS_LINE_MAX) && ALIAS_LINE_MAX === 40);
}

// ── 表（migrate-schema の DDL と種） ──
{
  const msrc = readFileSync(join(root, "app", "api", "migrate-schema", "route.ts"), "utf8").replace(/\r\n/g, "\n");
  const a = msrc.indexOf("const SQL = `"), b = msrc.indexOf("`.trim();", a);
  const SQL = msrc.slice(a + "const SQL = `".length, b);
  const noComment = (s: string) => s.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim();
  const stmts = splitSql(SQL).map(noComment).filter((s) => /\bsite_station_aliases\b/.test(s));
  ok("表: site_station_aliases の文は4つ（表・RLS・REVOKE・種）で、この順", stmts.length === 4
    && stmts[0].startsWith("CREATE TABLE IF NOT EXISTS site_station_aliases (") && stmts[1] === "ALTER TABLE site_station_aliases ENABLE ROW LEVEL SECURITY;"
    && stmts[2] === "REVOKE ALL ON site_station_aliases FROM anon, authenticated;" && stmts[3].startsWith("INSERT INTO site_station_aliases (site, label, station, src, n, note) VALUES"), stmts.map((s) => s.slice(0, 70)));
  const ct = stmts[0] ?? "";
  ok("表: サイト・出どころは純関数の名簿と同じ CHECK", ct.includes(`CHECK (site IN (${ALIAS_SITES.map((s) => `'${s}'`).join(", ")}))`) && ct.includes(`CHECK (src IN (${ALIAS_SRCS.map((s) => `'${s}'`).join(", ")}))`));
  ok("表: サイト×札で一意・札＝駅の行は入れない・今の印は既定 TRUE", ct.includes("UNIQUE (site, label)") && ct.includes("CHECK (label <> station)") && ct.includes("is_current BOOLEAN NOT NULL DEFAULT TRUE"));
  ok("表: 字の長さの上限は純関数と同じ（札・駅 30・路線 40）", ct.includes(`label TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND ${ALIAS_TEXT_MAX})`) && ct.includes(`station TEXT NOT NULL CHECK (char_length(station) BETWEEN 1 AND ${ALIAS_TEXT_MAX})`)
    && ct.includes(`line TEXT CHECK (line IS NULL OR char_length(line) BETWEEN 1 AND ${ALIAS_LINE_MAX})`) && ct.includes("n INTEGER NOT NULL DEFAULT 0 CHECK (n >= 0)"));
  ok("表: 公開キーに開けない（ポリシー・GRANT・DISABLE が無い）", !/CREATE POLICY[^;]*site_station_aliases|GRANT[^;]*site_station_aliases|site_station_aliases DISABLE ROW LEVEL SECURITY/i.test(SQL));
  const ins = stmts[3] ?? "";
  const tuples = [...ins.matchAll(/\('(\w+)', '([^']+)', '([^']+)', 'code_seed', 0, '[^']*'\)/g)].map((m) => `${m[1]}|${m[2]}|${m[3]}`);
  ok("表: 種の INSERT は CODE_SEED_ALIASES と同じ8行・同じ並び", JSON.stringify(tuples) === JSON.stringify(CODE_SEED_ALIASES.map((x) => `${x.site}|${x.label}|${x.station}`)), tuples);
  ok("表: 種は毎晩流しても増えず、退役させた行を戻さない（ON CONFLICT (site, label) DO NOTHING）", ins.endsWith("ON CONFLICT (site, label) DO NOTHING;"));
  const blk = SQL.slice(SQL.indexOf("-- ── 2026-12-28 作業員W2（台帳 #2022"), SQL.indexOf("ON CONFLICT (site, label) DO NOTHING;") + 40);
  ok("表: このかたまりの説明の行は ; で終わらない（splitSql が文を切らない）・` と ${ が無い", blk.length > 200 && !blk.split("\n").some((l) => l.trim().startsWith("--") && /;\s*$/.test(l)) && !blk.includes("`") && !blk.includes("${"));
}

// ── 配る（aliasRowsToServe・aliasStationCheckOf・stationMapBodyWithAliases） ──
const seedRows: AliasRow[] = CODE_SEED_ALIASES.map((x) => ({ site: x.site, label: x.label, station: x.station, line: null, is_current: true }));
const isSt = aliasStationCheckOf([], stationKeyOf);
{
  const s0 = aliasRowsToServe(seedRows, { stationsOnly: true, isStation: isSt });
  ok("配る: 種の8組は守り on でも全部配る", s0.aliases.length === 8 && s0.held_back === 0 && s0.bad === 0, s0);
  ok("配る: 形は {site, name, label, line}（name＝駅の表の名・label＝サイトの札）", JSON.stringify(Object.keys(s0.aliases[0] ?? {})) === JSON.stringify(["site", "name", "label", "line"])
    && s0.aliases.some((x) => x.site === "itandi" && x.name === "北浜" && x.label === "大阪北浜" && x.line === null));
  const keyOf = (x: { site: string; label: string }) => `${x.site}\u0001${x.label}`;
  const sorted = [...s0.aliases].sort((p, q) => (keyOf(p) < keyOf(q) ? -1 : 1));
  ok("配る: 並びはサイト・札の字の順（毎回同じ・入れた順に依らない）", JSON.stringify(s0.aliases) === JSON.stringify(sorted)
    && JSON.stringify(aliasRowsToServe([...seedRows].reverse(), { stationsOnly: true, isStation: isSt }).aliases) === JSON.stringify(s0.aliases));
  const bad: Array<AliasRow | null> = [
    null,
    { site: "suumo", label: "梅田駅", station: "梅田" },
    { site: "realpro", label: "梅田", station: "梅田" },
    { site: "realpro", label: " 梅田", station: "梅田" },
    { site: "realpro", label: "<b>梅田", station: "梅田" },
    { site: "realpro", label: "あ".repeat(31), station: "梅田" },
    { site: "realpro", label: "大阪梅田", station: "梅田", is_current: false },
    { site: "realpro", label: "あびこ", station: "我孫子" },
  ];
  const sb = aliasRowsToServe([...seedRows, ...bad], { stationsOnly: false, isStation: isSt });
  ok("悪い入力: 知らないサイト・札＝駅・空白・記号・長すぎ・同じ札の2行目は bad で配らない（退役と空は数えずに外す）", sb.aliases.length === 8 && sb.bad === 6 && !sb.aliases.some((x) => x.label === "大阪梅田"), sb);
  const smRows = [{ token: "梅田", source: "not_station" }, { token: "なんば", source: "line_stations:1208" }];
  const isSt2 = aliasStationCheckOf(smRows, stationKeyOf);
  const guardRows: AliasRow[] = [
    { site: "realpro", label: "ら近い方", station: "我孫子" },
    { site: "realpro", label: "石橋駅前", station: "石橋" },
    { site: "itandi", label: "大阪梅田", station: "梅田" },
    { site: "itandi", label: "JR難波", station: "なんば" },
  ];
  const gOn = aliasRowsToServe(guardRows, { stationsOnly: true, isStation: isSt2 });
  const gOff = aliasRowsToServe(guardRows, { stationsOnly: false, isStation: isSt2 });
  ok("守り on: 場所でない札・駅の表に無い駅・学びの表で駅でない印の駅は配らない（held_back 3）", gOn.aliases.length === 1 && gOn.aliases[0]?.label === "JR難波" && gOn.held_back === 3, gOn);
  ok("守り off: 今の配る口と同じく外さない（held_back 0）", gOff.aliases.length === 4 && gOff.held_back === 0, gOff);
  const dupHeld = aliasRowsToServe([{ site: "realpro", label: "ら近い方", station: "我孫子" }, { site: "realpro", label: "ら近い方", station: "なんば" }], { stationsOnly: true, isStation: isSt });
  ok("同じ札: 最初の1行だけ見る（外した行の後ろの同じ札も配らない）", dupHeld.aliases.length === 0 && dupHeld.held_back === 1 && dupHeld.bad === 1, dupHeld);
  const lr = aliasRowsToServe([
    { site: "realpro", label: "あびこ", station: "我孫子", line: "御堂筋線" }, { site: "realpro", label: "難波", station: "なんば", line: "" }, { site: "realpro", label: "三宮", station: "三ノ宮", line: "線".repeat(41) },
  ], { stationsOnly: false, isStation: isSt });
  ok("路線: 読める字だけ渡す（空・長すぎは null）", lr.aliases.find((x) => x.label === "あびこ")?.line === "御堂筋線" && lr.aliases.find((x) => x.label === "難波")?.line === null && lr.aliases.find((x) => x.label === "三宮")?.line === null, lr);
  ok("上限: max で切る（既定 500）", aliasRowsToServe(seedRows, { stationsOnly: false, isStation: isSt, max: 3 }).aliases.length === 3 && ALIAS_SERVE_MAX === 500);
  ok("駅の名: 駅の表の名だけ（読み替えの字・知らない字・悪い字は駅でない）", isSt("我孫子") && !isSt("あびこ") && !isSt("石橋") && !isSt("") && !isSt(" 梅田"));
  const chk = (source: string | null) => aliasStationCheckOf([{ token: "我孫子", source }], stationKeyOf)("我孫子");
  ok("駅の名: 学びの表の印が否定の控え・駅でない・町・誤字なら駅でない（station_map の守りと同じ）", !chk("unknown") && !chk("not_station") && !chk("town:x") && !chk("typo:x") && chk(null) && chk("line_stations:1"));
}
{
  const body = stationMapRowsToServe([{ token: "梅田", source: "line_stations:1" }, { token: "x", source: "unknown" }], true);
  const opt = { stationsOnly: true, isStation: isSt };
  ok("返り: 表が無い・読めない（null）は今の返りのまま（同じ物）", stationMapBodyWithAliases(body, null, opt) === body);
  ok("返り: 表が空は今の返りのまま", stationMapBodyWithAliases(body, [], opt) === body);
  ok("返り: 今の行が0（全部退役）は今の返りのまま", stationMapBodyWithAliases(body, [{ site: "realpro", label: "あびこ", station: "我孫子", is_current: false }], opt) === body);
  ok("返り: 悪い行だけも今の返りのまま", stationMapBodyWithAliases(body, [{ site: "suumo", label: "あびこ", station: "我孫子" }], opt) === body);
  const withA = stationMapBodyWithAliases(body, seedRows, opt);
  ok("返り: 行がある時は今の鍵（stations・held_back）を変えずに aliases を足す（外した行が無ければ aliases_held_back は付けない）",
    withA.stations === body.stations && withA.held_back === body.held_back && withA.aliases?.length === 8 && JSON.stringify(Object.keys(withA)) === JSON.stringify(["stations", "held_back", "aliases"]), Object.keys(withA));
  ok("返り: 元の返りは書き換えない", !("aliases" in body) && !("aliases_held_back" in body));
  const onlyHeld = stationMapBodyWithAliases(body, [{ site: "realpro", label: "ら近い方", station: "我孫子" }], opt);
  ok("返り: 全部外した時は aliases を付けず aliases_held_back だけ", !("aliases" in onlyHeld) && onlyHeld.aliases_held_back === 1);
  const mixed = stationMapBodyWithAliases(body, [...seedRows, { site: "realpro", label: "ら近い方", station: "我孫子" }], opt);
  ok("返り: 配る行と外した行がある時は両方", mixed.aliases?.length === 8 && mixed.aliases_held_back === 1);
}

// ── 近い（言い方の違い） ──
ok("近い: 1字違い（3字以上）・含む", aliasNear("恵比須町", "恵美須町") && aliasNear("天神橋筋6丁目", "天神橋筋六丁目") && aliasNear("阿部野橋", "大阪阿部野橋") && aliasNear("石橋", "石橋阪大前"));
ok("近い: 同じ字・空・1字・2字どうしの1字違い・2字以上違い・真ん中に含むは近くない", !aliasNear("梅田", "梅田") && !aliasNear("", "梅田") && !aliasNear("堺", "境") && !aliasNear("北浜", "南浜") && !aliasNear("梅田", "難波") && !aliasNear("あびこ", "我孫子") && !aliasNear("天下茶屋", "天満") && !aliasNear("中島", "西中島南方"));
ok("近い: 頭か尻に含む（大阪北浜／北浜・石橋／石橋阪大前）", aliasNear("大阪北浜", "北浜") && aliasNear("北浜", "大阪北浜") && aliasNear("石橋阪大前", "石橋"));

// ── 学ぶ（証拠） ──
{
  const ev = aliasEvidenceOf([
    run({ run_id: "g1", site: "itandi", missing: ["我孫子"], labels: ["あびこ", "西田辺", "我孫子", "あびこ"], line: "御堂筋線" }),
    run({ run_id: "g3", site: "realpro", missing: ["天神橋筋六丁目"], labels: ["天神橋筋6丁目"] }),
    run({ run_id: "g4", site: "suumo", missing: ["我孫子"], labels: ["あびこ"] }),
    run({ run_id: "g5", site: "realpro", missing: ["霞ヶ丘"], labels: ["あびこ"] }),
    run({ run_id: "g6", site: "realpro", missing: [" 我孫子", ""], labels: ["あびこ"] }),
    // 駅の表に無い札（そのサイトの字）で、押せなかった駅の言い方の違い（種の 恵比須町・大阪北浜・石橋 と同じ形）
    run({ run_id: "g7", site: "realpro", missing: ["恵美須町"], labels: ["恵比須町", "動物園前"] }),
    run({ run_id: "g8", site: "itandi", missing: ["北浜"], labels: ["大阪北浜", "天満橋"] }),
    run({ run_id: "g9", site: "realpro", missing: ["石橋阪大前"], labels: ["石橋"] }),
    // 駅の表の別の駅の札（天満は天満橋と別の駅）・真ん中に含む札は数えない
    run({ run_id: "g10", site: "realpro", missing: ["天満橋"], labels: ["天満"] }),
    run({ run_id: "g11", site: "realpro", missing: ["西中島南方"], labels: ["中島"] }),
  ], D);
  const evOf = (id: string) => ev.filter((e) => e.run_id === id).map((e) => `${e.site}:${e.label}→${e.station}:${e.src}`);
  ok("札の証拠: 駅の表に無い札で言い方の違い（頭か尻に含む・1字違い）は数える（種と同じ形）", JSON.stringify([...evOf("g7"), ...evOf("g8"), ...evOf("g9")]) === JSON.stringify(["realpro:恵比須町→恵美須町:site_label", "itandi:大阪北浜→北浜:site_label", "realpro:石橋→石橋阪大前:site_label"]), ev);
  ok("札の証拠: 駅の表の別の駅の札・真ん中に含む札は数えない", evOf("g10").length === 0 && evOf("g11").length === 0, ev);
  ok("札の証拠: 押せなかった駅と、同じ回の画面の札が駅の表では同じ駅で拡張の鍵では違う字（同じ札は1回）", evOf("g1").length === 1 && ev[0]?.site === "itandi" && ev[0]?.label === "あびこ" && ev[0]?.station === "我孫子" && ev[0]?.src === "site_label" && ev[0]?.line === "御堂筋線" && ev[0]?.run_id === "g1", ev);
  ok("札の証拠: 拡張がもう押せる字（鍵が同じ 天神橋筋6丁目）・知らないサイト・駅の表に無い駅・悪い字は数えない", !ev.some((e) => ["g3", "g4", "g5", "g6"].includes(e.run_id)));

  const A1 = run({ run_id: "a1", missing: ["恵美須町"], pressed: ["天下茶屋"] });
  const H1 = run({ run_id: "human_h1", human: true, pressed: ["恵比須町", "天下茶屋", "なんば", "恵比須町"], prevRunId: "a1" });
  const A2 = run({ run_id: "a2", missing: ["恵美須町"], pressed: ["恵比須町"] });
  const IA = run({ run_id: "ia", site: "itandi", missing: ["恵美須町"] });
  const H2 = run({ run_id: "human_h2", human: true, pressed: ["恵比須町"], prevRunId: "ia" });
  const H3 = run({ run_id: "human_h3", human: true, pressed: ["恵比須町"], prevRunId: "human_hx" });
  const HX = run({ run_id: "human_hx", human: true, missing: ["恵美須町"], pressed: [] });
  const H4 = run({ run_id: "human_h4", human: true, missing: ["我孫子"], pressed: ["あびこ"] });
  const H5 = run({ run_id: "human_h5", human: true, pressed: ["恵比須町"], prevRunId: "nothing" });
  // 前の自動の回がもう押していた札（別の路線で押せた等）は、スタッフの手の直しの証拠にしない
  const A3 = run({ run_id: "a3", missing: ["恵美須町"], pressed: ["恵比須町"] });
  const H6 = run({ run_id: "human_h6", human: true, pressed: ["恵比須町"], prevRunId: "a3" });
  // 駅の表の別の駅（天満は天満橋と別の駅）を押した回は、字が近くても読み替えの証拠にしない
  const H7 = run({ run_id: "human_h7", human: true, missing: ["天満橋"], pressed: ["天満"] });
  const es = aliasEvidenceOf([A1, H1, A2, IA, H2, H3, HX, H4, H5, A3, H6, H7], D);
  const staff = es.filter((e) => e.src === "staff_press");
  ok("手押しの証拠: 人の回の押した札が前の自動の回の押せなかった駅の言い方の違い（駅の表に無い字・近い）", staff.some((e) => e.run_id === "human_h1" && e.label === "恵比須町" && e.station === "恵美須町" && e.site === "realpro"), staff);
  ok("手押しの証拠: 同じ回の押せなかった駅と駅の表で同じ駅の札（あびこ→我孫子）", staff.some((e) => e.run_id === "human_h4" && e.label === "あびこ" && e.station === "我孫子"), staff);
  ok("手押しの証拠: 前の自動の回で押せた札・別の駅の札は数えず、同じ回の同じ札は1回", staff.filter((e) => e.run_id === "human_h1").length === 1 && !es.some((e) => e.run_id === "human_h6"), es.filter((e) => e.run_id === "human_h6"));
  ok("手押しの証拠: 自動の回・別のサイトの前の回・人の前の回・無い前の回からは作らない", !es.some((e) => ["a2", "a3", "human_h2", "human_h3", "human_h5", "human_h7"].includes(e.run_id)) && staff.length === 2, es);
}

// ── 学ぶ（書く案） ──
{
  const ev: AliasEvidence[] = [
    E("itandi", "あびこ", "我孫子", "r1", { line: "御堂筋線" }), E("itandi", "あびこ", "我孫子", "r2", { line: "御堂筋線", at: AT2 }),
    E("realpro", "恵比須町", "恵美須町", "r3", { src: "staff_press" }),
    E("realpro", "大阪北浜", "北浜", "r4"), E("realpro", "大阪北浜", "梅田", "r5"),
    E("realpro", "石橋前", "石橋", "r6"), E("realpro", "石橋前", "石橋", "r7"),
    E("realpro", "JR難波", "なんば", "r8", { src: "staff_press", line: "A" }), E("realpro", "JR難波", "なんば", "r9", { line: "B" }),
    E("reins", "天下茶屋駅", "天下茶屋", "r10"), E("reins", "天下茶屋駅", "天下茶屋", "r10"),
    E("itandi", "阿部野橋", "大阪阿部野橋", "r11", { at: "x" }), E("itandi", "阿部野橋", "大阪阿部野橋", "r12", { at: "y" }),
  ];
  const p = aliasLearnPlanOf(ev, [], { canon: stationKeyOf });
  const w = (label: string) => p.write.find((x) => x.label === label);
  const u = (label: string) => p.unsure.find((x) => x.label === label);
  ok("書く案: 2回以上・駅が1つ・駅の表の名・表に無い物だけ書く", p.write.length === 2 && !!w("あびこ") && !!w("JR難波"), p.write);
  ok("書く案: 回の数・最後に見た時刻・路線（全部同じ時だけ）", w("あびこ")?.n === 2 && w("あびこ")?.last_seen_at === AT2 && w("あびこ")?.line === "御堂筋線" && w("JR難波")?.line === null);
  ok("書く案: 出どころはスタッフの手の証拠が1つでもあれば staff_press", w("JR難波")?.src === "staff_press" && w("あびこ")?.src === "site_label");
  ok("迷う: 1回だけ（同じ回の2つの証拠も1回）", u("恵比須町")?.why === "once" && u("天下茶屋駅")?.why === "once" && u("天下茶屋駅")?.runs === 1);
  ok("迷う: 同じ札に別の駅", u("大阪北浜")?.why === "conflict" && JSON.stringify(u("大阪北浜")?.stations) === JSON.stringify(["北浜", "梅田"]));
  ok("外す: 駅の表に無い駅の名・時刻の読めない証拠", p.skip.notStation === 1 && p.skip.badAt === 1 && !w("石橋前") && !w("阿部野橋"));
  ok("数: 証拠の数・上限の既定", p.evidence === ev.length && p.max === ALIAS_WRITE_MAX && ALIAS_WRITE_MAX === 20 && ALIAS_MIN_RUNS === 2 && !p.over);
  ok("並び: 毎回同じ（証拠の順に依らない）", JSON.stringify(aliasLearnPlanOf([...ev].reverse(), [], { canon: stationKeyOf }).write.map((x) => x.label)) === JSON.stringify(p.write.map((x) => x.label)));
  ok("回の数: minRuns=1 なら1回でも書く", aliasLearnPlanOf([E("realpro", "恵比須町", "恵美須町", "r3")], [], { canon: stationKeyOf, minRuns: 1 }).write.length === 1);

  const existing: AliasRow[] = [
    { site: "itandi", label: "あびこ", station: "我孫子", is_current: true, n: 5 },
    { site: "realpro", label: "JR難波", station: "なんば", is_current: false },
    { site: "realpro", label: "恵比須町", station: "恵美須町", is_current: true },
    { site: "realpro", label: "三宮", station: "三ノ宮", is_current: true },
  ];
  const p2 = aliasLearnPlanOf([...ev, E("realpro", "三宮", "梅田", "r13"), E("realpro", "三宮", "梅田", "r14")], existing, { canon: stationKeyOf });
  ok("表: もう同じ駅の行は書かずに数と時刻だけ（1回だけでも）", p2.touch.length === 2 && p2.touch.some((x) => x.label === "あびこ") && p2.touch.some((x) => x.label === "恵比須町") && p2.write.length === 0, p2);
  ok("表: 退役した行は学びで生き返らせない", p2.skip.retired === 1 && !p2.write.some((x) => x.label === "JR難波") && !p2.touch.some((x) => x.label === "JR難波"));
  ok("表: 表の行と別の駅は迷う（書き換えない）", p2.unsure.some((x) => x.label === "三宮" && x.why === "table_other" && JSON.stringify(x.stations) === JSON.stringify(["三ノ宮", "梅田"])));
  const seedsAsTable = CODE_SEED_ALIASES.map((x) => ({ site: x.site, label: x.label, station: x.station, src: "code_seed", is_current: true }));
  const p3 = aliasLearnPlanOf([E("realpro", "あびこ", "我孫子", "s1"), E("realpro", "あびこ", "我孫子", "s2")], seedsAsTable, { canon: stationKeyOf });
  ok("表がまだ無い時（種を表とみなす）: 種と同じ組は書く案に出さない", p3.write.length === 0 && p3.touch.length === 1);

  const many = Array.from({ length: 3 }, (_, i) => [E("realpro", `札${i}`, "梅田", `m${i}a`), E("realpro", `札${i}`, "梅田", `m${i}b`)]).flat();
  const pOver = aliasLearnPlanOf(many, [], { canon: stationKeyOf, max: 2 });
  ok("上限: 書く案が max を超えた回は1つも書かない", pOver.over && pOver.write.length === 0 && pOver.skip.overMax === 3, pOver);
  const pAt = aliasLearnPlanOf(many, [], { canon: stationKeyOf, max: 3 });
  ok("上限: ちょうど max は書く", !pAt.over && pAt.write.length === 3);

  const ins = aliasInsertRowOf(w("あびこ")!);
  ok("書く行: 表の列の名・今の行・最初と最後に見た時刻は証拠の最後", JSON.stringify(Object.keys(ins).sort()) === JSON.stringify(["first_seen_at", "is_current", "label", "last_seen_at", "line", "n", "site", "src", "station"])
    && ins.is_current === true && ins.first_seen_at === AT2 && ins.last_seen_at === AT2 && ins.src === "site_label" && ins.n === 2);
  ok("書く行: 学びから code_seed は書かない", p.write.every((x) => x.src === "staff_press" || x.src === "site_label"));

  const line = aliasPlanLine(p, { mode: "dry", table: null });
  ok("朝の1行: 数だけ（札・駅の字は出さない）", !/あびこ|我孫子|北浜|梅田|恵比須町|難波/.test(line) && line.includes(`証拠 ${ev.length}`) && line.includes("書く案 2") && line.includes("迷う 1回だけ 2／別の駅 1") && line.includes("表の行 —"), line);
  ok("朝の1行: off・止めた・表が無い・書いた を言い分ける", aliasPlanLine(p, { mode: "off" }).includes("SITE_STATION_ALIAS_LEARN が off") && aliasPlanLine(p, { mode: "stopped" }).includes("STATION_LEARN_APPLY=off")
    && aliasPlanLine(p, { mode: "no_table" }).includes("表が無い") && aliasPlanLine(p, { mode: "apply", written: 1, touched: 0 }).includes("書いた 1") && aliasPlanLine(pOver, { mode: "dry" }).includes("上限 2 を超えた"));
}

// ── 配線（スイッチ・配る口・台本） ──
{
  const reg = readFileSync(join(root, "app", "lib", "switch-stage.ts"), "utf8");
  ok("名簿: SITE_STATION_ALIAS_LEARN は既定 off で1本だけ", (reg.match(/name: "SITE_STATION_ALIAS_LEARN", defaultStage: \{ kind: "off" \}/g) ?? []).length === 1);
  const route = readFileSync(join(root, "app", "api", "station-map", "route.ts"), "utf8").replace(/\r\n/g, "\n");
  const getBody = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  ok("配る口: GET は駅の表と並べて読み替えの表を読み、今の返りに足す", getBody.includes("readSiteAliases(db),") && getBody.includes("stationMapBodyWithAliases(served, aliasRows, { stationsOnly, isStation: aliasStationCheckOf(data ?? [], stationKeyOf) })"));
  ok("配る口: 守りの段は入れ物に入ってから読む", getBody.indexOf("const stationsOnly = stagedOn(\"STATION_MAP_SERVE_STATIONS_ONLY\")") > getBody.indexOf("enterSwitchStage(ctx)") && getBody.indexOf("enterSwitchStage(ctx)") > 0);
  const readFn = route.slice(route.indexOf("async function readSiteAliases"), route.indexOf("export async function GET"));
  ok("配る口: 読み替えの表が読めない時は null（駅の表の返りを止めない・500 にしない）", readFn.includes("return error ? null") && readFn.includes("} catch {") && readFn.includes("return null;") && readFn.includes(".eq(\"is_current\", true)") && readFn.includes(".from(SITE_STATION_ALIAS_TABLE)"));
  ok("配る口: 読むだけ（insert・update・upsert・delete が無い）・1,000行より小さい上限", !/\.(insert|update|upsert|delete)\(/.test(readFn) && readFn.includes(".limit(ALIAS_SERVE_MAX)"));

  const scr = readFileSync(join(root, "scripts", "station-miss-learn.ts"), "utf8").replace(/\r\n/g, "\n");
  const wStart = scr.indexOf("if ((has(\"apply-sure\") || has(\"apply-alias\")) && aliasDry) {");
  const up = scr.indexOf(".upsert(aliasInsertRowOf(");
  const gate = scr.slice(wStart, up);
  ok("台本: 書くのは --apply-sure か --apply-alias で、STATION_LEARN_APPLY=off・スイッチ off・表が読めない時は書かない・書く前に控える",
    wStart > 0 && up > wStart && gate.includes("runWithSwitchStage(await loadSwitchStageCtx(null), () => stagedOn(\"SITE_STATION_ALIAS_LEARN\"))") /* 名前は直書き（段の届きの試験 stage-coverage が数える形・統括役 12/28 晩の束） */ && gate.includes("=== \"off\") console.log")
    && gate.includes("else if (!learnOn)") && gate.includes("else if (!aliasTableRows)") && gate.includes("saveA(); // 書く前に控える"));
  const yesAt = scr.indexOf("if (!has(\"yes\")) return;", scr.indexOf("const revertAliasId = arg(\"revert-alias\")"));
  const elseAt = scr.indexOf("else {", scr.indexOf("else if (!aliasTableRows)"));
  const writes = [...scr.matchAll(/\.from\(SITE_STATION_ALIAS_TABLE\)\.(upsert|update|insert|delete)\(/g)].map((m) => m.index ?? -1);
  ok("台本: 読み替えの表に書くのは、書く口（スイッチの後）と戻す口（--yes の後）だけ・消さない", writes.length === 4 && yesAt > 0 && writes.every((x) => (x > yesAt && x < wStart) || x > elseAt) && !/\.from\(SITE_STATION_ALIAS_TABLE\)\.delete\(/.test(scr), { writes, yesAt, wStart, elseAt });
  ok("台本: 読み替えの表は頁で読む（.limit で黙って切らない）", scr.includes("fetchAllRowsResult<AliasRow>((a, b) => sb.from(SITE_STATION_ALIAS_TABLE)") && !/from\(SITE_STATION_ALIAS_TABLE\)[^\n]*\.limit\(/.test(scr));
  const dryTry = scr.indexOf("let aliasDry:"), dryCatch = scr.indexOf("案を作れなかった（今の駅の学びは続ける）"), applyCatch = scr.indexOf("書く所で落ちた（今の駅の学びは続ける"), wantApply = scr.indexOf("const wantApply = has(\"apply-sure\") || has(\"apply-close\");");
  ok("台本: 読み替えの表の案と書く所が落ちても、今の駅の学び（--apply-sure の当てる所）は止めない（try の外で後ろに続く）",
    dryTry > 0 && scr.indexOf("  try {", dryTry) < dryCatch && dryCatch < wStart && wStart < applyCatch && applyCatch < wantApply && scr.slice(wStart, applyCatch).includes("} catch (e) {"), { dryTry, dryCatch, wStart, applyCatch, wantApply });
  ok("台本: 学ぶ材料に人の回の印（human_）と前の回の印（prev_run_id）", scr.includes("human: a.run_id.startsWith(\"human_\")") && scr.includes("prev:filled->prev_run_id"));
}

console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
