// ブレインの AIX の一覧に【物件について→設備について】（sent_equipment）と 確認した→設備について の境目の線を出す部品
//   （app/lib/aix-catalog-about-siblings.ts・AIX_CATALOG_ABOUT_SIBLINGS・台帳 #2125 案5）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx app/lib/__tests__/aix-catalog-about-siblings.test.ts（全 PASS で exit 0）
// 見る物: ①スイッチと名簿 ②off は一覧に新しい字が1つも出ない（全部の場面×読みの弱さ×決め on/off×地図×出口の段×新しいピッカー）
//   ③on かつ出口が読む時だけ、組の並び（募集号室について の直後）・送る情報・境目の線（決めの表より先）④入居日の行は on でも1字も変わらない
//   ⑤入口と出口の突き合わせ（一覧に出る値を出口が読むか・出口が読む値が一覧に出るか）⑥自己点検が悪い入力で止まる ⑦印 ⑧文の中の決めの id
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ABOUT_INFO_TAIL, ABOUT_SIBLINGS_MARK, MGMT_EQUIPMENT_BOUNDARY, MGMT_EQUIPMENT_KEY, ROOM_VACANCIES_KEY, SENT_EQUIPMENT_KEY, SENT_EQUIPMENT_LINES,
  SENT_EQUIPMENT_WHEN, aboutButtonInfoTail, aboutSiblingLine, aboutSiblingsMarkInto, aboutSiblingsOn, catalogExitGaps, catalogPickerValues,
  sentEquipmentExitOn, sentEquipmentLineHead, sentEquipmentSiblingOn, withAboutSiblings,
} from "../aix-catalog-about-siblings";
import { AIX_CATALOG, catalogBlockForBrain, type CatalogEntry } from "../aix-catalog";
import { catalogMapMarkInto } from "../aix-catalog-map";
import { oldMaterialReplyLines } from "../aix-catalog-decided";
import { normalizeBrainCheckPattern } from "../brain-check-pattern";
import { sentScopeEquipmentAixOn } from "../sent-scope-equipment-question";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

const SCENES = [null, "ack", "considering", "question", "conditions", "property_share", "cost", "viewing", "apply", "other"] as const;
const ON = { AIX_CATALOG_ABOUT_SIBLINGS: "on", SENT_SCOPE_EQUIPMENT_AIX: "on" };
const NEW_TEXTS = [SENT_EQUIPMENT_WHEN, SENT_EQUIPMENT_LINES, MGMT_EQUIPMENT_BOUNDARY, ABOUT_INFO_TAIL, sentEquipmentLineHead()];
type Combo = { s: (typeof SCENES)[number]; unc: boolean; env: Record<string, string> };
/** 場面×読みの弱さ×決め on/off×地図×出口の段（設備・入居日）×新しいピッカー off の全部（base に足す） */
const combos = (base: Record<string, string>): Combo[] => {
  const out: Combo[] = [];
  for (const s of SCENES) for (const unc of [false, true]) for (const dec of [false, true]) for (const map of [false, true])
    for (const mv of [false, true]) for (const nw of [false, true]) {
      const env: Record<string, string> = { ...base };
      if (dec) env.AIX_CATALOG_DECIDED = "on";
      if (map) env.BRAIN_AIX_CATALOG_MAP = "on";
      if (mv) env.AIX_MOVEIN_ABOUT_PICKER = "on";
      if (nw) env.AIX_NEW_PICKERS_1020 = "off";
      out.push({ s, unc, env });
    }
  return out;
};
const block = (c: Combo) => catalogBlockForBrain(c.s as never, { env: c.env, sceneUncertain: c.unc });
/** 一覧の文の中のあるボタンの組の行（頭の行から次のボタンの頭の行の手前まで） */
const groupOf = (text: string, head: string): string[] => {
  const ls = text.split("\n"); const i = ls.findIndex((l) => l.startsWith(head));
  if (i < 0) return [];
  const j = ls.findIndex((l, k) => k > i && /^- /.test(l));
  return ls.slice(i, j < 0 ? ls.length : j);
};
const INFO_HEAD = "- property_check_result【物件について】";
const COND_HEAD = "- property_check_result【確認した（条件・交渉）】";
const lineOf = (text: string, value: string) => text.split("\n").find((l) => l.includes(`（${value}）: `)) ?? "";

