// app/lib/__tests__/station-learn-apply.test.ts — 駅・言葉の学びの「確かな3つ」＋竹内さんが決めた町→所在地の案・控え・戻し・朝の数（純関数）
// 実行: npx tsx app/lib/__tests__/station-learn-apply.test.ts（全部通れば exit 0）
// 2026-12-26 作業員W2（台帳 #1445・KB b7a0c71e・bd51a29b）。名前は駅・町の名前だけ（お客様の名前・本文は使わない）
import assert from "node:assert/strict";
import {
  applyIdOf, lineMarkOf, applyTagOf, ownerMarkOf, isAutoEditableSource, codeTableTypoOf, planSureApply, countByKind, journalOf, parseApplyJournal,
  revertDecisionOf, foldSummary, parseSummary, stationLearnApplyFactOf, sureApplyLine, changeKeyOf, SURE_KINDS, STATION_LEARN_VERSION,
  type SmRowFull, type CauseRowLite, type RegionRowLite, type TownWardInput, type SureChange, type StationLearnEvent,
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
  assert.deepEqual([...SURE_KINDS], ["line", "typo", "close", "ward", "town"]);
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
  assert.deepEqual(n, { line: 0, typo: 0, close: 6, ward: 3, town: 3 });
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
  assert.deepEqual(countByKind(onlyWard.changes), { line: 0, typo: 0, close: 0, ward: 3, town: 0 });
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
  const ev = (at: string, kind: "apply" | "revert", o: Partial<StationLearnEvent> = {}): StationLearnEvent => ({ at, kind, applyId: ID, line: 0, typo: 0, close: 0, ward: 0, town: 0, planned: 0, held: 0, codeStale: 0, over: false, ...o });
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
  assert.match(sureApplyLine({ mode: "dry", plan: p }), /^駅の学び（確かな3つ・#1445）: 案（dry）／案 路線 0・誤字 0・閉じる 6・町→所在地 3\+3・止めた 0・済み 0/);
  assert.match(sureApplyLine({ mode: "apply", plan: p, applied: { line: 0, typo: 0, close: 6, ward: 3, town: 3 }, journalName: "apply-x.json" }), /当てた 路線 0・誤字 0・閉じる 6・町→所在地 6.*控え apply-x\.json$/);
  assert.match(sureApplyLine({ mode: "stopped", plan: p }), /止めてある（STATION_LEARN_APPLY=off/);
  const over = planSureApply({ ...base, rows: townRows, causes: townCauses, towns, regions: [], max: 1 });
  assert.match(sureApplyLine({ mode: "apply", plan: over, applied: { line: 0, typo: 0, close: 0, ward: 0, town: 0 } }), /当てない（案 12 が上限 1 を超えた/);
});

console.log(`station-learn-apply: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
