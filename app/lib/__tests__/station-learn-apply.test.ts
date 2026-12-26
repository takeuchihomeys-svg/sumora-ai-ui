// app/lib/__tests__/station-learn-apply.test.ts — 駅・言葉の学びの「確かな3つ」＋竹内さんが決めた町→所在地の案・控え・戻し・朝の数（純関数）
// 実行: npx tsx app/lib/__tests__/station-learn-apply.test.ts（全部通れば exit 0）
// 2026-12-26 作業員W2（台帳 #1445・KB b7a0c71e・bd51a29b・a56c86d6・ef2dd425）。名前は駅・町の名前だけ（お客様の名前・本文は使わない）
import assert from "node:assert/strict";
import {
  applyIdOf, lineMarkOf, applyTagOf, ownerMarkOf, isAutoEditableSource, codeTableTypoOf, planSureApply, countByKind, journalOf, parseApplyJournal,
  revertDecisionOf, foldSummary, parseSummary, stationLearnApplyFactOf, sureApplyLine, changeKeyOf, SURE_KINDS, STATION_LEARN_VERSION,
  outsideOsakaOf, outsideNoteOf, zeroKinds, PENDING_OWNER_TOKENS, OUTSIDE_OSAKA_DECISION, OUTSIDE_OSAKA_STATIONS,
  OWNER_NOT_STATION, NOT_STATION_DECISION, NOT_STATION_MARK, PROPOSE_PREFIX,
  type SmRowFull, type CauseRowLite, type RegionRowLite, type TownWardInput, type SureChange, type StationLearnEvent, type OutsideInput,
  type NotStationInput, type NotStationSuspect,
} from "../station-learn-apply";
import { AREA_TOWN_WARDS } from "../area-town-words";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => {
  try { f(); pass++; } catch (e) { fail++; console.error(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
};

const NOW = Date.parse("2026-12-26T04:30:00.000Z"); // JST 13:30
const ID = applyIdOf(NOW);
const ISO = new Date(NOW).toISOString();
const SEN = "大阪市高速軌道千日前線", IMA = "大阪市高速軌道今里筋線", SAITO = "大阪モノレール彩都線";
const base = { applyId: ID, nowIso: ISO, lines: [], typos: [], closes: [], rows: [] as SmRowFull[], causes: [] as CauseRowLite[] };

t("id・印の形", () => {
  assert.equal(ID, "sml-20261226-1330");
  assert.equal(lineMarkOf(ID), "miss_learn:1226");
  assert.equal(lineMarkOf("壊れた id"), "miss_learn:0000");
  assert.equal(applyTagOf(ID), "当て sml-20261226-1330");
  assert.equal(ownerMarkOf("bd51a29b"), "owner:bd51a29b");
  assert.equal(ownerMarkOf(" "), "owner:?");
  assert.deepEqual([...SURE_KINDS], ["line", "typo", "close", "ward", "town", "ignore", "not_station"]);
  assert.deepEqual(zeroKinds(), { line: 0, typo: 0, close: 0, ward: 0, town: 0, ignore: 0, not_station: 0 });
});

t("自動で書いてよい印（許しの一覧）", () => {
  for (const s of [null, "", "hardcoded", "unknown", "ai", "web_search", "line_stations:1223", "seed_maps:1208", "drift_fix:1208", "miss_learn:1226"]) assert.equal(isAutoEditableSource(s), true, String(s));
  for (const s of ["manual", "drift_hold:1208", "town:大阪市西区", "typo:香櫨園", "not_station", "owner:bd51a29b", "なにか新しい印"]) assert.equal(isAutoEditableSource(s), false, String(s));
});

t("コードの表の誤字（漢字1字違いだけ）", () => {
  const alias: Record<string, string> = { 鴨野: "鴫野", 中埠頭: "中ふ頭", 八戸の里: "八戸ノ里", 香花園: "香櫨園", 天六: "天神橋筋六丁目", 野田阪神前: "野田阪神" };
  const graph = new Set(["鴫野", "中ふ頭", "八戸ノ里", "香櫨園", "天神橋筋六丁目", "野田阪神"]);
  const deps = { aliasOf: (x: string) => alias[x], keyOf: (x: string) => x, isGraphStation: (x: string) => graph.has(x), isExactStation: (x: string) => graph.has(x) };
  assert.equal(codeTableTypoOf("鴨野", deps), "鴫野");
  assert.equal(codeTableTypoOf("香花園", deps), "香櫨園");
  assert.equal(codeTableTypoOf("中埠頭", deps), null, "漢字とかなの書き方の違いは誤字にしない");
  assert.equal(codeTableTypoOf("八戸の里", deps), null, "の/ノ は誤字にしない");
  assert.equal(codeTableTypoOf("天六", deps), null, "略称は誤字にしない");
  assert.equal(codeTableTypoOf("鴫野", deps), null, "別名の表に無い字");
  assert.equal(codeTableTypoOf("鴨野", { ...deps, isGraphStation: () => true }), null, "その字が路線図の駅なら誤字ではない");
  assert.equal(codeTableTypoOf("鴨野", { ...deps, isExactStation: () => false }), null, "直す先が路線図の正式名でない");
});

t("① 路線の直し: 当てる・済み・止める", () => {
  const rows: SmRowFull[] = [
    { token: "A駅", realpro_lines: [IMA], source: "hardcoded", confidence: 100 },
    { token: "B駅", realpro_lines: [SEN], source: "line_stations:1223", confidence: 90 },
    { token: "M駅", realpro_lines: [IMA], source: "manual", confidence: 100 },
    { token: "X駅", realpro_lines: [IMA], source: "hardcoded", confidence: 100 },
  ];
  const p = planSureApply({ ...base, rows, lines: [
    { token: "A駅", graphLines: [SEN], codeLines: [], exact: true },
    { token: "B駅", graphLines: [SEN], codeLines: [IMA], exact: true }, // DB は直っている・拡張の表が古い
    { token: "M駅", graphLines: [SEN], codeLines: [], exact: true },
    { token: "N駅", graphLines: [SEN], codeLines: [IMA], exact: true }, // DB に行が無い
    { token: "能勢電平野", graphLines: [SEN], codeLines: [], exact: false },
    { token: "X駅", graphLines: ["架空の線"], codeLines: [], exact: true },
    { token: "Z駅", graphLines: [], codeLines: [], exact: true },
    { token: "A駅", graphLines: [SEN], codeLines: [], exact: true }, // 同じ駅は1回
  ] });
  const ch = p.changes.filter((c) => c.kind === "line");
  assert.equal(ch.length, 1);
  const a = ch[0] as Extract<SureChange, { kind: "line" }>;
  assert.equal(a.token, "A駅");
  assert.deepEqual(a.after.realpro_lines, [SEN]);
  assert.deepEqual(a.after.itandi_lines, ["高速電気軌道第5号線(大阪メトロ千日前線)"]);
  assert.equal(a.after.reins_line, "大阪メトロ千日前線");
  assert.equal(a.after.source, "miss_learn:1226");
  assert.equal(a.after.confidence, 90);
  assert.deepEqual(a.before.realpro_lines, [IMA], "前の値を控える");
  assert.equal(p.already.line, 1, "B駅は DB が合っている＝済み");
  assert.deepEqual(p.codeStale.map((x) => x.token).sort(), ["B駅", "N駅"], "拡張の表の直し（カーソルへ）");
  const heldWhy = Object.fromEntries(p.held.map((h) => [h.key, h.why]));
  assert.match(heldWhy["M駅"], /manual/);
  assert.match(heldWhy["N駅"], /行が無い/);
  assert.match(heldWhy["能勢電平野"], /字が違う/);
  assert.match(heldWhy["X駅"], /対応表に無い/);
  assert.match(heldWhy["Z駅"], /路線が無い/);
  const blocked = planSureApply({ ...base, rows, lines: [{ token: "A駅", graphLines: [SEN], codeLines: [], exact: true }], blocked: new Set(["line|A駅"]) });
  assert.equal(blocked.changes.length, 0, "前に戻した物は2度と当てない");
});

t("② 誤字の印・③ 後で押せた行を閉じる", () => {
  const rows: SmRowFull[] = [
    { token: "鴨野", realpro_lines: ["JR学研都市線"], source: "hardcoded", confidence: 100 },
    { token: "香花園", realpro_lines: [], source: "typo:香櫨園", confidence: 0 },
    { token: "鴫野手", realpro_lines: ["JR学研都市線"], source: "manual", confidence: 100 },
  ];
  const causes: CauseRowLite[] = [
    { cause_key: "station_missing:realpro:-:鴨野", status: "open" },
    { cause_key: "station_missing:itandi:-:天六", status: "open" },
    { cause_key: "station_missing:itandi:-:天満", status: "fixed", fixed_at: "2026-12-23T05:21:00Z" },
  ];
  const p = planSureApply({ ...base, rows, causes,
    typos: [{ token: "鴨野", canonical: "鴫野", from: "cause" }, { token: "香花園", canonical: "香櫨園", from: "cause" }, { token: "鴫野手", canonical: "鴫野", from: "cause" }, { token: "無い駅", canonical: "鴫野", from: "cause" }],
    closes: [{ cause_key: "station_missing:itandi:-:天六", fixed_in_version: "2.6.10", run_id: "run-1", at: "2026-12-25T01:00:00Z" }, { cause_key: "station_missing:itandi:-:天満", fixed_in_version: "2.6.10", run_id: "run-2", at: "2026-12-25T01:00:00Z" }],
  });
  const n = countByKind(p.changes);
  assert.equal(n.typo, 1);
  assert.equal(n.close, 1);
  const ty = p.changes.find((c) => c.kind === "typo") as Extract<SureChange, { kind: "typo" }>;
  assert.deepEqual(ty.after, { source: "typo:鴫野", confidence: 0 });
  assert.deepEqual(ty.before, { source: "hardcoded", confidence: 100 });
  assert.equal(p.already.typo, 2, "印済み・行が無い＝当てる物なし");
  assert.ok(p.held.some((h) => h.kind === "typo" && h.key === "鴫野手"), "手直しの行は止める");
  const cl = p.changes.find((c) => c.kind === "close") as Extract<SureChange, { kind: "close" }>;
  assert.equal(cl.after.status, "fixed");
  assert.equal(cl.after.fixed_in_version, "2.6.10");
  assert.ok(cl.after.note!.includes(applyTagOf(ID)), "戻す時の当ての印");
  assert.equal(p.already.close, 1);
});

// ④⑤③' 竹内さんが所在地と決めた町の語（12/26・KB bd51a29b）
const towns: TownWardInput[] = Object.entries(AREA_TOWN_WARDS).map(([token, v]) => ({ token, ward: v.ward, kb: v.kb, basis: v.basis }));
const townRows: SmRowFull[] = ["柏里", "野里", "花川"].map((token) => ({ token, realpro_lines: [], itandi_lines: [], source: "unknown", confidence: 0 }));
const townCauses: CauseRowLite[] = ["柏里", "野里", "花川"].flatMap((x) => [
  { cause_key: `station_missing:realpro:-:${x}`, status: "open" }, { cause_key: `area_unresolved:itandi:${x}`, status: "open" },
]);

t("決めの表の形（3語・西淀川区・KB と問いの id）", () => {
  assert.deepEqual(Object.keys(AREA_TOWN_WARDS), ["柏里", "野里", "花川"]);
  for (const v of Object.values(AREA_TOWN_WARDS)) {
    assert.equal(v.ward, "大阪市西淀川区");
    assert.equal(v.kb, "bd51a29b");
    assert.match(v.basis, /d596a38e/);
  }
});

t("④ 配る表の区を足す・⑤ 町の印・③' 決めで閉じる（12/26 の本番と同じ形）", () => {
  const p = planSureApply({ ...base, rows: townRows, causes: townCauses, towns, regions: [] });
  const n = countByKind(p.changes);
  assert.deepEqual(n, { line: 0, typo: 0, close: 6, ward: 3, town: 3, ignore: 0, not_station: 0 });
  assert.equal(p.held.length, 0);
  assert.equal(p.over, false, "12 は上限 20 の内");
  const w = p.changes.find((c) => c.kind === "ward" && c.token === "柏里") as Extract<SureChange, { kind: "ward" }>;
  assert.equal(w.before, null, "行が無い＝足す（戻す時は消す）");
  assert.deepEqual(w.after, { ward: "大阪市西淀川区", confidence: 100, source: "owner:bd51a29b", priority: 100 });
  const tw = p.changes.find((c) => c.kind === "town" && c.token === "柏里") as Extract<SureChange, { kind: "town" }>;
  assert.deepEqual(tw.before, { source: "unknown", confidence: 0 });
  assert.deepEqual(tw.after, { source: "town:大阪市西淀川区", confidence: 0 });
  const cl = p.changes.filter((c) => c.kind === "close") as Array<Extract<SureChange, { kind: "close" }>>;
  assert.ok(cl.every((c) => c.after.fixed_in_version === null), "版は空＝閉じた後に同じ原因が出たら再発");
  assert.ok(cl.every((c) => c.after.note!.includes(applyTagOf(ID)) && c.after.note!.includes("bd51a29b")));
  // 並び: 語ごとに ④ → ⑤ → ③'（書く側は ④ が当たった語だけ閉じる）
  const order = p.changes.map((c) => c.kind);
  assert.deepEqual(order, ["ward", "town", "close", "close", "ward", "town", "close", "close", "ward", "town", "close", "close"]);
});

t("④ 済み・止める・直す（区の行がある時）", () => {
  const regions: RegionRowLite[] = [
    { token: "柏里", ward: "大阪市西淀川区", source: "owner:bd51a29b", confidence: 100, priority: 100 }, // 済み
    { token: "野里", ward: "門真市", source: "hardcoded", confidence: 100, priority: 0 },              // 拡張のコードの表と違う＝止める
    { token: "花川", ward: "大阪市淀川区", source: "ai", confidence: 75, priority: 0 },                 // AI の学び＝直す
  ];
  const p = planSureApply({ ...base, rows: townRows, causes: townCauses, towns, regions });
  assert.equal(p.already.ward, 1);
  assert.ok(p.held.some((h) => h.kind === "ward" && h.key === "野里" && /門真市/.test(h.why)));
  const w = p.changes.find((c) => c.kind === "ward") as Extract<SureChange, { kind: "ward" }>;
  assert.equal(w.token, "花川");
  assert.deepEqual(w.before, { ward: "大阪市淀川区", confidence: 75, source: "ai", priority: 0 });
  const closedTokens = p.changes.filter((c) => c.kind === "close").map((c) => (c as Extract<SureChange, { kind: "close" }>).cause_key.split(":").pop());
  assert.deepEqual([...new Set(closedTokens)].sort(), ["花川", "柏里"].sort(), "止めた野里の原因の行は閉じない（配る表に入らないと直っていない）");
});

t("⑤ 町の印を止める・済み", () => {
  const rows: SmRowFull[] = [
    { token: "柏里", realpro_lines: ["JR東西線"], source: "hardcoded", confidence: 100 }, // 路線のある行
    { token: "野里", realpro_lines: [], source: "town:門真市", confidence: 0 },          // 別の町の印
    // 花川は行が無い＝足さない
  ];
  const p = planSureApply({ ...base, rows, causes: [], towns, regions: [] });
  assert.equal(countByKind(p.changes).town, 0);
  assert.ok(p.held.some((h) => h.kind === "town" && h.key === "柏里" && /路線のある行/.test(h.why)));
  assert.ok(p.held.some((h) => h.kind === "town" && h.key === "野里" && /別の町の印/.test(h.why)));
  assert.equal(p.already.town, 1);
  const done = planSureApply({ ...base, rows: [{ token: "柏里", source: "town:大阪市西淀川区", confidence: 0 }], causes: [], towns: [towns[0]], regions: [] });
  assert.equal(done.already.town, 1, "印済み");
});

t("悪い入力: 決めの表の形の誤り・only の絞り", () => {
  const bad = planSureApply({ ...base, rows: townRows, causes: townCauses, towns: [{ token: "柏里", ward: "", kb: "bd51a29b", basis: "" }, { token: "野里", ward: "大阪市西淀川区", kb: "", basis: "" }, { token: "花川", ward: "西淀川", kb: "x", basis: "" }], regions: [] });
  assert.equal(bad.changes.length, 0, "区の名前・KB の id が無い物は1つも当てない");
  assert.equal(bad.held.length, 3);
  const onlyWard = planSureApply({ ...base, rows: townRows, causes: townCauses, towns, regions: [], only: new Set(["ward"] as const) });
  assert.deepEqual(countByKind(onlyWard.changes), { line: 0, typo: 0, close: 0, ward: 3, town: 0, ignore: 0, not_station: 0 });
  const onlyClose = planSureApply({ ...base, rows: townRows, causes: townCauses, towns, regions: [], only: new Set(["close"] as const) });
  assert.equal(onlyClose.changes.length, 0, "配る表に区が無いまま閉じない");
  const blocked = planSureApply({ ...base, rows: townRows, causes: townCauses, towns, regions: [], blocked: new Set(["ward|柏里", "town|野里", "close|area_unresolved:itandi:花川"]) });
  assert.ok(blocked.held.some((h) => h.key === "柏里" && h.kind === "ward"));
  assert.ok(blocked.held.some((h) => h.key === "野里" && h.kind === "town"));
  assert.ok(blocked.held.some((h) => h.key === "area_unresolved:itandi:花川"));
  assert.ok(!blocked.changes.some((c) => c.kind === "close" && c.cause_key.endsWith(":柏里")), "区を止めた語は閉じない");
  const over = planSureApply({ ...base, rows: townRows, causes: townCauses, towns, regions: [], max: 5 });
  assert.equal(over.over, true, "上限を超えたら1つも当てない（書く側）");
});

t("控えの読み書き（形の確かめ）", () => {
  const p = planSureApply({ ...base, rows: townRows, causes: townCauses, towns, regions: [] });
  const j = journalOf(p, ISO);
  const back = parseApplyJournal(JSON.stringify(j));
  assert.ok(back);
  assert.equal(back!.changes.length, 12);
  assert.equal(parseApplyJournal("{"), null);
  assert.equal(parseApplyJournal(JSON.stringify({ ...j, version: "station-learn@0" })), null, "版が違う");
  assert.equal(parseApplyJournal(JSON.stringify({ ...j, applyId: "x-1" })), null, "id の形");
  assert.equal(parseApplyJournal(JSON.stringify({ ...j, changes: [{ kind: "zzz", token: "a", before: {}, after: {} }] })), null, "知らない種類");
  assert.equal(parseApplyJournal(JSON.stringify({ ...j, changes: [{ kind: "town", token: "a", before: null, after: {} }] })), null, "前の値が null でよいのは区を足した時だけ");
  assert.ok(parseApplyJournal(JSON.stringify({ ...j, changes: [{ kind: "ward", token: "a", before: null, after: { ward: "大阪市西淀川区" } }] })));
  assert.equal(changeKeyOf(p.changes[0]), "ward|柏里");
});

t("戻してよいか", () => {
  const p = planSureApply({ ...base, rows: townRows, causes: townCauses, towns, regions: [] });
  const w = p.changes.find((c) => c.kind === "ward")!;
  const tw = p.changes.find((c) => c.kind === "town")!;
  const cl = p.changes.find((c) => c.kind === "close")!;
  const wardNow: RegionRowLite = { token: "柏里", ward: "大阪市西淀川区", source: "owner:bd51a29b", confidence: 100, priority: 100 };
  assert.deepEqual(revertDecisionOf(w, wardNow, ID, "ok"), { restore: true, remove: true, why: "足した区の行を消す" });
  assert.equal(revertDecisionOf(w, { ...wardNow, source: "manual" }, ID, "ok").restore, false, "後で手直しされた行は触らない");
  assert.equal(revertDecisionOf(w, wardNow, ID, "skip:x").restore, false, "当てていない物は戻さない");
  assert.equal(revertDecisionOf(w, null, ID, "ok").restore, false);
  const upd = { ...w, before: { ward: "大阪市淀川区", confidence: 75, source: "ai", priority: 0 } } as SureChange;
  assert.deepEqual(revertDecisionOf(upd, wardNow, ID, "ok"), { restore: true, why: "区を前の値に戻す" });
  assert.equal(revertDecisionOf(tw, { token: "柏里", source: "town:大阪市西淀川区" }, ID, "ok").restore, true);
  assert.equal(revertDecisionOf(tw, { token: "柏里", source: "manual" }, ID, "ok").restore, false);
  assert.equal(revertDecisionOf(cl, { cause_key: "x", status: "fixed", note: `… ${applyTagOf(ID)}）` }, ID, "ok").restore, true);
  assert.equal(revertDecisionOf(cl, { cause_key: "x", status: "open", note: `… ${applyTagOf(ID)}）` }, ID, "ok").restore, false, "開き直した行");
  assert.equal(revertDecisionOf(cl, { cause_key: "x", status: "fixed", note: "人が書き直した" }, ID, "ok").restore, false);
  const line: SureChange = { kind: "line", token: "A駅", codeStale: false, why: "", before: { realpro_lines: [IMA], itandi_lines: null, reins_line: null, source: "hardcoded", confidence: 100 }, after: { realpro_lines: [SEN], itandi_lines: [], reins_line: "x", source: "miss_learn:1226", confidence: 90 } };
  assert.equal(revertDecisionOf(line, { token: "A駅", realpro_lines: [SEN], source: "miss_learn:1226" }, ID, "ok").restore, true);
  assert.equal(revertDecisionOf(line, { token: "A駅", realpro_lines: [SAITO], source: "miss_learn:1226" }, ID, "ok").restore, false, "路線が後で変わった");
});

t("要約と朝の点検の数", () => {
  const ev = (at: string, kind: "apply" | "revert", o: Partial<StationLearnEvent> = {}): StationLearnEvent => ({ at, kind, applyId: ID, line: 0, typo: 0, close: 0, ward: 0, town: 0, ignore: 0, not_station: 0, planned: 0, held: 0, codeStale: 0, over: false, ...o });
  let s = foldSummary(null, ev("2026-09-01T00:00:00Z", "apply", { line: 9 }), Date.parse("2026-09-01T00:00:00Z")); // 60日より古い回＝次に足す時に落ちる
  s = foldSummary(s, ev("2026-12-26T04:30:00Z", "apply", { ward: 3, town: 3, close: 6, planned: 12, codeStale: 2 }), NOW);
  s = foldSummary(s, ev("2026-12-26T04:40:00Z", "revert", { ward: 1 }), NOW, ["ward|柏里"]);
  assert.equal(s.events.length, 2, "古い回は落とす");
  assert.deepEqual(s.blocked.map((b) => b.key), ["ward|柏里"]);
  const back = parseSummary(JSON.parse(JSON.stringify(s)));
  assert.ok(back);
  assert.equal(back!.blocked.length, 1, "ward| の名簿も読める");
  const f = stationLearnApplyFactOf(s, NOW + 3_600_000)!;
  assert.equal(f.runs14d, 1);
  assert.equal(f.fixed14d, 6, "直した＝路線＋誤字＋配る表の区＋町の印");
  assert.equal(f.town14d, 6);
  assert.equal(f.closedByApply14d, 6);
  assert.equal(f.reverted7d, 1);
  assert.equal(f.codeStale, 2);
  assert.equal(f.lastApplyAt, "2026-12-26T04:30:00Z");
  // 前の形の要約（ward・town が無い）は 0 として読む
  const old = { version: STATION_LEARN_VERSION, updatedAt: "", events: [{ at: "2026-12-26T00:00:00Z", kind: "apply", applyId: ID, line: 1, typo: 0, close: 2 }], blocked: [] };
  const fo = stationLearnApplyFactOf(old, NOW)!;
  assert.equal(fo.fixed14d, 1);
  assert.equal(fo.town14d, 0);
  assert.equal(stationLearnApplyFactOf({ version: "x" }, NOW), null, "形が違えば null");
  assert.equal(stationLearnApplyFactOf(null, NOW), null);
});

t("朝の鎖の1行", () => {
  const p = planSureApply({ ...base, rows: townRows, causes: townCauses, towns, regions: [] });
  assert.match(sureApplyLine({ mode: "dry", plan: p }), /^駅の学び（確かな3つ・#1445）: 案（dry）／案 路線 0・誤字 0・閉じる 6・町→所在地 3\+3・大阪の外 0・駅でない印 0・止めた 0・済み 0/);
  assert.match(sureApplyLine({ mode: "apply", plan: p, applied: { line: 0, typo: 0, close: 6, ward: 3, town: 3, ignore: 0, not_station: 0 }, journalName: "apply-x.json" }), /当てた 路線 0・誤字 0・閉じる 6・町→所在地 6・大阪の外 0・駅でない印 0.*控え apply-x\.json$/);
  assert.match(sureApplyLine({ mode: "stopped", plan: p }), /止めてある（STATION_LEARN_APPLY=off/);
  const over = planSureApply({ ...base, rows: townRows, causes: townCauses, towns, regions: [], max: 1 });
  assert.match(sureApplyLine({ mode: "apply", plan: over, applied: zeroKinds() }), /当てない（案 12 が上限 1 を超えた/);
});

// ⑥ 大阪の外（竹内さんの決め 12/26・KB a56c86d6・問い 461b7e11「はい、学ばない（おすすめ）」）
t("大阪の外の読み: 外す物（12/26 の本番の原因の行の語）", () => {
  assert.equal(OUTSIDE_OSAKA_DECISION.kb, "a56c86d6");
  assert.equal(OUTSIDE_OSAKA_DECISION.question, "461b7e11");
  assert.deepEqual([...OUTSIDE_OSAKA_STATIONS].sort(), ["丹波口", "二条", "円町"].sort(), "問いの駅だけ（推測で足さない）");
  for (const w of ["円町", "二条", "丹波口", "京都市内", "京都市内も可", "新神戸", "東灘区", "灘区", "神戸市灘区", "名古屋市天白区", "名東区", "守山区", "長久手市", "昭和区", "京都", "奈良", "西宮北口", "東京都", "左京区", "伏見区"]) {
    assert.ok(outsideOsakaOf(w), `外す: ${w}`);
  }
  assert.match(outsideOsakaOf("新神戸")!, /神戸/);
  assert.match(outsideOsakaOf("丹波口")!, /問い 461b7e11/);
  assert.match(outsideOsakaOf("東灘区")!, /神戸・京都の区/);
  assert.match(outsideOsakaOf("名東区")!, /名古屋/);
});

t("大阪の外の読み: 外さない物（尼崎・三ノ宮・大阪の路線・向き・大阪の言葉）", () => {
  for (const w of ["三ノ宮", "三宮", "神戸三宮", "尼崎", "JR尼崎", "阪神尼崎", "尼崎市",            // 内覧できる（fact_viewing_area）
    "JR神戸線", "阪急京都線", "JR京都線", "京阪本線", "神戸線沿い", "奈良線",                          // 大阪の路線の名前
    "神戸方面", "京都寄り", "京都辺り",                                                                // 向きの言葉（読みの側で直す）
    "伊丹空港", "西宮原", "大阪府淀川区", "北区", "中央区", "西区", "南区", "京橋", "神崎川", "茨木", "泉大津", "河内長野", "柏里", "",
    "二条城の近く"]) {                                                                                  // 問いの駅は字のまま一致だけ
    assert.equal(outsideOsakaOf(w), null, `外さない: ${w || "（空）"}`);
  }
  assert.equal(outsideOsakaOf(null), null);
  assert.equal(outsideOsakaOf(undefined), null);
});

const outsideCauses: CauseRowLite[] = [
  { cause_key: "area_unresolved:itandi:丹波口", status: "open" },
  { cause_key: "station_missing:realpro:-:丹波口", status: "open" },
  { cause_key: "area_unresolved:realpro:京都市内", status: "open" },
  { cause_key: "area_unresolved:realpro:東灘区", status: "open" },
  { cause_key: "area_unresolved:realpro:名東区", status: "ignored", note: "人が外した" }, // 済み
  { cause_key: "area_unresolved:realpro:昭和区", status: "open" },                       // 問い 72a522ea（12/26 昼まで答え待ち・答え ef2dd425 の後は ⑥ で外す）
];
const outsideIn = (keys: string[]): OutsideInput[] => keys.map((k) => ({ cause_key: k, token: k.split(":").pop()!, reason: outsideOsakaOf(k.split(":").pop()!) ?? "" }));

const WAIT_SHOWA = { 昭和区: "72a522ea" }; // 答えが来る前の形（答え待ちの道の試験に使う）
t("⑥ 外す: open だけ ignored に・済み・答え待ち・戻した物", () => {
  const p = planSureApply({ ...base, causes: outsideCauses, outside: outsideIn(outsideCauses.map((c) => c.cause_key)), pending: WAIT_SHOWA });
  const ig = p.changes.filter((c) => c.kind === "ignore") as Array<Extract<SureChange, { kind: "ignore" }>>;
  assert.deepEqual(ig.map((c) => c.cause_key), ["area_unresolved:itandi:丹波口", "station_missing:realpro:-:丹波口", "area_unresolved:realpro:京都市内", "area_unresolved:realpro:東灘区"]);
  for (const c of ig) {
    assert.equal(c.after.status, "ignored");
    assert.equal(c.after.fixed_in_version, null, "画面の「無視」と同じ形（版は空）");
    assert.equal(c.after.fixed_at, null, "画面の「無視」と同じ形（閉じた時刻は空）");
    assert.ok(c.after.note!.includes(applyTagOf(ID)) && c.after.note!.includes("a56c86d6"), "戻す時の当ての印と決めの id");
    assert.deepEqual(c.before, { status: "open", fixed_in_version: null, fixed_at: null, note: null }, "前の値を控える");
  }
  assert.equal(p.already.ignore, 1, "人が外した行は済み");
  assert.ok(p.held.some((h) => h.kind === "ignore" && h.key === "area_unresolved:realpro:昭和区" && /72a522ea/.test(h.why)), "答え待ちの語は当てない");
  // 12/26 昼 答え ef2dd425 が来た後（既定の表は空）: 昭和区（名古屋市の区）の原因の行も ⑥ で外す
  assert.deepEqual(PENDING_OWNER_TOKENS, {}, "答えが来た語は表から消した");
  const after = planSureApply({ ...base, causes: outsideCauses, outside: outsideIn(outsideCauses.map((c) => c.cause_key)) });
  assert.ok(after.changes.some((c) => c.kind === "ignore" && c.cause_key === "area_unresolved:realpro:昭和区"), "答えの後は昭和区も外す");
  assert.equal(after.held.length, 0);
  assert.equal(changeKeyOf(ig[0]), "ignore|area_unresolved:itandi:丹波口");
  const blocked = planSureApply({ ...base, causes: outsideCauses, outside: outsideIn(["area_unresolved:itandi:丹波口"]), blocked: new Set(["ignore|area_unresolved:itandi:丹波口"]) });
  assert.equal(blocked.changes.length, 0, "前に戻した外しは2度と当てない");
  const onlyLine = planSureApply({ ...base, causes: outsideCauses, outside: outsideIn(["area_unresolved:itandi:丹波口"]), only: new Set(["line"] as const) });
  assert.equal(onlyLine.changes.length, 0, "only で絞れる");
});

t("⑥ 悪い入力: 尼崎・路線の名前・鍵と語の食い違い・同じ回に閉じる行は外さない", () => {
  const causes: CauseRowLite[] = [
    { cause_key: "area_unresolved:itandi:JR尼崎", status: "open" },
    { cause_key: "station_missing:itandi:JR神戸線:三ノ宮", status: "open" },
    { cause_key: "area_unresolved:itandi:二条", status: "open" },
    { cause_key: "route_missing:itandi:京都市営地下鉄烏丸線", status: "open" },
    { cause_key: "area_unresolved:itandi:円町", status: "open" },
  ];
  const outside: OutsideInput[] = [
    { cause_key: "area_unresolved:itandi:JR尼崎", token: "JR尼崎", reason: "誤った読み" },
    { cause_key: "station_missing:itandi:JR神戸線:三ノ宮", token: "三ノ宮", reason: "誤った読み" },
    { cause_key: "area_unresolved:itandi:二条", token: "円町", reason: "鍵と違う語" },
    { cause_key: "route_missing:itandi:京都市営地下鉄烏丸線", token: "京都市営地下鉄烏丸線", reason: "路線" },
    { cause_key: "area_unresolved:itandi:円町", token: "円町", reason: "京都の駅" },
    { cause_key: "area_unresolved:itandi:円町", token: "円町", reason: "京都の駅" }, // 同じ行は1回
  ];
  const p = planSureApply({ ...base, causes, outside });
  assert.deepEqual(p.changes.map((c) => c.kind === "ignore" ? c.cause_key : ""), ["area_unresolved:itandi:円町"], "確かに大阪の外の行だけ");
  const why = Object.fromEntries(p.held.map((h) => [h.key, h.why]));
  assert.match(why["area_unresolved:itandi:JR尼崎"], /読めない/, "内覧できる尼崎は呼ぶ側が誤っても外さない");
  assert.match(why["station_missing:itandi:JR神戸線:三ノ宮"], /読めない/);
  assert.match(why["area_unresolved:itandi:二条"], /鍵と語が合わない/);
  assert.match(why["route_missing:itandi:京都市営地下鉄烏丸線"], /鍵と語が合わない/, "路線の行（route_missing）は外さない");
  // 同じ回で ③ 後で押せた閉じがある行は外さない（閉じが先）
  const both = planSureApply({ ...base, causes: [{ cause_key: "area_unresolved:itandi:円町", status: "open" }],
    closes: [{ cause_key: "area_unresolved:itandi:円町", fixed_in_version: "2.6.10", run_id: "run-9", at: "2026-12-25T01:00:00Z" }], outside: outsideIn(["area_unresolved:itandi:円町"]) });
  assert.deepEqual(both.changes.map((c) => c.kind), ["close"]);
});

t("答え待ちの語はどの種類も当てない（③' の閉じも一緒に止まる）", () => {
  const p = planSureApply({ ...base, rows: townRows, causes: townCauses, towns, regions: [], pending: { 柏里: "q0000001" } });
  assert.ok(!p.changes.some((c) => (c.kind === "close" ? c.cause_key.endsWith(":柏里") : c.kind !== "ignore" && c.token === "柏里")), "柏里は1つも当てない");
  assert.equal(p.held.filter((h) => /q0000001/.test(h.why)).length, 4, "区・町の印・閉じ2つ");
  assert.equal(countByKind(p.changes).ward, 2, "ほかの語は今まで通り");
  const none = planSureApply({ ...base, rows: townRows, causes: townCauses, towns, regions: [], pending: {} });
  assert.equal(none.changes.length, 12);
  // 表の自分の名前だけを見る（継いだ名前には当たらない）
  const inherited = Object.create({ 円町: "継いだ名前" }) as Record<string, string>;
  const proto = planSureApply({ ...base, causes: [{ cause_key: "area_unresolved:itandi:円町", status: "open" }], outside: outsideIn(["area_unresolved:itandi:円町"]), pending: inherited });
  assert.equal(proto.changes.length, 1, "継いだ名前は答え待ちにしない");
});

t("⑥ 控え・戻し・要約・朝の1行", () => {
  const p = planSureApply({ ...base, causes: outsideCauses, outside: outsideIn(outsideCauses.map((c) => c.cause_key)), pending: WAIT_SHOWA });
  const j = journalOf(p, ISO);
  const back = parseApplyJournal(JSON.stringify(j));
  assert.ok(back && back.changes.length === 4, "外しの控えも読める");
  assert.equal(parseApplyJournal(JSON.stringify({ ...j, changes: [{ kind: "ignore", before: {}, after: {} }] })), null, "外しは原因の行の鍵が要る");
  const ig = p.changes[0];
  const tag = `… ${applyTagOf(ID)}）`;
  assert.deepEqual(revertDecisionOf(ig, { cause_key: "x", status: "ignored", note: tag }, ID, "ok"), { restore: true, why: "外しを戻す" });
  assert.equal(revertDecisionOf(ig, { cause_key: "x", status: "open", note: tag }, ID, "ok").restore, false, "開き直した行は触らない");
  assert.equal(revertDecisionOf(ig, { cause_key: "x", status: "fixed", note: tag }, ID, "ok").restore, false, "後で直した行は触らない");
  assert.equal(revertDecisionOf(ig, { cause_key: "x", status: "ignored", note: "人が外した" }, ID, "ok").restore, false, "人の外しは触らない");
  assert.match(outsideNoteOf({ token: "円町", reason: "京都の駅" }, ID), /a56c86d6.*大阪の外（京都の駅）.*当て sml-20261226-1330/);
  const ev = (o: Partial<StationLearnEvent>): StationLearnEvent => ({ at: "2026-12-26T05:00:00Z", kind: "apply", applyId: ID, line: 0, typo: 0, close: 0, ward: 0, town: 0, ignore: 0, not_station: 0, planned: 0, held: 0, codeStale: 0, over: false, ...o });
  let s = foldSummary(null, ev({ close: 6, ward: 3, town: 3, ignore: 15, planned: 27 }), NOW);
  s = foldSummary(s, ev({ at: "2026-12-26T06:00:00Z", kind: "revert", ignore: 2 }), NOW, ["ignore|area_unresolved:itandi:丹波口"]);
  const back2 = parseSummary(JSON.parse(JSON.stringify(s)))!;
  assert.equal(back2.blocked.length, 1, "ignore| の名簿も読める");
  const f = stationLearnApplyFactOf(s, NOW + 3 * 3_600_000)!;
  assert.equal(f.ignored14d, 15);
  assert.equal(f.fixed14d, 6, "外しは直した数に入れない");
  assert.equal(f.reverted7d, 2, "外しの戻しも戻した数に入る");
  const old = { version: STATION_LEARN_VERSION, updatedAt: "", events: [{ at: "2026-12-26T00:00:00Z", kind: "apply", applyId: ID, line: 1 }], blocked: [] };
  assert.equal(stationLearnApplyFactOf(old, NOW)!.ignored14d, 0, "前の形の要約は 0");
  assert.match(sureApplyLine({ mode: "dry", plan: p }), /大阪の外 4・駅でない印 0・止めた 1・済み 1/);
  assert.match(sureApplyLine({ mode: "apply", plan: p, applied: { ...zeroKinds(), ignore: 4 } }), /当てた .*・大阪の外 4・駅でない印 0／/);
});

// ⑦ 駅でない印（竹内さんの決め 12/26・KB ef2dd425・問い 72a522ea「駅でない印を付けて残す（おすすめ）」）
const MIDO = "大阪市高速軌道御堂筋線";
const nsIn = (): NotStationInput[] => Object.entries(OWNER_NOT_STATION).map(([token, d]) => ({ token, kb: d.kb, basis: d.basis }));
t("⑦ 決めの表の形（昭和区だけ・推測で足さない）", () => {
  assert.equal(NOT_STATION_DECISION.kb, "ef2dd425");
  assert.equal(NOT_STATION_DECISION.question, "72a522ea");
  assert.equal(NOT_STATION_MARK, "not_station");
  assert.deepEqual(Object.keys(OWNER_NOT_STATION), ["昭和区"]);
  assert.ok(OWNER_NOT_STATION["昭和区"].basis.includes("ef2dd425") && OWNER_NOT_STATION["昭和区"].basis.includes("名古屋市の区"));
  assert.equal(isAutoEditableSource(NOT_STATION_MARK), false, "印の行は ① 路線・② 誤字の道でも書かない");
});

t("⑦ 駅でない印: AI の学びの行だけ・路線の列は触らない・済み・止める", () => {
  const rows: SmRowFull[] = [{ token: "昭和区", realpro_lines: [MIDO], itandi_lines: ["高速電気軌道第1号線(大阪メトロ御堂筋線)"], reins_line: "大阪メトロ御堂筋線", source: "ai", confidence: 80 }];
  const p = planSureApply({ ...base, rows, notStations: nsIn() });
  assert.equal(p.changes.length, 1);
  const c = p.changes[0] as Extract<SureChange, { kind: "not_station" }>;
  assert.equal(c.kind, "not_station");
  assert.equal(c.token, "昭和区");
  assert.deepEqual(c.before, { source: "ai", confidence: 80 }, "前の値を控える");
  assert.deepEqual(c.after, { source: "not_station", confidence: 0 }, "12/08 の茨城・長田区・大阪府と同じ形");
  assert.ok(!("realpro_lines" in c.after) && !("itandi_lines" in c.after) && !("reins_line" in c.after), "路線の列は書かない（元の値が行に残る）");
  assert.match(c.why, /ef2dd425/);
  assert.equal(changeKeyOf(c), "not_station|昭和区");
  // 済み: 印済み・行が無い
  assert.equal(planSureApply({ ...base, rows: [{ ...rows[0], source: "not_station", confidence: 0 }], notStations: nsIn() }).already.not_station, 1, "印済み");
  assert.equal(planSureApply({ ...base, rows: [], notStations: nsIn() }).already.not_station, 1, "行が無い（足さない）");
  // 止める: 手直し・コードの表・ほかの印・前に戻した印・KB の無い決め
  for (const source of ["manual", "hardcoded", "line_stations:1223", "town:大阪市西区", "typo:香櫨園", "unknown"]) {
    const h = planSureApply({ ...base, rows: [{ ...rows[0], source }], notStations: nsIn() });
    assert.equal(h.changes.length, 0, source);
    assert.ok(h.held.some((x) => x.kind === "not_station" && x.key === "昭和区" && /AI の学びでない/.test(x.why)), source);
  }
  assert.ok(planSureApply({ ...base, rows, notStations: nsIn(), blocked: new Set(["not_station|昭和区"]) }).held.some((x) => /前に戻した/.test(x.why)), "前に戻した印は2度と当てない");
  assert.ok(planSureApply({ ...base, rows, notStations: [{ token: "昭和区", kb: " ", basis: "" }] }).held.some((x) => /KB の id が無い/.test(x.why)), "決めの表の形の誤り");
  assert.equal(planSureApply({ ...base, rows, notStations: nsIn(), only: new Set(["ignore"] as const) }).changes.length, 0, "only で絞れる");
  assert.equal(planSureApply({ ...base, rows, notStations: [...nsIn(), ...nsIn()] }).changes.length, 1, "同じ語は1回");
  assert.equal(planSureApply({ ...base, rows, notStations: nsIn(), pending: { 昭和区: "q0000002" } }).changes.length, 0, "答え待ちの語は当てない");
});

t("⑦' 同じ型は当てずに統括役へ（朝の1行に数が出る）", () => {
  const rows: SmRowFull[] = [
    { token: "昭和区", realpro_lines: [MIDO], source: "ai", confidence: 80 },          // 竹内さんの決め＝⑦ で当てる（⑦' に二重に出さない）
    { token: "瑞穂区", realpro_lines: [MIDO], source: "deepseek", confidence: 70 },    // 同じ型の疑い＝統括役へ
    { token: "急ぎ", realpro_lines: [], source: "deepseek_nearby", confidence: 50 },  // 場所でない言葉の AI の学び＝統括役へ
    { token: "茨城", realpro_lines: ["東海道本線"], source: "not_station", confidence: 0 }, // 印済み＝出さない
    { token: "天白区", realpro_lines: [MIDO], source: "manual", confidence: 100 },      // 手直し＝出さない（人の行）
  ];
  const suspects: NotStationSuspect[] = [
    { token: "昭和区", why: "大阪の外" }, { token: "瑞穂区", why: "名古屋などの地名「瑞穂区」" }, { token: "急ぎ", why: "場所でない言葉" },
    { token: "茨城", why: "大阪の外" }, { token: "天白区", why: "大阪の外" }, { token: "行の無い語", why: "x" }, { token: " ", why: "空" },
  ];
  const p = planSureApply({ ...base, rows, notStations: nsIn(), suspects });
  assert.deepEqual(p.changes.map((c) => c.kind === "not_station" ? c.token : ""), ["昭和区"], "当てるのは竹内さんが決めた語だけ");
  const up = p.held.filter((h) => h.why.startsWith(PROPOSE_PREFIX));
  assert.deepEqual(up.map((h) => h.key), ["瑞穂区", "急ぎ"], "AI の学びで配っている行だけ上げる");
  assert.ok(up.every((h) => h.kind === "not_station" && /駅でない印を付けて残す案/.test(h.why) && /ef2dd425/.test(h.why)));
  assert.match(up[0].why, /deepseek・路線 大阪市高速軌道御堂筋線/);
  assert.match(sureApplyLine({ mode: "dry", plan: p }), /駅でない印 1・止めた 2（うち統括役へ 駅でない印の案 2）・済み 0/);
  assert.match(sureApplyLine({ mode: "apply", plan: p, applied: { ...zeroKinds(), not_station: 1 } }), /当てた .*・駅でない印 1／/);
  assert.equal(planSureApply({ ...base, rows, suspects, only: new Set(["line"] as const) }).held.length, 0, "only で絞れる");
});

t("⑦ 控え・戻し・要約", () => {
  const rows: SmRowFull[] = [{ token: "昭和区", realpro_lines: [MIDO], source: "ai", confidence: 80 }];
  const p = planSureApply({ ...base, rows, notStations: nsIn() });
  const back = parseApplyJournal(JSON.stringify(journalOf(p, ISO)));
  assert.ok(back && back.changes.length === 1 && back.changes[0].kind === "not_station", "駅でない印の控えも読める");
  assert.equal(parseApplyJournal(JSON.stringify({ ...journalOf(p, ISO), changes: [{ kind: "not_station", before: {}, after: {} }] })), null, "語が要る");
  const c = p.changes[0];
  assert.deepEqual(revertDecisionOf(c, { token: "昭和区", source: "not_station", realpro_lines: [MIDO] }, ID, "ok"), { restore: true, why: "駅でない印を戻す" });
  assert.equal(revertDecisionOf(c, { token: "昭和区", source: "manual" }, ID, "ok").restore, false, "後で手直しされた行は触らない");
  assert.equal(revertDecisionOf(c, { token: "昭和区", source: "not_station" }, ID, "skip:x").restore, false, "当てていない物は戻さない");
  const ev = (o: Partial<StationLearnEvent>): StationLearnEvent => ({ at: "2026-12-26T06:00:00Z", kind: "apply", applyId: ID, line: 0, typo: 0, close: 0, ward: 0, town: 0, ignore: 0, not_station: 0, planned: 0, held: 0, codeStale: 0, over: false, ...o });
  let s = foldSummary(null, ev({ not_station: 1, ignore: 1, planned: 2 }), NOW);
  s = foldSummary(s, ev({ at: "2026-12-26T07:00:00Z", kind: "revert", not_station: 1 }), NOW, ["not_station|昭和区"]);
  const b2 = parseSummary(JSON.parse(JSON.stringify(s)))!;
  assert.equal(b2.blocked.length, 1, "not_station| の名簿も読める");
  const f = stationLearnApplyFactOf(s, NOW + 4 * 3_600_000)!;
  assert.equal(f.fixed14d, 1, "駅でない印は直した数に入る");
  assert.equal(f.ignored14d, 1);
  assert.equal(f.reverted7d, 1, "駅でない印の戻しも戻した数に入る");
  const old = { version: STATION_LEARN_VERSION, updatedAt: "", events: [{ at: "2026-12-26T00:00:00Z", kind: "apply", applyId: ID, line: 1 }], blocked: [] };
  assert.equal(parseSummary(old)!.events[0].not_station, 0, "前の形の要約は 0");
});

console.log(`station-learn-apply: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