// ── ① スイッチと名簿 ──
ok("既定 off（env なし）", aboutSiblingsOn({}) === false);
ok("env の =on で on", aboutSiblingsOn({ AIX_CATALOG_ABOUT_SIBLINGS: "on" }) === true);
ok("=off は off", aboutSiblingsOn({ AIX_CATALOG_ABOUT_SIBLINGS: "off" }) === false);
ok("兄弟はスイッチと出口の両方が on の時だけ", sentEquipmentSiblingOn(ON) && !sentEquipmentSiblingOn({ AIX_CATALOG_ABOUT_SIBLINGS: "on" }) && !sentEquipmentSiblingOn({ SENT_SCOPE_EQUIPMENT_AIX: "on" }));
for (const env of [{}, { SENT_SCOPE_EQUIPMENT_AIX: "on" }, { SENT_SCOPE_EQUIPMENT_AIX: "off" }]) {
  ok(`出口の読み（sent-scope-equipment-question）と同じ答え: ${JSON.stringify(env)}`, sentEquipmentExitOn(env) === sentScopeEquipmentAixOn(env));
}
{
  const reg = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
  ok("名簿に既定 off で載っている", /\{ name: "AIX_CATALOG_ABOUT_SIBLINGS", defaultStage: \{ kind: "off" \} \}/.test(reg));
  const mk = readFileSync(join(__dirname, "..", "..", "..", "scripts", "lib", "exam-snapshot-need.ts"), "utf8");
  ok("試験の印の名簿に載っている（SWITCH_TARGET_MARK）", mk.includes(`AIX_CATALOG_ABOUT_SIBLINGS: "${ABOUT_SIBLINGS_MARK}"`));
  const fp = readFileSync(join(__dirname, "..", "..", "..", "scripts", "lib", "flow-placement.ts"), "utf8");
  ok("流れの手の表に置いてある（一手）", /\bAIX_CATALOG_ABOUT_SIBLINGS: "act"/.test(fp));
}

// ── ② off は新しい字が1つも出ない（スイッチ無し・=off・on でも出口が読まない時） ──
{
  const offSets: Array<[string, Record<string, string>]> = [
    ["スイッチ無し・出口 off", {}], ["スイッチ無し・出口 on", { SENT_SCOPE_EQUIPMENT_AIX: "on" }], ["=off・出口 on", { AIX_CATALOG_ABOUT_SIBLINGS: "off", SENT_SCOPE_EQUIPMENT_AIX: "on" }],
    ["on・出口 off", { AIX_CATALOG_ABOUT_SIBLINGS: "on" }], ["on・出口 =off", { AIX_CATALOG_ABOUT_SIBLINGS: "on", SENT_SCOPE_EQUIPMENT_AIX: "off" }],
  ];
  for (const [name, base] of offSets) {
    const all = combos(base);
    const bad = all.filter((c) => { const t = block(c); return NEW_TEXTS.some((x) => !!x && t.includes(x)) || t.includes(`（${"sent_equipment"}）: `); });
    ok(`off（${name}）: 新しい字は ${all.length} 通りのどれにも出ない`, bad.length === 0, bad.slice(0, 2).map((c) => `${c.s}${c.unc ? "?" : ""} ${JSON.stringify(c.env)}`).join(" / "));
  }
  const q = catalogBlockForBrain("question", { env: { SENT_SCOPE_EQUIPMENT_AIX: "on" } });
  ok("off: 確認した→設備について は今の線のまま", lineOf(q, "mgmt_equipment").endsWith("｜資料に書いてある設備は返信"), lineOf(q, "mgmt_equipment"));
  ok("off: 物件について の送る情報は今のまま", groupOf(q, INFO_HEAD)[0] === `${INFO_HEAD} 送る情報: 募集一覧で見た建物の募集中の号室・間取り・家賃（AI なしで一覧）`);
  // 配列も同じ物を返す（off の時に並べ直しや写しを作らない）
  const rows = AIX_CATALOG.filter((e) => e.brainSelectable) as CatalogEntry[];
  ok("off: withAboutSiblings は受け取った配列そのもの", withAboutSiblings(rows, {}) === rows && withAboutSiblings(rows, { AIX_CATALOG_ABOUT_SIBLINGS: "on" }) === rows);
  ok("off: 線の差し替えは null", aboutSiblingLine(MGMT_EQUIPMENT_KEY, {}) === null && aboutSiblingLine(SENT_EQUIPMENT_KEY, { SENT_SCOPE_EQUIPMENT_AIX: "on" }) === null);
  ok("off: 送る情報に足す字は空", aboutButtonInfoTail([ROOM_VACANCIES_KEY, SENT_EQUIPMENT_KEY], { SENT_SCOPE_EQUIPMENT_AIX: "on" }) === "");
}

