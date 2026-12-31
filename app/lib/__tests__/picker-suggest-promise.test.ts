// 2026-12-25 作業員W1（台帳 #1664・AI 提案 dda1630f approved・PICKER_SUGGEST_PROMISE 既定 off）: 管理会社に確認した のおすすめを
//   ①約束の要件名から（【必ず】と同じ表 checkPatternForConfirmTopic）・設備の網・画面から外したピッカーは光らせない、の試験。お名前・物件名・本文は入れない
// 実行: npx tsx app/lib/__tests__/picker-suggest-promise.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { suggestMgmtCheck, checkTopicsOf, promiseTopicOf, pickerSuggestPromiseOn, CHECK_TOPICS, CHECK_TOPIC_RES, EQUIP_ASK_RE, pickerMaterialFromMeta, type PickerMaterial } from "../picker-suggest";
import { pickerSuggestLogOf } from "../picker-suggest-log";
import { checkPatternForConfirmTopic } from "../action-ledger";
import { promiseCheckPatternOf } from "../promise-calendar";
import { CLIENT_STAGE_SWITCHES } from "../client-stages";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };
const M = (customerTurn: string, o: Partial<PickerMaterial> = {}): PickerMaterial => ({ customerTurn, ...o });
const ON = { on: true, hideMove1219: false } as const;
const ON_HIDE = { on: true, hideMove1219: true } as const;
const OFF = { on: false } as const;
const ROOT = join(__dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

// ── off は今までと同じ答え（既定の段＝env なしも off） ──
{
  const cases: Array<[string, PickerMaterial, string | null]> = [
    ["約束「設備」・今の番に語なし→付けない（今まで通り）", M("よろしくお願いします", { checkObject: "設備" }), null],
    ["お客様「エアコン…」→付けない（網に設備が無い）", M("エアコンは何台付いていますか？"), null],
    ["約束「退去時費用」→付けない（網の 退去 と 費用 に当たり割れる・今まで通り）", M("", { checkObject: "退去時費用" }), null],
    ["約束「ペット」→ペット", M("いつ入居できますか", { checkObject: "ペット" }), "mgmt_pet"],
    ["約束「募集状況」→募集状況（今まで通り）", M("", { checkObject: "募集状況" }), "mgmt_availability"],
  ];
  for (const [name, m, want] of cases) {
    ok(`off: ${name}`, suggestMgmtCheck(m, OFF).key === want, suggestMgmtCheck(m, OFF));
    ok(`既定（env なし）も off: ${name}`, suggestMgmtCheck(m).key === want, suggestMgmtCheck(m));
  }
  ok("既定の段は off", pickerSuggestPromiseOn(null, {}) === false && pickerSuggestPromiseOn("x", { PICKER_SUGGEST_PROMISE: "on" }) === true);
  ok("off の網は設備を足さない", checkTopicsOf("エアコンは付いていますか").length === 0);
}

// ── on: ①約束の要件名を【必ず】と同じ表で ──
{
  const r = suggestMgmtCheck(M("よろしくお願いします", { checkObject: "設備" }), ON);
  ok("on: 約束「設備」→設備について（約束の層）", r.key === "mgmt_equipment" && r.from === "check", r);
  ok("on: 約束「ライフライン」→ライフラインについて", suggestMgmtCheck(M("", { checkObject: "ライフライン" }), ON).key === "mgmt_lifeline");
  ok("on: 約束「退去時費用」→契約の条件について（off は割れて付かない）", suggestMgmtCheck(M("", { checkObject: "退去時費用" }), ON).key === "mgmt_contract_terms");
  ok("on: 約束「申込状況」→申込状況について", suggestMgmtCheck(M("", { checkObject: "申込状況" }), ON).key === "mgmt_application_status");
  ok("on: 約束「入居時期」→入居可能日（今まで通り）", suggestMgmtCheck(M("ペットは飼えますか", { checkObject: "入居時期" }), ON).key === "mgmt_move_in");
  ok("on: 表に無い名前は今まで通り網で読む（退去予定日→退去予定日）", suggestMgmtCheck(M("", { checkObject: "退去予定日" }), ON).key === "vacate_date");
  ok("on: 表に無い名前が網で割れたら付けない（次の層に進まない）", suggestMgmtCheck(M("エアコンは付いていますか", { checkObject: "ペット・駐車場" }), ON).key === null);
  ok("on: 約束の層が一番上（お客様が別の話でも約束の物）", suggestMgmtCheck(M("初期費用はいくらですか", { checkObject: "設備" }), ON).key === "mgmt_equipment");
  const mat = { ...M("よろしくお願いします"), ...pickerMaterialFromMeta({ check_tag: { s: "open", o: "設備" } }) };
  ok("on: last_brain_meta の開いた約束（DB の形）から", suggestMgmtCheck(mat, ON).key === "mgmt_equipment");
  const closed = { ...M("よろしくお願いします"), ...pickerMaterialFromMeta({ check_tag: { s: "closed", o: "設備" } }) };
  ok("on: 閉じた約束は材料にしない", suggestMgmtCheck(closed, ON).key === null);
}

// ── on: 設備の網（ブレインの読み・お客様の言葉） ──
{
  ok("on: お客様「エアコン…？」→設備（お客様の層）", (() => { const r = suggestMgmtCheck(M("エアコンは何台付いていますか？"), ON); return r.key === "mgmt_equipment" && r.from === "customer"; })());
  ok("on: ブレインの読み「温水洗浄便座の有無」→設備（ブレインの層）", (() => { const r = suggestMgmtCheck(M("よろしくお願いします", { brainTexts: ["温水洗浄便座の有無"] }), ON); return r.key === "mgmt_equipment" && r.from === "brain"; })());
  for (const t of ["ウォシュレットはありますか", "床暖房は付いていますか", "食洗機ありますか", "インターネット無料ですか", "Wi-Fiは使えますか", "ＷｉＦｉありますか", "IHですか", "宅配ボックスはありますか", "独立洗面台ですか", "追い焚きできますか", "エレベーターはありますか", "リビングにクーラー取り付けられますか", "浴室乾燥機付いてますか", "収納はどのくらいですか"]) {
    ok(`設備の網: ${t}`, checkTopicsOf(t, { equip: true }).join() === "mgmt_equipment", checkTopicsOf(t, { equip: true }));
  }
  for (const t of ["リビングは何畳ですか", "鍵交換費用はいくらですか", "ネットで見ました", "https://example.com/r/AIHx9", "よろしくお願いします"]) {
    ok(`設備にしない: ${t}`, !checkTopicsOf(t, { equip: true }).includes("mgmt_equipment"), checkTopicsOf(t, { equip: true }));
  }
  ok("設備と初期費用の両方は割れる→付けない", suggestMgmtCheck(M("エアコン洗浄の費用はいくらですか"), ON).key === null);
  // 台帳の要件「設備」の語（action-ledger の確認の要件の表）はどれも網に入る＝約束とお客様の言葉で同じ鍵
  for (const w of ["エアコン", "宅配ボックス", "コンロ", "ウォシュレット", "洗濯機置", "インターネット", "ネット無料", "設備"]) ok(`要件「設備」の語 ${w} は網に入る`, EQUIP_ASK_RE.test(w));
}

// ── on: 画面から外したピッカー（AIX_PICKER_MOVE_1219 の 募集状況について）は光らせない ──
{
  ok("外した: 約束「募集状況」→付けない（下の層の初期費用で上書きしない）", suggestMgmtCheck(M("初期費用はいくらですか", { checkObject: "募集状況" }), ON_HIDE).key === null);
  ok("外していない: 約束「募集状況」→募集状況（今まで通り）", suggestMgmtCheck(M("初期費用はいくらですか", { checkObject: "募集状況" }), ON).key === "mgmt_availability");
  ok("外した: 空きとペットの問い→ペット（画面にある方だけ）", suggestMgmtCheck(M("まだ空いてますか？ペットは飼えますか？"), ON_HIDE).key === "mgmt_pet");
  ok("外していない: 空きとペットの問い→割れて付けない", suggestMgmtCheck(M("まだ空いてますか？ペットは飼えますか？"), ON).key === null);
  ok("外した: 空きだけの問い→付けない", suggestMgmtCheck(M("まだ空いてますか？"), ON_HIDE).key === null);
  ok("off は外す読みを使わない（外した段でも今まで通り）", suggestMgmtCheck(M("まだ空いてますか？"), { on: false, hideMove1219: true }).key === "mgmt_availability");
}

// ── 1つの表: 約束の要件名 → 鍵 が、【必ず】から開くピッカーとおすすめで同じ ──
{
  const LABELS = ["入居時期", "初期費用", "保証会社", "ペット", "退去", "駐車場", "設備", "代理契約", "二人入居", "ライフライン", "バイク置き場", "申込状況", "契約の条件", "退去時費用", "家賃の交渉", "周辺の様子", "募集状況", "空室", "番手", "審査"];
  let joined = 0;
  for (const l of LABELS) {
    const cp = checkPatternForConfirmTopic(l);
    const viaMust = promiseCheckPatternOf(`AIX: 【確認した（条件・交渉）→${l}】`);
    const viaSuggest = promiseTopicOf(l);
    if (cp && (CHECK_TOPICS as ReadonlyArray<string>).includes(cp)) {
      joined++;
      ok(`同じ表: ${l} →【必ず】${viaMust}・おすすめ ${viaSuggest}`, viaMust === cp && viaSuggest === cp, { cp, viaMust, viaSuggest });
    } else ok(`この画面に無い要件はおすすめにしない: ${l}`, viaSuggest === null, { cp, viaSuggest });
  }
  ok("表から画面の鍵になる要件が13以上（入れ物が表を受けられる）", joined >= 13, joined);
  // 表が画面に無い鍵を返す時（審査＝【審査について】のボタンへ移した mgmt_screening）はおすすめにしない
  const prevNp = process.env.AIX_NEW_PICKERS_1020;
  process.env.AIX_NEW_PICKERS_1020 = "on";
  try {
    ok("表が画面に無い鍵（mgmt_screening）を返してもおすすめにしない", checkPatternForConfirmTopic("審査") === "mgmt_screening" && promiseTopicOf("審査") === null, { cp: checkPatternForConfirmTopic("審査"), k: promiseTopicOf("審査") });
  } finally { if (prevNp === undefined) delete process.env.AIX_NEW_PICKERS_1020; else process.env.AIX_NEW_PICKERS_1020 = prevNp; }
}

// ── 段を渡さない時は、外す読みも画面と同じ段（AIX_PICKER_MOVE_1219）で読む ──
{
  const prevMv = process.env.AIX_PICKER_MOVE_1219;
  process.env.AIX_PICKER_MOVE_1219 = "on";
  try {
    ok("外す段を渡さない: AIX_PICKER_MOVE_1219 が on なら 募集状況 は光らせない", suggestMgmtCheck(M("", { checkObject: "募集状況" }), { on: true }).key === null);
  } finally { if (prevMv === undefined) delete process.env.AIX_PICKER_MOVE_1219; else process.env.AIX_PICKER_MOVE_1219 = prevMv; }
  ok("外す段を渡さない: AIX_PICKER_MOVE_1219 が off なら 募集状況", suggestMgmtCheck(M("", { checkObject: "募集状況" }), { on: true }).key === "mgmt_availability");
}

// ── 入れ物: おすすめの鍵はどれも 管理会社に確認した の画面にある ──
/** page.tsx の「管理会社に確認した」の一覧の key: を拾う（見出しから一覧の型の行まで） */
export function mgmtMenuKeysOf(src: string): string[] {
  const s = src.indexOf(">管理会社に確認した</p>");
  if (s < 0) return [];
  const e = src.indexOf("] as Array<{ key:", s);
  if (e < 0) return [];
  return [...src.slice(s, e).matchAll(/\bkey:\s*"([a-z_]+)"/g)].map((m) => m[1]);
}
{
  // 自己点検（拾い方）
  ok("拾い方: 見出しから型の行まで", mgmtMenuKeysOf('x key: "no"\n<p>管理会社に確認した</p>\n{ key: "a_b" }, { key: "c" }\n] as Array<{ key: "z" }>').join() === "a_b,c");
  ok("拾い方: 見出しが無ければ空", mgmtMenuKeysOf('{ key: "a" }').length === 0);
  const page = read("app/page.tsx");
  const keys = new Set(mgmtMenuKeysOf(page));
  ok("画面の一覧が読める（10以上）", keys.size >= 10, keys.size);
  for (const k of CHECK_TOPICS) ok(`おすすめの鍵 ${k} は画面にある`, keys.has(k));
  for (const [k] of CHECK_TOPIC_RES) ok(`網の鍵 ${k} はおすすめの鍵`, (CHECK_TOPICS as ReadonlyArray<string>).includes(k));
  // 画面の配線: 会話 id を材料に入れ、管理会社のピッカーは suggestMgmtCheck の1か所で決める
  ok("画面: 材料に会話 id（段 yuma を会話つきで）", /customerTurn: latestCustomerTurnText\(msgs\), messages: msgs, conversationId: cid,/.test(page));
  ok("画面: 管理会社のおすすめは suggestMgmtCheck", /setSuggestedPropertyCheckMode\(suggestMgmtCheck\(m\)\.key\)/.test(page));
  ok("画面: 一覧は外したピッカーを mgmtMenuVisible で外す（おすすめと同じ判定）", /\.filter\(\(\{ key \}\) => mgmtMenuVisible\(key, aixPickerMove1219On\(\)\)\)/.test(page));
}

// ── 段の名簿: 段の表（既定 off）と画面の名簿 ──
{
  ok("段の表（既定 off）", read("app/lib/switch-stage.ts").includes('{ name: "PICKER_SUGGEST_PROMISE", defaultStage: { kind: "off" } }'));
  ok("画面の名簿", CLIENT_STAGE_SWITCHES.includes("PICKER_SUGGEST_PROMISE"));
}

// ── 記録（PICKER_SUGGEST_LOG の物差し）も同じ決め方で数える ──
{
  const prev = process.env.PICKER_SUGGEST_PROMISE;
  process.env.PICKER_SUGGEST_PROMISE = "on";
  try {
    const log = pickerSuggestLogOf("property_check_result", M("よろしくお願いします", { checkObject: "設備" }), { checkPattern: "mgmt_equipment" });
    const mg = log.find((x) => x.picker === "mgmt_check");
    ok("記録: on の段で 設備 のおすすめと選びが当たる", mg?.key === "mgmt_equipment" && mg.chosen === "mgmt_equipment" && mg.hit === true, mg);
  } finally { if (prev === undefined) delete process.env.PICKER_SUGGEST_PROMISE; else process.env.PICKER_SUGGEST_PROMISE = prev; }
  const off = pickerSuggestLogOf("property_check_result", M("よろしくお願いします", { checkObject: "設備" }), { checkPattern: "mgmt_equipment" }).find((x) => x.picker === "mgmt_check");
  ok("記録: off は今まで通り（おすすめなし）", off?.key === null && off.hit === null, off);
}

// ── 画面から読まれる: switch-stage と node: を import しない（たどれる全部） ──
/** 相対の import をたどる（型だけの import は数えない）。read が null の物は飛ばす */
export function clientUnsafeImports(entry: string, readRel: (rel: string) => string | null): string[] {
  const seen = new Set<string>(), bad: string[] = [];
  const res = (from: string, spec: string): string | null => {
    if (!spec.startsWith(".")) return null;
    const parts = from.split("/").slice(0, -1);
    for (const seg of spec.split("/")) { if (seg === "..") parts.pop(); else if (seg !== ".") parts.push(seg); }
    return parts.join("/") + ".ts";
  };
  const walk = (rel: string) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const code = readRel(rel);
    if (code == null) return;
    for (const m of code.matchAll(/^\s*(?:import|export)\s+(type\s+)?[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/gm)) {
      if (m[1]) continue;
      const spec = m[2] ?? m[3];
      if (/^node:/.test(spec) || /(?:^|\/)switch-stage$/.test(spec)) { bad.push(`${rel} → ${spec}`); continue; }
      const r = res(rel, spec);
      if (r) walk(r);
    }
  };
  walk(entry);
  return bad;
}
{
  const fake: Record<string, string> = {
    "a/x.ts": 'import { y } from "./y";\nimport type { T } from "./switch-stage";',
    "a/y.ts": 'export const y = 1;\nimport { z } from "../b/z";',
    "b/z.ts": 'import { stagedOn } from "../a/switch-stage";',
  };
  ok("自己点検: 2つ先の switch-stage を見つける・型だけは数えない", JSON.stringify(clientUnsafeImports("a/x.ts", (r) => fake[r] ?? null)) === JSON.stringify(["b/z.ts → ../a/switch-stage"]), clientUnsafeImports("a/x.ts", (r) => fake[r] ?? null));
  ok("自己点検: node: も見つける", clientUnsafeImports("q.ts", (r) => (r === "q.ts" ? 'import { readFileSync } from "node:fs";' : null)).length === 1);
  const bad = clientUnsafeImports("app/lib/picker-suggest.ts", (r) => { try { return read(r); } catch { return null; } });
  ok("picker-suggest からたどれる物に switch-stage・node: が無い", bad.length === 0, bad);
}

console.log(`picker-suggest-promise: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