// ── ③ on かつ出口が読む時 ──
{
  const q = catalogBlockForBrain("question", { env: ON });
  const g = groupOf(q, INFO_HEAD);
  const vi = g.findIndex((l) => l.includes("（room_vacancies）: "));
  const si = g.findIndex((l) => l.includes("（sent_equipment）: "));
  ok("on: 物件について の組に 設備について（sent_equipment）が出る", si > 0, g.join("\n"));
  ok("on: 並びは 募集号室について の直後", vi > 0 && si === vi + 1, `room_vacancies ${vi}・sent_equipment ${si}`);
  ok("on: 行の形＝名札（値）: 使う時｜線", g[si] === `    ・設備について（sent_equipment）: ${SENT_EQUIPMENT_WHEN}｜${SENT_EQUIPMENT_LINES}`, g[si]);
  ok("on: 送る情報に資料の設備を足す", g[0] === `${INFO_HEAD} 送る情報: 募集一覧で見た建物の募集中の号室・間取り・家賃（AI なしで一覧）${ABOUT_INFO_TAIL}`, g[0]);
  const m = lineOf(groupOf(q, COND_HEAD).join("\n"), "mgmt_equipment");
  ok("on: 確認した→設備について は境目の線（古い線は消える）", m.endsWith(`｜${MGMT_EQUIPMENT_BOUNDARY}`) && !m.endsWith("｜資料に書いてある設備は返信"), m);
  // #1943 の古い線の自己点検（資料にあれば返信、の型）に新しい行が当たらない（返信にせず、は古い線ではない）
  ok("on: 古い線の自己点検（oldMaterialReplyLines）に新しい行が当たらない", oldMaterialReplyLines(q).every((l) => !l.includes("（sent_equipment）: ") && !l.includes(MGMT_EQUIPMENT_BOUNDARY)),
    oldMaterialReplyLines(q).filter((l) => l.includes("設備")).join(" / "));
  // 決めの表（AIX_CATALOG_DECIDED）と両方 on の時はこの線が先（表の行は値の名前が画面と違う＝物件について→設備について を mgmt_equipment と書く）
  const qd = catalogBlockForBrain("question", { env: { ...ON, AIX_CATALOG_DECIDED: "on" } });
  const md = lineOf(groupOf(qd, COND_HEAD).join("\n"), "mgmt_equipment");
  ok("on＋決め on: 境目の線が決めの表の行より先", md.endsWith(`｜${MGMT_EQUIPMENT_BOUNDARY}`) && !md.includes("check_pattern は mgmt_equipment"), md);
  ok("on＋決め on: 兄弟の行も出る", lineOf(groupOf(qd, INFO_HEAD).join("\n"), "sent_equipment").length > 0);
  // 物件について が場面の外の場面（ack など・読みは強い）では組は出ない（今の決まり＝場面ごとの長さの上限）。境目の線は 確認した が出る所で出る
  const ack = catalogBlockForBrain("ack", { env: ON });
  ok("on: 物件について が場面の外の時は兄弟の行も出ない", !ack.includes("（sent_equipment）: ") && !ack.includes(INFO_HEAD));
  // 読みが弱い番は全部のボタン＝兄弟も出る
  ok("on: 場面の読みが弱い時は兄弟が出る", catalogBlockForBrain("ack", { env: ON, sceneUncertain: true }).includes("・設備について（sent_equipment）: "));
  // 新しいピッカー（AIX_NEW_PICKERS_1020）が off で 募集号室について が無い時は、兄弟の行も送る情報の字も足さない
  const nw = catalogBlockForBrain("question", { env: { ...ON, AIX_NEW_PICKERS_1020: "off" } });
  ok("on: 同じ組の行が無い時は兄弟を足さない", !nw.includes("（sent_equipment）: ") && !nw.includes(ABOUT_INFO_TAIL));
  // 全部の場面の on で、兄弟の行は出ても1つ・送る情報の字も1つ
  const all = combos(ON);
  const dup = all.filter((c) => { const t = block(c); return t.split("（sent_equipment）: ").length > 2 || t.split(ABOUT_INFO_TAIL).length > 2; });
  ok(`on: 兄弟の行・送る情報の字は ${all.length} 通りのどれでも1つまで`, dup.length === 0);
  const tailNoRow = all.filter((c) => { const t = block(c); return t.includes(ABOUT_INFO_TAIL) !== t.includes("・設備について（sent_equipment）: "); });
  ok("on: 送る情報の字は兄弟の行が出る時だけ", tailNoRow.length === 0, tailNoRow.slice(0, 2).map((c) => `${c.s}${c.unc ? "?" : ""} ${JSON.stringify(c.env)}`).join(" / "));
  // 組に兄弟の行が無い時（場面で落ちた・ほかの行だけの組）は on でも足さない（今の一覧では同じ場面の2行なので、関数を直に当てて確かめる）
  ok("on: 組の鍵に兄弟が無ければ送る情報の字は空", aboutButtonInfoTail([ROOM_VACANCIES_KEY], ON) === "" && aboutButtonInfoTail([], ON) === "" && aboutButtonInfoTail([ROOM_VACANCIES_KEY, SENT_EQUIPMENT_KEY], ON) === ABOUT_INFO_TAIL);
  // 一覧にもう同じ鍵がある時は足さない（2つ目を作らない）
  const rows = AIX_CATALOG.filter((e) => e.brainSelectable) as CatalogEntry[];
  const withRow = withAboutSiblings(rows, ON);
  ok("on: withAboutSiblings は1行だけ足す", withRow.length === rows.length + 1 && withRow.filter((e) => e.key === SENT_EQUIPMENT_KEY).length === 1);
  ok("on: 同じ鍵がもうある時は足さない", withAboutSiblings(withRow, ON) === withRow);
  const added = withRow.find((e) => e.key === SENT_EQUIPMENT_KEY)!;
  const rv = rows.find((e) => e.key === ROOM_VACANCIES_KEY)!;
  ok("on: 足した行はボタン・場面・ピッカーの欄を同じ組の行から写す", added.button === rv.button && added.aixType === rv.aixType && added.scenes === rv.scenes && added.picker?.field === rv.picker?.field && added.brainSelectable);
}

// ── ④ 入居日の行は on でも1字も変わらない（統括役 12/31: 乙＝設備だけ） ──
{
  const bad: string[] = [];
  for (const c of combos({ SENT_SCOPE_EQUIPMENT_AIX: "on" })) {
    const off = block(c); const on = catalogBlockForBrain(c.s as never, { env: { ...c.env, AIX_CATALOG_ABOUT_SIBLINGS: "on" }, sceneUncertain: c.unc });
    for (const v of ["mgmt_move_in", "move_in_date", "about_move_in", "vacate_date", "room_vacancies"]) if (lineOf(off, v) !== lineOf(on, v)) bad.push(`${c.s}${c.unc ? "?" : ""}:${v}`);
    if (on.includes("（about_move_in）: ")) bad.push(`${c.s}:about_move_in が出た`);
  }
  ok("on: 入居日・退去予定日・募集号室の行は off と同じ（about_move_in も出さない）", bad.length === 0, bad.slice(0, 4).join(" "));
}

// ── ⑤ 入口と出口の突き合わせ（出口は process.env を読むので、ここだけ process.env を当てて戻す） ──
{
  const saved = { a: process.env.SENT_SCOPE_EQUIPMENT_AIX, b: process.env.AIX_MOVEIN_ABOUT_PICKER };
  /** 本番の段で、一覧に出るのに出口が捨てる値（今ある物・12/31 に数えた。案5 の外＝統括役が柱6・柱3 の子に入れる）。ここに無い値が増えたら止める */
  const KNOWN_SHOWN_NOT_READ = new Set(["move_in_date", "mgmt_availability", "other_room_check", "mgmt_room_hold", "mgmt_floor_color", "owner_other"]);
  const CANDIDATES = ["sent_equipment", "about_move_in", "mgmt_equipment", "mgmt_move_in", "room_vacancies"];
  try {
    for (const exit of [true, false]) {
      process.env.SENT_SCOPE_EQUIPMENT_AIX = exit ? "on" : "off";
      process.env.AIX_MOVEIN_ABOUT_PICKER = "on";
      for (const sw of [false, true]) {
        const env = { SENT_SCOPE_EQUIPMENT_AIX: exit ? "on" : "off", AIX_MOVEIN_ABOUT_PICKER: "on", ...(sw ? { AIX_CATALOG_ABOUT_SIBLINGS: "on" } : {}) };
        const newGaps = new Set<string>(); let readNotShownSent = 0, n = 0;
        for (const s of SCENES) for (const unc of [false, true]) for (const dec of [false, true]) {
          const t = catalogBlockForBrain(s as never, { env: { ...env, ...(dec ? { AIX_CATALOG_DECIDED: "on" } : {}) }, sceneUncertain: unc });
          const g = catalogExitGaps(t, (v) => normalizeBrainCheckPattern(v), CANDIDATES);
          for (const v of g.shownNotRead) if (!KNOWN_SHOWN_NOT_READ.has(v)) newGaps.add(v);
          // 物件について が出る番だけ「出口が読むのに一覧に出ない」を数える（場面の外ではボタンごと出ないのが今の決まり）
          if (t.includes(INFO_HEAD)) { n++; if (g.readNotShown.includes("sent_equipment")) readNotShownSent++; }
        }
        const tag = `出口 ${exit ? "on" : "off"}・スイッチ ${sw ? "on" : "off"}`;
        ok(`突き合わせ（${tag}）: 一覧に出るのに出口が捨てる値が今ある物から増えない`, newGaps.size === 0, [...newGaps].join(","));
        if (exit && !sw) ok(`突き合わせ（${tag}）: 出口が読む sent_equipment が一覧に出ない＝このスイッチが閉じるずれ`, n > 0 && readNotShownSent === n, `${readNotShownSent}/${n}`);
        if (exit && sw) ok(`突き合わせ（${tag}）: sent_equipment のずれが閉じる`, n > 0 && readNotShownSent === 0, `${readNotShownSent}/${n}`);
        if (!exit) ok(`突き合わせ（${tag}）: 出口が読まない時は一覧にも出さない`, readNotShownSent === 0);
      }
    }
  } finally {
    if (saved.a === undefined) delete process.env.SENT_SCOPE_EQUIPMENT_AIX; else process.env.SENT_SCOPE_EQUIPMENT_AIX = saved.a;
    if (saved.b === undefined) delete process.env.AIX_MOVEIN_ABOUT_PICKER; else process.env.AIX_MOVEIN_ABOUT_PICKER = saved.b;
  }
}

// ── ⑥ 自己点検が悪い入力で止まる（作った文で） ──
{
  const fake = [
    "- property_check_result【物件について】 送る情報: 作り物",
    "    ・設備について（sent_equipment）: 作り物",
    "    ・保証会社について（審査面）（mgmt_guarantor）: 名札に（）がある",
    "    ・結果のピッカー（物件あった／物件なかった）: 名札だけの行は値にしない",
    "- estimate_sheet【見積書送る】 送る情報: 作り物",
    "    ・1件（one）: 別のボタンの値は数えない",
  ].join("\n");
  ok("値の拾い: 名札に（）があっても値を取る・別のボタンと名札だけの行は数えない", JSON.stringify(catalogPickerValues(fake, "property_check_result")) === JSON.stringify(["sent_equipment", "mgmt_guarantor"]), JSON.stringify(catalogPickerValues(fake, "property_check_result")));
  const dropAll = catalogExitGaps(fake, () => null, ["about_move_in"]);
  ok("悪い出口（全部捨てる）は一覧の値を全部 shownNotRead に出す", JSON.stringify(dropAll.shownNotRead) === JSON.stringify(["sent_equipment", "mgmt_guarantor"]) && dropAll.readNotShown.length === 0);
  const readAll = catalogExitGaps(fake, (v) => v, ["sent_equipment", "about_move_in"]);
  ok("出口が読むのに一覧に無い値は readNotShown に出る（一覧にある値は出ない）", JSON.stringify(readAll.readNotShown) === JSON.stringify(["about_move_in"]) && readAll.shownNotRead.length === 0);
}

// ── ⑦ 印 ──
{
  const mOn: Record<string, number> = {};
  aboutSiblingsMarkInto(mOn, catalogBlockForBrain("question", { env: ON }));
  ok("印: on の場面 question は2（兄弟の行と境目の線）", mOn[ABOUT_SIBLINGS_MARK] === 2, JSON.stringify(mOn));
  const mOff: Record<string, number> = {};
  aboutSiblingsMarkInto(mOff, catalogBlockForBrain("question", { env: { SENT_SCOPE_EQUIPMENT_AIX: "on" } }));
  ok("印: off は立てない", !(ABOUT_SIBLINGS_MARK in mOff));
  const mMap: Record<string, number> = {};
  catalogMapMarkInto(mMap, catalogBlockForBrain("question", { env: ON }));
  ok("印: brain-core が呼ぶ catalogMapMarkInto からも立つ", mMap[ABOUT_SIBLINGS_MARK] === 2, JSON.stringify(mMap));
}

// ── ⑧ 文の中の決めの id（12/31 に現行の P1 を確かめた物だけ） ──
{
  const ids = new Set(NEW_TEXTS.join(" ").match(/\b[0-9a-f]{8}\b/g) ?? []);
  const want = ["1a149e22", "2d752774", "379f3ca0", "7aef7138", "cd550b96"];
  ok("決めの id は確かめた5つだけ（新しい id を書いたら現行か確かめてここに足す）", JSON.stringify([...ids].sort()) === JSON.stringify(want), [...ids].sort().join(","));
}

console.log(`aix-catalog-about-siblings: ${pass} PASS / ${fail} FAIL`);
process.exitCode = fail ? 1 : 0;
