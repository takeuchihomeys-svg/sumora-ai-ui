// scripts/work-items.ts — 仕事の台帳（work_items・仕事1件＝1行で今の段）を見る・足す・段を進める（作業員M・2026-11-18）
//   竹内さん 11/18「その作業を全部把握するために必要な事は保管するようにデータベースを強化する」（統括役の頼み）。
//   work_log は経過を書き足す日誌、work_items は「何が終わっていないか」を1行で持つ台帳。段の変わりは work_item_events に1行ずつ。
//   段: todo → building → built_off → testing → passed → on → done（ほかに blocked・waiting_owner・dropped）
//   使い方（鍵のある .env で）:
//     --list [--stage=built_off] [--area=2通] [--owner=作業員M]      段ごとの残りの件数と上位
//     --add --title=... [--area= --origin= --stage= --owner= --switch= --switch-default= --priority= --quote= --next= --line=<線> [--no-line --note=理由] --work-log-task= --kb=a,b --turn=<見張りの番の id,…>]
//       （12/30 #2093: 竹内さんの頼みと人が持つ弱い所の行は線が要る・--line は next_step の頭の【線】の1行。--stage で on／done にする時は数で読める線を朝の数と照らし、届かなければ断る）
//       （12/30 #1886 ②: --area は辞書 app/lib/ledger-area-dict.ts の正式の名前か言い換え。辞書に無い名前は断る・辞書に足す新しい名前だけ --area-new --note=理由）
//     --stage=<id> <新しい段> [--note=...] [--actor=作業員M] [--exam=<label> --result=<要約>] [--commit=<hash>] [--owner=<持ち主>]
//     --link=<id> --work-log-task=<作業名> [--dry] [--replace --note=理由] [--force]   今ある行に work_log の作業名を後からつなぐ（二重につながない・段は変えない・12/24 W1）
//     --name-switch=<id> --switch=<スイッチの名前> [--dry] [--replace --note=理由] [--force]   名前の無い行にスイッチの名前を付ける（名簿に無い・別の行に付いている時は書かない・段は変えない・12/24 W1）
//     --move-switch=<名前> --from=<閉じた行> --to=<開いた行> --why=<訳> [--dry]   閉じた行（done・dropped）の名前を開いた行へ移す（閉じた行は消さず next_step に注を1行・両方の行に出来事・段は変えない・01/02 W1 #2267）
//     長い文の渡し方（01/02 W1・#2249 の子）: --next-file=<path>（--next の全文をファイルから・--stage と --add）／--add-line=<1行> か --add-line-file=<path>（--stage で今の next_step の【線】の行の後に1行足す・【線】が無ければ頭に）
//     --done-check                                                  見張り（on なのに READY の印が無い・built_off のまま7日・testing のまま3日・passed のまま3日）
//     --import=<json> [--dry]                                        scripts/unfinished-inventory.ts --json-out の行を一括で（switch_name か work_log_task が同じ行は更新）
//     --forecast=<id> --metric= --low= --high= ／ --map ／ --forecast-check ／ --forecast-cause ／ --no-forecast  見込み・数ごとの地図（台帳 #610・下の cmdForecast の上に説明）
//   お客様の文・名前は入れない。費用 0（LLM なし）。
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "node:fs";
import { fetchAllRows, type PageResult } from "./lib/fetch-all-rows";
import { LINE_MARK, LINE_RULE_SINCE, fetchLineLatest, lineRequired, lineScopeOutsideOf, lineScopeOutsideText, lineTarget, lineVerdictOf, lineVerdictText, parseLine } from "./lib/close-line"; // 2026-12-30 統括役（#2093）: 線の門
import { LEDGER_AREAS, ledgerAreaForWrite, ledgerAreaOf } from "../app/lib/ledger-area-dict"; // 2026-12-30 統括役（#1886 ② の取りこぼし）: --add の分野も辞書を通す
import { rootKeysMerge, rootKeyNorm, ROOT_KEYS_MAX } from "./lib/root-keys"; // 2027-01-01 作業員W1（#2235・竹内さん 01/01「おすすめですすめていって」＝問1 ア・列 work_items.root_keys）: 根の鍵は書く側と数える側で1つの形

/** --add の分野（純関数・2026-12-30 統括役・#1886 ② の取りこぼし）: 12/30 07:31 の整理の点検で辞書に無い分野が 1→4（「DB の整理整頓（柱9）」「試験の仕組み（柱8）」）＝
 *  書く台本は ledgerAreaForWrite を通すのに、手で足すこの道具だけ通していなかった。言い換え→正式の名前・空と種類の名前→題から推す（書く台本と同じ）。
 *  辞書に無い名前は断る（正式の名前を並べる）。辞書に足すつもりの新しい名前だけ --area-new --note=理由 でそのまま入れる（毎朝の点検が辞書に足す合図として出す）。
 *  自動で --add を呼ぶのは audit-night-cost の「--area=試験」だけ（正式の名前）＝晩の点検は落ちない */
export function addAreaOf(raw: string | null, title: string, allowNew: boolean): { area: string | null; refuse: string | null; note: string | null } {
  const how = ledgerAreaOf(raw).how;
  const area = ledgerAreaForWrite(raw, title);
  if (how === "unknown" && !allowNew) return { area: null, refuse: `分野「${raw}」は辞書（app/lib/ledger-area-dict.ts）に無い。正式の名前: ${LEDGER_AREAS.map((e) => e.name).join("・")}（辞書に足す新しい名前なら --area-new --note=理由）`, note: null };
  if (how === "unknown") return { area, refuse: null, note: `⚠ 分野「${raw}」は辞書に無い新しい名前として入れる（辞書 app/lib/ledger-area-dict.ts に足すまで毎朝の整理の点検に出る）` };
  if (how === "alias") return { area, refuse: null, note: `分野: 「${raw}」→ 正式の名前「${area}」` };
  if ((how === "empty" || how === "kind") && area) return { area, refuse: null, note: `分野: 題から「${area}」${how === "kind" ? `（「${raw}」は種類の名前で分野ではない）` : ""}` };
  return { area, refuse: null, note: null };
}

export const STAGES = ["todo", "building", "built_off", "testing", "passed", "on", "done", "blocked", "waiting_owner", "dropped"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_JA: Record<Stage, string> = {
  todo: "まだ", building: "作っている", built_off: "作った（off）", testing: "試験中", passed: "悪化0", on: "既定 on", done: "本番 READY",
  blocked: "止まっている", waiting_owner: "竹内さん待ち", dropped: "やめた",
};
// 2027-01-02 作業員W1（台帳 #2252・始めの表示の定義の無い印）: 出どころ（origin・DDL の CHECK は app/api/migrate-schema/route.ts の work_items）の1つ
//   found_gap＝見張り・点検の台本（audit-* 等が --add か insert で足す）や作業員が見つけた弱い所から作った台帳の行（棚卸し unfinished-inventory では work_log の行のうち竹内さんの名の無い物）。竹内さんの頼み owner_request と違い、--add の時は【線】が無くても足す（始める時に --line で書く）
const ORDER: Stage[] = ["todo", "building", "built_off", "testing", "passed", "on"];
export const isStage = (s: string): s is Stage => (STAGES as readonly string[]).includes(s);
/** 段の進み方の確かめ（純関数）: 前に戻る・飛ばすのは note が要る（戻った・止まった理由を残す） */
export function stageMoveNeedsNote(from: string | null, to: Stage): boolean {
  if (!from || !isStage(from)) return false;
  if (to === "blocked" || to === "dropped" || to === "waiting_owner") return true;
  const a = ORDER.indexOf(from as Stage), b = ORDER.indexOf(to);
  if (a < 0 || b < 0) return false;
  return b < a || b > a + 2;
}
/** 止める段（dropped・blocked・waiting_owner）にする時に理由の欄（blocker）へ入れる物（純関数）。--blocker が無く今の欄が空なら --note を写す。
 *  2026-12-23 統括役（改善の流れの点検 abandoned_work_items）: --note は出来事の記録（work_item_events）にしか残らず、点検
 *  （stall-detectors の droppedWithoutReason・ownerDroppedUnconfirmed）が読む blocker が空のままだった＝決まりどおり道具で閉じるたびに
 *  「理由の無い dropped」が増えた（#1156 は竹内さんの答え「2つとも閉じる」で閉じたのに、理由が note にしか無く赤になった） */
export function stopReasonBlocker(to: Stage, note: string, blockerArg: string, curBlocker: string | null | undefined): string | null {
  if (blockerArg.trim()) return blockerArg;
  if (to !== "dropped" && to !== "blocked" && to !== "waiting_owner") return null;
  if ((curBlocker ?? "").trim()) return null;
  return note.trim() ? note.trim() : null;
}
/** 見張り（純関数）: 段と日付から気づく事 */
export function doneCheckOf(r: { id: number; title: string; stage: string; updated_at: string; commits?: string[] | null; next_step?: string | null }, nowMs = Date.now()): string | null {
  const days = (nowMs - Date.parse(r.updated_at)) / 86_400_000;
  if (r.stage === "on" && !(r.commits ?? []).length) return "既定 on なのにコミットの記録が無い（本番 READY を確かめて done に）";
  if (r.stage === "on" && days >= 2) return `既定 on のまま ${Math.floor(days)}日（本番 READY を確かめて done に）`;
  if (r.stage === "built_off" && days >= 7) return `作った（off）のまま ${Math.floor(days)}日（試験を積む・要らなければ dropped の案）`;
  if (r.stage === "testing" && days >= 3) return `試験中のまま ${Math.floor(days)}日（試験の結果を読む）`;
  if (r.stage === "passed" && days >= 3) return `悪化0 のまま ${Math.floor(days)}日（既定 on のコミット）`;
  if (r.stage === "building" && days >= 10) return `作っているまま ${Math.floor(days)}日（持ち主が居るか）`;
  return null;
}

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const sb = (): SupabaseClient => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
const list = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);

// ── 台帳を全部読む（2026-12-24 作業員W1・統括役の頼み「--import と --list が1,000行で切れる穴を先に塞ぐ」）──
//   supabase-js の select は .limit(5000) と書いても1回 1,000行で静かに切れる（エラーにならない・設計知見 P2・静かに壊れる）。
//   台帳は 1,404行（12/24）になり、--import が後ろの行（#1350 など）を「無い」と見て新しい行を入れようとした（title が無く失敗＝入っていない）。
//   ここで .range で 1,000行ずつ最後まで読む（scripts/lib/fetch-all-rows・並びは id で決める＝頁の境で重ならず抜けない）。
//   READ_ALL_ROWS=off でも台帳は回して読む（取り込みの二重を防ぐのが目的＝1回だけの読みに戻すと穴が戻る）。
type Filterable = { order(c: string, o?: { ascending?: boolean; nullsFirst?: boolean }): Filterable; range(from: number, to: number): PromiseLike<PageResult<Record<string, unknown>>>; eq(c: string, v: string): Filterable; not(c: string, op: string, v: string): Filterable };
type LedgerDb = { from(t: string): { select(cols: string): Filterable } };
export async function readAllWorkItems<T = Record<string, unknown>>(db: LedgerDb, cols: string, narrow: (q: Filterable) => Filterable = (q) => q, label = "work_items"): Promise<T[]> {
  return (await fetchAllRows<Record<string, unknown>>((from, to) => narrow(db.from("work_items").select(cols)).order("id", { ascending: true }).range(from, to), { label, enabled: true })) as unknown as T[];
}
/** 取り込みの鍵（switch_name → work_log_task → title の順・今の形のまま） */
export const importKeyOf = (r: Record<string, unknown>): string => (r.switch_name ? `sw:${r.switch_name}` : r.work_log_task ? `wl:${r.work_log_task}` : `t:${r.title}`);
export type ImportAction = { i: number; key: string; kind: "update"; id: number } | { i: number; key: string; kind: "insert" } | { i: number; key: string; kind: "update_new"; firstIndex: number };
/** 取り込みの計画（純関数）: 今ある行と鍵が同じ＝更新／無い＝足す／同じ束の中で同じ鍵が2回目以降＝先に足した行を更新（二重に入れない）。
 *  今ある行に同じ鍵が2行ある時は小さい id を使う（並びで変わらない） */
export function planImport(rows: ReadonlyArray<Record<string, unknown>>, existing: ReadonlyArray<Record<string, unknown> & { id: number }>): { actions: ImportAction[]; dupExisting: string[] } {
  const have = new Map<string, number>();
  const dup = new Set<string>();
  for (const r of [...existing].sort((a, b) => a.id - b.id)) { const k = importKeyOf(r); if (have.has(k)) dup.add(k); else have.set(k, r.id); }
  const firstNew = new Map<string, number>();
  const actions = rows.map((r, i): ImportAction => {
    const key = importKeyOf(r);
    const id = have.get(key);
    if (id != null) return { i, key, kind: "update", id };
    const f = firstNew.get(key);
    if (f != null) return { i, key, kind: "update_new", firstIndex: f };
    firstNew.set(key, i);
    return { i, key, kind: "insert" };
  });
  return { actions, dupExisting: [...dup] };
}

async function cmdList() {
  // 2026-12-24 作業員W1: .limit(2000) は1,000行で切れていた＝全部読んでから優先度の順に並べる（並びは今と同じ・同じ優先度は id の順）
  type ListRow = { id: number; title: string; area: string | null; stage: string; owner: string | null; priority: number | null; switch_name: string | null; next_step: string | null; updated_at: string };
  const rows = (await readAllWorkItems<ListRow>(sb() as unknown as LedgerDb, "id,title,area,stage,owner,priority,switch_name,next_step,updated_at", (q) => {
    let x = q;
    if (arg("stage")) x = x.eq("stage", arg("stage"));
    if (arg("area")) x = x.eq("area", arg("area"));
    if (arg("owner")) x = x.eq("owner", arg("owner"));
    return x;
  }, "work_items --list")).sort((a, b) => (a.priority ?? Number.POSITIVE_INFINITY) - (b.priority ?? Number.POSITIVE_INFINITY) || a.id - b.id);
  const by = new Map<string, number>();
  for (const r of rows) by.set(r.stage, (by.get(r.stage) ?? 0) + 1);
  console.log(`仕事の台帳 ${rows.length}行: ${STAGES.filter((s) => by.get(s)).map((s) => `${STAGE_JA[s]} ${by.get(s)}`).join("・")}`);
  const left = rows.filter((r) => !["done", "dropped"].includes(r.stage));
  console.log(`残り ${left.length}（done・dropped を除く）`);
  for (const r of left.slice(0, Number(arg("top", "30")) || 30)) console.log(`- #${r.id} [${STAGE_JA[r.stage as Stage] ?? r.stage}] p${r.priority ?? "-"} ${r.area ?? ""} ${r.owner ?? ""}: ${String(r.title).slice(0, 80)}${r.next_step ? ` → ${String(r.next_step).slice(0, 60)}` : ""}`);
}

/** 済んだ行と同じ題の出し直しを止めた時 true（済んだ行の next_step に1行足す・--dry は足さない）。#2235 問3 */
async function redetectStoppedForAdd(row: { title: string; origin: string | null }, dry: boolean): Promise<boolean> {
  const { redetectGuardOf, stopNoteOf, reopenNoteOf } = await import("./lib/redetect-guard");
  type G = { id: number; title: string | null; stage: string; switch_name: string | null; switch_default: string | null; done_at: string | null; updated_at: string | null; next_step: string | null };
  const doneRows = await readAllWorkItems<G>(sb() as unknown as LedgerDb, "id,title,stage,switch_name,switch_default,done_at,updated_at,next_step", (q) => q.eq("stage", "done"), "work_items --add（済んだ行の出し直し）");
  let g = redetectGuardOf(row, doneRows);
  if (g.kind !== "create" && (g.done.switch_name ?? "").trim()) {
    const { data: ov, error: oe } = await sb().from("rollout_overrides").select("switch_name,stage").eq("switch_name", g.done.switch_name!.trim());
    if (oe) throw new Error(`段の表を読めない（${oe.message}）＝済んだ行のスイッチが on か分からないので止めた`);
    g = redetectGuardOf(row, doneRows, (ov ?? []) as Array<{ switch_name: string; stage: string }>);
  }
  if (g.kind === "create") return false;
  const ts = new Date(Date.now() + 9 * 3600_000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/");
  const note = g.kind === "reopen" ? reopenNoteOf(ts, "work-items --add", g.switchName) : stopNoteOf(ts, "work-items --add");
  console.log(`作らなかった: ${g.why}（${g.kind === "reopen" ? "済んだ行を開いた扱いで数える" : "済んだ行に1行"}・#2235）${dry ? "（--dry: 書かない）" : ""}`);
  if (dry) return true;
  const { error } = await sb().from("work_items").update({ next_step: `${g.done.next_step ?? ""}\n${note}`, updated_at: new Date().toISOString() }).eq("id", g.done.id).eq("stage", "done");
  if (error) throw new Error(`済んだ #${g.done.id} に1行足せなかった（${error.message}）`);
  return true;
}

async function cmdAdd() {
  const title = arg("title");
  if (!title) throw new Error("--title= が要る");
  const stage = arg("stage", "todo");
  if (!isStage(stage)) throw new Error(`段が違う: ${stage}`);
  // 2026-12-30 統括役（#2093・KB e1b48e32・竹内さん 12/29 23時台「ちゃんと強化するまで…仕組み化」）: --line=<線> は next_step の頭に【線】の1行で入れる。
  //   竹内さんの頼み（owner_request）は線が無いと足さない（線の書けない時は --no-line --note=理由）。弱い所（found_gap）は注意だけ＝始める時（--stage で todo から動かす時）に --line で書く
  //   （audit-night-cost 等の見張りが --add で弱い所の行を作るので、ここで断ると晩の点検が落ちる）
  const nextArg = textArgOf("next"), lineArg = arg("line").trim(); // 2027-01-02 作業員W1（#2249 の子）: --next-file=<path> で全文をファイルから
  const nextStep = lineArg ? `${LINE_MARK}${lineArg}${nextArg ? `\n${nextArg}` : ""}` : nextArg || null;
  // 2027-01-01 作業員W1（#2235・竹内さん 01/01「おすすめですすめていって」＝問1 ア・列 work_items.root_keys）: --root-keys=det:B21,root:<層>:<型>,aix:<層>:<型>,weak:<key> で根の鍵を持たせる（scripts/lib/root-keys.ts の形・形の違う鍵と上限越えは断る）
  const rootKeysIn = list(arg("root-keys"));
  const rootKeysBad = rootKeysIn.filter((k) => !rootKeyNorm(k));
  if (rootKeysBad.length) throw new Error(`根の鍵の形が違う: ${rootKeysBad.join("・")}（det:<検出器>・root:<層>:<型>・aix:<層>:<型>・weak:<key>）`);
  const rootKeys = rootKeysMerge([], rootKeysIn);
  if (rootKeys.length < new Set(rootKeysIn.map((k) => rootKeyNorm(k))).size) throw new Error(`根の鍵が多すぎる（1行 ${ROOT_KEYS_MAX} まで・束の行に分ける）`);
  const ar = addAreaOf(arg("area") || null, title, flag("area-new") && !!arg("note"));
  if (ar.refuse) throw new Error(ar.refuse);
  if (ar.note) console.log(ar.note);
  const row = {
    title, area: ar.area, origin: arg("origin") || null, stage, owner: arg("owner") || null, switch_name: arg("switch") || null, switch_default: arg("switch-default") || null,
    priority: arg("priority") ? Number(arg("priority")) : null, requested_quote: arg("quote") || null, requested_at: arg("requested-at") || new Date().toISOString(),
    next_step: nextStep, work_log_task: arg("work-log-task") || null, kb_ids: list(arg("kb")), quality_target: arg("quality") || null,
    ...(rootKeys.length ? { root_keys: rootKeys } : {}),
    ...(await parentPatchOf(sb(), null)), // 2027-01-02 作業員W1（#2282）: --parent=<id>
  };
  const pl = parseLine(row.next_step);
  if (lineTarget(row) && !pl.has) {
    const how = `--line=<線>（数で読める形「<quality_daily の metric>[@scope] ≧ <数>」・物差しが無ければ文の線）か --next の頭に【線】`;
    if (lineRequired(row) && !(flag("no-line") && arg("note"))) throw new Error(`線が無い: 竹内さんの頼みと人が持つ弱い所の行は ${how} が要る（#2093・KB e1b48e32）。書けない時は --no-line --note=理由`);
    console.log(`⚠ 線が無い（${lineRequired(row) ? `--no-line で足す: ${arg("note")}` : "まだ始めていない弱い所の行＝始める時に --stage=<id> building --line=<線> で書く"}）`);
  } else if (pl.has) console.log(pl.terms.length ? `線: 数で読める項 ${pl.terms.map((x) => x.raw).join("／")}` : "線: 文の線（数で読める項なし＝閉じる時は本番の数の根拠で見る）");
  { const w = lineScopeOutsideText(lineScopeOutsideOf(pl)); if (w) console.log(w); } // 2027-01-02 作業員W1（#2282）: @exam 等は数が来ない
  // 2027-01-01 作業員W1（#2235 問3・統括役の選択 ア）: 済んだ行と同じ題の出し直しは作らない（済んだ行に1行）。済んだ行のスイッチが本番で on でない時は
  //   作らずに、済んだ行を開いた扱い（ledger-flow-balance が開いた行に数える）。竹内さんの頼みの行は止めない。同じ題でも別の仕事と分かっている時だけ --redetect-ok --note=理由
  if (!(flag("redetect-ok") && arg("note"))) {
    if (await redetectStoppedForAdd(row, flag("dry"))) return;
  } else console.log(`同じ題の済んだ行があっても作る（--redetect-ok: ${arg("note")}）`);
  if (flag("dry")) { console.log(JSON.stringify(row)); return; }
  const { data, error } = await sb().from("work_items").insert(row).select("id").single();
  if (error) throw new Error(error.message);
  await sb().from("work_item_events").insert({ item_id: data.id, from_stage: null, to_stage: stage, actor: arg("actor", "session"), note: arg("note") || "足した" });
  console.log(`足した #${data.id}`);
  // 2026-11-21 作業員N（竹内さん「次の朝ではなく、そのまま連携することはできないのか」・台帳 #472 #473）: 竹内さんの指示を入れた時は、その場で
  //   指摘の帳面（owner_pointers）に1行足し、その型の点検（owner-feedback-check --from）と自己改善の統括の方針（self-improve --only=policy）を1回流す。
  //   止める: --no-pointer（点検だけ止めるのは --no-check）。どちらも LLM なし・軽い読み
  if (row.origin === "owner_request" && !flag("no-pointer")) {
    try {
      const { addPointerForWorkItem } = await import("../app/lib/owner-pointers-server");
      // 2026-12-23 作業員W1: --turn=23303,24140 で例の番（見張りの番の id）を帳面の check_detail.example_turns に（同じ型を本番で数える元）
      const turns = list(arg("turn")).map(Number).filter((n) => Number.isInteger(n) && n > 0);
      const pid = await addPointerForWorkItem(sb(), data.id, "work-items --add", { exampleTurns: turns });
      console.log(pid ? `指摘の帳面に足した P${pid}` : "指摘の帳面には足せなかった");
      if (pid && !flag("no-check")) {
        const { runTsx } = await import("./lib/self-improve-growth");
        for (const args of [["scripts/owner-feedback-check.ts", `--from=${pid}`, "--days=1", "--write"], ["scripts/self-improve.ts", "--only=policy", "--write"]]) {
          try { console.log(runTsx(args, 240_000).split("\n").slice(0, 12).join("\n")); } catch (e) { console.log(`流せなかった（${args[0]}）: ${e instanceof Error ? e.message.slice(0, 120) : e}`); }
        }
      }
    } catch (e) { console.log(`指摘の帳面の口で止まった: ${e instanceof Error ? e.message : e}`); }
  }
}

// ── 今ある行に work_log の作業名を後からつなぐ（2026-12-24 作業員W1・統括役の頼み・KB 9e0ef8e5）──
//   棚卸し（work-log-sweep --export）の「続ける＝台帳の開いた行につなぐ」に使う。つなぐと work-log-sweep が台帳の段で作業の線を閉じられる。
//   二重につながない: ①その作業名が別の行に既につながっている ②その行に別の作業名がつながっている（替えるのは --replace と --note=理由）時は書かない。
//   work_log にその作業名の行が無い（打ち間違い）時も書かない（--force で通す）。書く時は「読んだ時のまま」を条件にする（間に替わったら書かない）。
//   段と updated_at は変えない（つなぐのは進みではない＝投げ出しの見張りを誤らせない）。work_item_events に kind=note の1行を残す
export type LinkPlan =
  | { kind: "set" | "replace"; id: number; from: string | null; to: string }
  | { kind: "same"; id: number; to: string }
  | { kind: "refuse"; id: number; why: string };
/** つなぐ計画（純関数） */
export function planLink(o: { id: number; task: string; item: { id: number; work_log_task: string | null } | null; linkedElsewhere: ReadonlyArray<{ id: number }>; taskSeen: boolean; replace?: boolean; force?: boolean; note?: string }): LinkPlan {
  const task = o.task.trim();
  if (!o.id || !task) return { kind: "refuse", id: o.id, why: "--link=<id> と --work-log-task=<作業名> の両方が要る" };
  if (!o.item) return { kind: "refuse", id: o.id, why: `台帳に #${o.id} が無い` };
  if (o.item.work_log_task === task) return { kind: "same", id: o.id, to: task };
  const other = o.linkedElsewhere.filter((x) => x.id !== o.id);
  if (other.length) return { kind: "refuse", id: o.id, why: `その作業名は既に #${other.map((x) => x.id).join("・#")} につながっている（二重につながない）` };
  if (!o.taskSeen && !o.force) return { kind: "refuse", id: o.id, why: "work_log にその作業名の行が無い（打ち間違い？・正しければ --force）" };
  if (o.item.work_log_task) {
    if (!o.replace) return { kind: "refuse", id: o.id, why: `#${o.id} には別の作業名「${o.item.work_log_task.slice(0, 40)}」がつながっている（替えるなら --replace --note=理由）` };
    if (!(o.note ?? "").trim()) return { kind: "refuse", id: o.id, why: "--replace には --note= に理由が要る" };
    return { kind: "replace", id: o.id, from: o.item.work_log_task, to: task };
  }
  return { kind: "set", id: o.id, from: null, to: task };
}
/** 読んで計画し、dry でなければ書く（db を受け取る＝試験は偽の db で回す） */
export async function linkWorkLogTask(db: SupabaseClient, o: { id: number; task: string; dry: boolean; replace?: boolean; force?: boolean; note?: string; actor?: string }): Promise<{ plan: LinkPlan; wrote: boolean }> {
  const task = o.task.trim();
  const it = await db.from("work_items").select("id, stage, work_log_task").eq("id", o.id).maybeSingle();
  if (it.error) throw new Error(it.error.message);
  const item = (it.data ?? null) as { id: number; stage: string; work_log_task: string | null } | null;
  const el = await db.from("work_items").select("id").eq("work_log_task", task).limit(20);
  if (el.error) throw new Error(el.error.message);
  const seen = await db.from("work_log").select("id").eq("task", task).limit(1);
  if (seen.error) throw new Error(seen.error.message);
  const plan = planLink({ id: o.id, task, item, linkedElsewhere: (el.data ?? []) as Array<{ id: number }>, taskSeen: (seen.data ?? []).length > 0, replace: o.replace, force: o.force, note: o.note });
  if (plan.kind === "refuse" || plan.kind === "same" || o.dry || !item) return { plan, wrote: false };
  const base = db.from("work_items").update({ work_log_task: plan.to }).eq("id", o.id);
  const cond = plan.from == null ? base.is("work_log_task", null) : base.eq("work_log_task", plan.from);
  const up = await cond.select("id");
  if (up.error) throw new Error(up.error.message);
  if (!(up.data ?? []).length) return { plan: { kind: "refuse", id: o.id, why: "書く間に行が替わった（読み直してから）" }, wrote: false };
  const ev = await db.from("work_item_events").insert({ item_id: o.id, from_stage: item.stage, to_stage: item.stage, kind: "note", actor: o.actor ?? "session",
    note: `work_log の作業をつなぐ: ${plan.to}${plan.kind === "replace" ? `（前: ${plan.from}・${o.note}）` : ""}` });
  if (ev.error) console.warn(`つないだが、出来事の行を書けなかった: ${ev.error.message}`);
  return { plan, wrote: true };
}
async function cmdLink() {
  const r = await linkWorkLogTask(sb(), { id: Number(arg("link")), task: arg("work-log-task"), dry: flag("dry"), replace: flag("replace"), force: flag("force"), note: arg("note"), actor: arg("actor", "session") });
  const p = r.plan;
  if (p.kind === "refuse") throw new Error(`つながない: ${p.why}`);
  if (p.kind === "same") { console.log(`#${p.id}: 既に「${p.to}」につながっている（何もしない）`); return; }
  console.log(`${r.wrote ? "" : "（dry・書いていない）"}#${p.id}: work_log_task ${p.from ? `「${p.from}」→ ` : ""}「${p.to}」`);
}

// ── 名前の無い行にスイッチの名前を付ける（2026-12-24 作業員W1・統括役の頼み「スイッチの名前が無い4本は中身を読んで名前を付ける」・KB 9e0ef8e5）──
//   作り終えて off の仕分け（scripts/off-backlog.ts）は名前の無い行を「名前が無い」に置くだけで、段の表も印も読めない。
//   今まで名前を後から付ける口が無く、付けるには DB を手で書き換えるしかなかった。
//   付けない: ①名前の形でない ②段の名簿（app/lib/switch-stage.ts）に無い（打ち間違い・正しければ --force）
//   ③その名前が別の行に付いている（取り込みの鍵 sw: が重なる＝--import が片方だけ更新する）④別の名前が付いている（替えるのは --replace --note=理由）。
//   段と updated_at は変えない（名前を付けるのは進みではない）。書く時は「読んだ時のまま」を条件にし、work_item_events に kind=note の1行を残す
export const SWITCH_NAME_FORM = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
export type NameSwitchPlan =
  | { kind: "set" | "replace"; id: number; from: string | null; to: string }
  | { kind: "same"; id: number; to: string }
  | { kind: "refuse"; id: number; why: string };
/** 名前を付ける計画（純関数） */
export function planNameSwitch(o: { id: number; name: string; item: { id: number; switch_name: string | null } | null; namedElsewhere: ReadonlyArray<{ id: number }>; inRoster: boolean; replace?: boolean; force?: boolean; note?: string }): NameSwitchPlan {
  const name = o.name.trim();
  if (!o.id || !name) return { kind: "refuse", id: o.id, why: "--name-switch=<id> と --switch=<スイッチの名前> の両方が要る" };
  if (!SWITCH_NAME_FORM.test(name)) return { kind: "refuse", id: o.id, why: `スイッチの名前の形でない: ${name}` };
  if (!o.item) return { kind: "refuse", id: o.id, why: `台帳に #${o.id} が無い` };
  if (o.item.switch_name === name) return { kind: "same", id: o.id, to: name };
  const other = o.namedElsewhere.filter((x) => x.id !== o.id);
  if (other.length) return { kind: "refuse", id: o.id, why: `その名前は既に #${other.map((x) => x.id).join("・#")} に付いている（同じスイッチを2行にしない）` };
  if (!o.inRoster && !o.force) return { kind: "refuse", id: o.id, why: "段の名簿（app/lib/switch-stage.ts）に無い名前（打ち間違い？・正しければ --force）" };
  if (o.item.switch_name) {
    if (!o.replace) return { kind: "refuse", id: o.id, why: `#${o.id} には別の名前 ${o.item.switch_name} が付いている（替えるなら --replace --note=理由）` };
    if (!(o.note ?? "").trim()) return { kind: "refuse", id: o.id, why: "--replace には --note= に理由が要る" };
    return { kind: "replace", id: o.id, from: o.item.switch_name, to: name };
  }
  return { kind: "set", id: o.id, from: null, to: name };
}
async function cmdNameSwitch() {
  const id = Number(arg("name-switch")), name = arg("switch").trim();
  const db = sb();
  const it = await db.from("work_items").select("id, stage, switch_name").eq("id", id).maybeSingle();
  if (it.error) throw new Error(it.error.message);
  const item = (it.data ?? null) as { id: number; stage: string; switch_name: string | null } | null;
  const el = name ? await db.from("work_items").select("id").eq("switch_name", name).limit(20) : { data: [], error: null };
  if (el.error) throw new Error(el.error.message);
  const { join } = await import("node:path");
  const roster = join(__dirname, "..", "app", "lib", "switch-stage.ts");
  const inRoster = existsSync(roster) && readFileSync(roster, "utf8").includes(`name: "${name}"`);
  const plan = planNameSwitch({ id, name, item, namedElsewhere: (el.data ?? []) as Array<{ id: number }>, inRoster, replace: flag("replace"), force: flag("force"), note: arg("note") });
  if (plan.kind === "refuse") throw new Error(`名前を付けない: ${plan.why}`);
  if (plan.kind === "same") { console.log(`#${id}: 既に ${plan.to}（何もしない）`); return; }
  if (flag("dry") || !item) { console.log(`（dry・書いていない）#${id}: switch_name ${plan.from ? `${plan.from} → ` : ""}${plan.to}`); return; }
  const base = db.from("work_items").update({ switch_name: plan.to }).eq("id", id);
  const up = await (plan.from == null ? base.is("switch_name", null) : base.eq("switch_name", plan.from)).select("id");
  if (up.error) throw new Error(up.error.message);
  if (!(up.data ?? []).length) throw new Error("書く間に行が替わった（読み直してから）");
  const ev = await db.from("work_item_events").insert({ item_id: id, from_stage: item.stage, to_stage: item.stage, kind: "note", actor: arg("actor", "session"),
    note: `スイッチの名前を付ける: ${plan.to}${plan.kind === "replace" ? `（前: ${plan.from}）` : ""}${arg("note") ? `・${arg("note")}` : ""}` });
  if (ev.error) console.warn(`付けたが、出来事の行を書けなかった: ${ev.error.message}`);
  console.log(`#${id}: switch_name ${plan.from ? `${plan.from} → ` : ""}${plan.to}`);
}

// ── 長い next_step の渡し方（2027-01-02 作業員W1・統括役の頼み「動線の穴（npx で複数行の引数が切れる）」・#2249 の子）──
//   Windows の npx は複数行の引数を最初の改行で切る＝--next に2行以上を渡すと2行目から後が黙って落ちる（01/02 朝 #1227・#1245 の next_step が1行目の 311／318字だけになり、
//   node で tsx の cli を直に呼んで元に戻した）。今まで1行足す口が無く「今の next_step を読む→1行足した全文を --next に渡す」しかなかった＝長い全文が毎回この穴を通った。
//   --next-file=<path> は全文をファイルから読む（--next と一緒には使わない）。--add-line=<1行>（--add-line-file=<path> でも）は今の next_step を渡し直さずに1行足す。
/** ファイルから読んだ文（純関数）: 頭の BOM を外し、改行を \n にそろえ、末尾の空白と改行を落とす */
export function fileTextOf(raw: string): string {
  return raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\s+$/, "");
}
/** 1行足す時に断る訳（純関数・足す物が無い・足してよい時は null）。2行以上は1行の口に通さない（全文を --next-file で渡す） */
export function addLineRefuse(line: string): string | null {
  const l = line.trim();
  if (!l) return null;
  if (/\n/.test(l)) return "--add-line は1行だけ（2行以上は今の next_step に足した全文を --next-file=<path> で渡す）";
  return null;
}
/** next_step に1行足す（純関数）: 【線】の行（最初の1つ）の後ろ＝進みの頭に入れる。【線】が無ければ頭に。今の文が空ならその1行だけ */
export function insertNextLine(cur: string | null | undefined, line: string): string {
  const l = line.trim();
  const base = String(cur ?? "");
  if (!base.trim()) return l;
  const rows = base.split("\n");
  const i = rows.findIndex((r) => r.trimStart().startsWith(LINE_MARK));
  return i < 0 ? [l, ...rows].join("\n") : [...rows.slice(0, i + 1), l, ...rows.slice(i + 1)].join("\n");
}
/** --<k>= か --<k>-file=<path> の文（ファイルの方は fileTextOf を通す・両方は断る） */
function textArgOf(k: string): string {
  const f = arg(`${k}-file`);
  if (!f) return arg(k);
  if (arg(k)) throw new Error(`--${k}= と --${k}-file= は片方だけ`);
  if (!existsSync(f)) throw new Error(`--${k}-file のファイルが無い: ${f}`);
  return fileTextOf(readFileSync(f, "utf8"));
}
/** --add-line の1行（無ければ ""・2行以上は断る） */
function addLineArgOf(): string {
  const l = textArgOf("add-line");
  const why = addLineRefuse(l);
  if (why) throw new Error(why);
  return l.trim();
}

// ── 閉じた行のスイッチの名前を開いた行へ移す（2027-01-02 作業員W1・統括役の決め #2267 決め1 (イ)「名前を移す口を work-items.ts に作る」）──
//   台帳は1つの名前を1行にしか付けられない（一意の索引 uq_work_items_switch）。退役の行（dropped・done）が名前を持ったまま、開いた部品の行が題に名前だけ書いている物は、
//   --name-switch が「その名前は既に #N に付いている」で断る＝スイッチの一生が閉じた行を読んで退役と数え、全部 on の組の外に落ちていた（#2267 で数えた型・01/02 に7本）。
//   移す時: 閉じた行は消さない（switch_name だけ外し、next_step の進みの頭に〔名前 を移した先 #to・訳〕の注）。開いた行に switch_name を入れる。work_item_events に両方の行の1行ずつ。
//   段と updated_at は変えない（名前を移すのは進みではない・--name-switch と同じ）。断る: 名前の形でない・訳が無い・同じ行・行が無い・--from がその名前を持っていない・
//   --from が閉じていない（開いた行の名前は動かさない）・--to が閉じている・--to に別の名前がある。
//   閉じた＝done・dropped（scripts/lib/switch-life.ts の LIFE_CLOSED と同じ＝一生の表が名前の行を閉じたと読む段）。
export const MOVE_SWITCH_CLOSED: ReadonlySet<string> = new Set(["done", "dropped"]);
// 2027-01-02 作業員W1（#2282・統括役の頼み「#2289・#2290 の親が #2217 か確かめる（違えば直す）」「柱7（#1782）の子」）: --parent=<id> で親の行を付ける
//   （--add と --stage・DB を手で書き換えない＝台帳の道具の口）。断る: 親が無い・親が閉じている（done・dropped）・親が自分か自分の子孫（輪になる）
export type ParentChainRow = { id: number; parent_id: number | null; stage: string };
/** 親を付けてよいか（純関数）。chain＝親から上へたどった行（親が先頭）。付けてよければ null */
export function parentRefuseOf(selfId: number | null, parent: number, chain: readonly ParentChainRow[]): string | null {
  if (!Number.isInteger(parent) || parent <= 0) return `--parent の形が違う（#番号の数）`;
  if (selfId != null && parent === selfId) return `#${selfId} を自分の親にはできない`;
  const top = chain[0];
  if (!top || top.id !== parent) return `親 #${parent} が無い`;
  if (MOVE_SWITCH_CLOSED.has(top.stage)) return `親 #${parent} は閉じている（${top.stage}）`;
  if (selfId != null && chain.some((r) => r.id === selfId)) return `親 #${parent} は #${selfId} の子孫（輪になる）`;
  return null;
}
async function parentChainOf(db: SupabaseClient, parent: number): Promise<ParentChainRow[]> {
  const out: ParentChainRow[] = [];
  let cur: number | null = parent;
  for (let i = 0; i < 20 && cur != null && !out.some((r) => r.id === cur); i++) {
    const { data, error } = await db.from("work_items").select("id,parent_id,stage").eq("id", cur).maybeSingle();
    if (error) throw new Error(`親の行を読めない（${error.message}）`);
    if (!data) break;
    const r = data as ParentChainRow;
    out.push({ id: r.id, parent_id: r.parent_id ?? null, stage: r.stage });
    cur = r.parent_id ?? null;
  }
  return out;
}
async function parentPatchOf(db: SupabaseClient, selfId: number | null): Promise<{ parent_id: number } | Record<string, never>> {
  const raw = arg("parent").trim().replace(/^#/, "");
  if (!raw) return {};
  const parent = Number(raw);
  const why = parentRefuseOf(selfId, parent, Number.isInteger(parent) && parent > 0 ? await parentChainOf(db, parent) : []);
  if (why) throw new Error(`親を付けない: ${why}`);
  console.log(`親: #${parent}`);
  return { parent_id: parent };
}
export type MoveSwitchRow = { id: number; stage: string; switch_name: string | null; next_step?: string | null };
export type MoveSwitchPlan =
  | { kind: "move"; name: string; from: number; to: number; why: string; fromStage: string; toStage: string; mark: string; fromNext: string; fromNote: string; toNote: string }
  | { kind: "refuse"; why: string };
/** 名前を移す計画（純関数） */
export function planMoveSwitch(o: { name: string; fromId: number; toId: number; why: string; from: MoveSwitchRow | null; to: MoveSwitchRow | null }): MoveSwitchPlan {
  const name = o.name.trim(), why = o.why.trim();
  const no = (w: string): MoveSwitchPlan => ({ kind: "refuse", why: w });
  if (!name || !o.fromId || !o.toId) return no("--move-switch=<名前> --from=<閉じた行> --to=<開いた行> --why=<訳> が全部要る");
  if (!SWITCH_NAME_FORM.test(name)) return no(`スイッチの名前の形でない: ${name}`);
  if (!why) return no("--why= に移す訳が要る（閉じた行の注と出来事に残す）");
  if (/\n/.test(why)) return no("--why= は1行");
  if (o.fromId === o.toId) return no("--from と --to が同じ行");
  if (!o.from) return no(`台帳に #${o.fromId} が無い`);
  if (!o.to) return no(`台帳に #${o.toId} が無い`);
  if (o.from.switch_name !== name) return no(`#${o.fromId} はその名前を持っていない（${o.from.switch_name ? `今の名前 ${o.from.switch_name}` : "名前なし"}）`);
  if (!MOVE_SWITCH_CLOSED.has(o.from.stage)) return no(`#${o.fromId} は閉じていない（${o.from.stage}）＝開いた行の名前は移さない`);
  if (MOVE_SWITCH_CLOSED.has(o.to.stage)) return no(`#${o.toId} が閉じている（${o.to.stage}）＝閉じた行には移さない`);
  if (o.to.switch_name) return no(`#${o.toId} には別の名前 ${o.to.switch_name} が付いている（1行に名前は1つ）`);
  const mark = `〔${name} を移した先 #${o.toId}・${why}〕`;
  return {
    kind: "move", name, from: o.fromId, to: o.toId, why, fromStage: o.from.stage, toStage: o.to.stage, mark,
    fromNext: insertNextLine(o.from.next_step, mark),
    fromNote: `スイッチの名前を移す: ${name} → #${o.toId}・${why}`,
    toNote: `スイッチの名前を移す: ${name} ← #${o.fromId}（${o.from.stage}）・${why}`,
  };
}
async function cmdMoveSwitch() {
  const name = arg("move-switch").trim(), fromId = Number(arg("from")), toId = Number(arg("to"));
  const db = sb();
  const rd = async (id: number): Promise<MoveSwitchRow | null> => {
    if (!Number.isInteger(id) || id <= 0) return null;
    const r = await db.from("work_items").select("id, stage, switch_name, next_step").eq("id", id).maybeSingle();
    if (r.error) throw new Error(r.error.message);
    return (r.data ?? null) as MoveSwitchRow | null;
  };
  const from = await rd(fromId), to = await rd(toId);
  const plan = planMoveSwitch({ name, fromId, toId, why: arg("why"), from, to });
  if (plan.kind === "refuse") throw new Error(`名前を移さない: ${plan.why}`);
  const head = `${plan.name}: #${plan.from}（${plan.fromStage}）→ #${plan.to}（${plan.toStage}）`;
  if (flag("dry")) { console.log(`（dry・書いていない）${head}・閉じた行の注 ${plan.mark}`); return; }
  // 1つの名前は1行（uq_work_items_switch）＝閉じた行から外してから開いた行に付ける。どちらも「読んだ時のまま」を条件にする。開いた行に付けられなければ閉じた行を元に戻す
  const off = await db.from("work_items").update({ switch_name: null, next_step: plan.fromNext }).eq("id", plan.from).eq("switch_name", plan.name).select("id");
  if (off.error) throw new Error(off.error.message);
  if (!(off.data ?? []).length) throw new Error(`#${plan.from} が書く間に替わった（読み直してから）`);
  const on = await db.from("work_items").update({ switch_name: plan.name }).eq("id", plan.to).is("switch_name", null).select("id");
  if (on.error || !(on.data ?? []).length) {
    const back = await db.from("work_items").update({ switch_name: plan.name, next_step: from?.next_step ?? null }).eq("id", plan.from).is("switch_name", null).select("id");
    const backOk = !back.error && !!(back.data ?? []).length;
    throw new Error(`#${plan.to} に付けられない（${on.error?.message ?? "書く間に行が替わった"}）・#${plan.from} は${backOk ? "元に戻した" : "戻せなかった（名前と next_step を手で確かめる）"}`);
  }
  const actor = arg("actor", "session");
  const ev = await db.from("work_item_events").insert([
    { item_id: plan.from, from_stage: plan.fromStage, to_stage: plan.fromStage, kind: "note", actor, note: plan.fromNote },
    { item_id: plan.to, from_stage: plan.toStage, to_stage: plan.toStage, kind: "note", actor, note: plan.toNote },
  ]);
  if (ev.error) console.warn(`移したが、出来事の行を書けなかった: ${ev.error.message}`);
  console.log(head);
}

async function cmdStage() {
  const id = Number(arg("stage"));
  const to = argv.find((a) => !a.startsWith("--")) ?? "";
  if (!id || !isStage(to)) throw new Error("--stage=<id> <新しい段>（段: " + STAGES.join("/") + "）");
  const db = sb();
  const { data: cur, error } = await db.from("work_items").select("id,stage,commits,exam_labels,switch_name,blocker,origin,title,owner,created_at,next_step").eq("id", id).single();
  if (error || !cur) throw new Error(error?.message ?? "無い");
  // 2026-12-30 統括役（#2093・KB e1b48e32）: --line=<線> は next_step の頭に【線】の1行で入れる（前の線は残さない＝線を直す時は1本目を書き換える）。
  //   始める時（todo から動かす時）に線が無い弱い所の行は注意を出す（流れの点検 close_line_gate の赤になる）
  const lineArg = arg("line").trim();
  // 2027-01-02 作業員W1（#2249 の子）: --next-file は --next の全文をファイルから・--add-line は【線】の行の後に1行（--line の書き換えの後に足す）
  const nextIn = textArgOf("next"), addLine = addLineArgOf();
  const baseNext = nextIn || cur.next_step || "";
  const nextAfter0 = lineArg ? `${LINE_MARK}${lineArg}${baseNext ? `\n${baseNext.split("\n").filter((l: string) => !l.trimStart().startsWith(LINE_MARK)).join("\n")}` : ""}` : (nextIn || null);
  const nextAfter = addLine ? insertNextLine(nextAfter0 ?? cur.next_step, addLine) : nextAfter0;
  if (lineArg || nextIn) { const w = lineScopeOutsideText(lineScopeOutsideOf(parseLine(nextAfter ?? cur.next_step))); if (w) console.log(w); } // 2027-01-02 作業員W1（#2282）
  if (lineTarget({ ...cur, stage: to }) && !parseLine(nextAfter ?? cur.next_step).has && lineRequired({ ...cur, stage: to }) && cur.stage === "todo")
    console.log("⚠ 線が無いまま始める: --line=<線>（数で読める形「<quality_daily の metric>[@scope] ≧ <数>」か文の線）で【線】を1行（流れの点検 close_line_gate の赤になる・#2093）");
  // on／done にする時は線を朝の数と照らす。数で読める線が届いていない・数が出ていない時は閉じない（--force と --note=理由 がそろった時だけ通す）
  if ((to === "on" || to === "done") && lineTarget(cur)) {
    const p = parseLine(nextAfter ?? cur.next_step);
    if (p.terms.length) {
      const { latest, error: le } = await fetchLineLatest(db, p.terms, Date.now());
      const v = le ? null : lineVerdictOf(p, latest, Date.now());
      const why = v ? lineVerdictText(v) : `線の物差しを読めない（${le}）`;
      if (!v || v.state !== "met") {
        if (!(flag("force") && arg("note"))) throw new Error(`閉じない: ${why}。届かない訳（届いていない・順番・組み合わせ・土台・物差し）を1行足して次の手を入れる（越えるのは --force --note=理由 だけ・#2093）`);
        console.log(`⚠ 線に届かないまま閉じる（--force: ${arg("note")}）: ${why}`);
      } else console.log(`✓ ${why}`);
    } else if (p.has) console.log("線は文の線（数で読める項なし）＝閉じの根拠（本番の数・竹内さんの OK・数待ち）を next_step に書く（closed_without_measure が見る）");
    else if (lineRequired(cur) && Date.parse(cur.created_at) >= LINE_RULE_SINCE) console.log("⚠ 線が無いまま閉じる（流れの点検 close_line_gate で見る）");
    if (cur.origin === "owner_request") console.log("注: 竹内さんの頼みの行は閉じる前に waiting_owner で案と根拠を見せる（KB e5927f92）");
  }
  // 2026-11-25 作業員A（統括役の頼み・試験は DeepSeek／本番は Claude）: 本番と割れやすい場面の型の効く問題がある直しは、on の前に Claude の確かめの記録を見る（CLAUDE_CHECK_GATE 既定 warn・on で止める・--force で越える）
  if (to === "on" && cur.switch_name) {
    try {
      const g = await import("./lib/claude-check-gate");
      const mode = g.claudeCheckGateMode();
      if (mode !== "off") {
        const { existsSync, readFileSync } = await import("node:fs");
        const { parseCandidateBlocks } = await import("./lib/exam-worth");
        const cf = ["memory/night_bundle_candidates.md", "../../../memory/night_bundle_candidates.md"].find((p) => existsSync(p));
        const eff = cf ? [...new Set(parseCandidateBlocks(readFileSync(cf, "utf8").split("\n")).filter((b) => b.switches.includes(String(cur.switch_name))).flatMap((b) => b.eff))] : [];
        const probs = g.loadProblemsLite();
        const v = g.claudeGateVerdict({ mode, targets: g.claudeCheckTargets(eff, probs), record: g.claudeCheckRecord(String(cur.switch_name)) });
        if (v.line) console.log(`${v.block ? "⛔" : "⚠"} ${v.line}`);
        if (v.block && !flag("force")) throw new Error(`on に進めない（CLAUDE_CHECK_GATE=on）: ${v.line}`);
      }
    } catch (e) { if (e instanceof Error && e.message.startsWith("on に進めない")) throw e; console.warn("Claude の確かめの関所を読めない:", e instanceof Error ? e.message : e); }
  }
  const note = arg("note");
  if (stageMoveNeedsNote(cur.stage, to) && !note) throw new Error(`段が戻る・飛ぶ・止まる時は --note= に理由を書く（${cur.stage} → ${to}）`);
  const patch: Record<string, unknown> = { stage: to, updated_at: new Date().toISOString() };
  if (to === "done") patch.done_at = new Date().toISOString();
  if (arg("exam")) patch.exam_labels = [...new Set([...(cur.exam_labels ?? []), arg("exam")])];
  if (arg("result")) patch.exam_result = arg("result");
  if (arg("commit")) patch.commits = [...new Set([...(cur.commits ?? []), arg("commit")])];
  if (lineArg || nextIn || addLine) patch.next_step = nextAfter; // 2026-12-30 #2093: --line は頭の【線】の1行を書き換える・01/02 #2249 の子: --next-file・--add-line
  const stopBlocker = stopReasonBlocker(to, note, arg("blocker"), cur.blocker as string | null);
  if (stopBlocker) patch.blocker = stopBlocker;
  if (arg("owner")) patch.owner = arg("owner"); // 2026-12-12 作業員R1（統括役の頼み「台帳の持ち主を替える」・DB を手で書き換えない）
  Object.assign(patch, await parentPatchOf(db, id)); // 2027-01-02 作業員W1（#2282）: --parent=<id> で親の行を付け替える
  if (flag("dry")) { console.log(JSON.stringify({ id, from: cur.stage, ...patch, note })); return; }
  const { error: e2 } = await db.from("work_items").update(patch).eq("id", id);
  if (e2) throw new Error(e2.message);
  await db.from("work_item_events").insert({ item_id: id, from_stage: cur.stage, to_stage: to, actor: arg("actor", "session"), note: note || null });
  console.log(`#${id}: ${cur.stage} → ${to}`);
}

async function cmdDoneCheck() {
  // 2026-12-24 作業員W1: .limit(3000) は1,000行で切れる＝全部読む
  const data = await readAllWorkItems<{ id: number; title: string; stage: string; updated_at: string; commits: string[] | null; next_step: string | null }>(sb() as unknown as LedgerDb, "id,title,stage,updated_at,commits,next_step", (q) => q.not("stage", "in", "(done,dropped)"), "work_items --done-check");
  let n = 0;
  for (const r of data) { const w = doneCheckOf(r); if (w) { n++; console.log(`- #${r.id} [${r.stage}] ${String(r.title).slice(0, 70)}: ${w}`); } }
  console.log(`見張り: ${n}件`);
  // 2026-12-12 作業員R3（統括役・R2 の棚卸しで台帳だけ止まった行7件）: 本番の段 all／pct かコードの既定 on なのに台帳が building／testing／built_off の行（app/lib/ledger-lag.ts・自動では書かない）
  try {
    const { runLedgerLag } = await import("./lib/ledger-lag-load");
    const lag = await runLedgerLag(sb() as never);
    console.log(`\n台帳だけ遅れ: ${lag.length}件（確かな物 ${lag.filter((r) => r.sure).length}＝本番 all かつコードの既定 on）`);
    for (const r of lag) console.log(`- #${r.id} [${r.stage}] ${String(r.title).slice(0, 60)}: ${r.why}${r.cmd ? `\n    案: ${r.cmd}` : "（確かめてから段を進める）"}`);
  } catch (e) { console.log(`台帳だけ遅れ: 読めない（${String(e).slice(0, 80)}）`); }
}

async function cmdImport() {
  // 2026-11-18 統括役: 片割れのサロゲート（絵文字を UTF-16 の単位で切った物）で「Empty or invalid json」になり 111行で止まった → 入れる前に落とす
  const wf = (v: unknown): unknown => (typeof v === "string" ? v.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "") : Array.isArray(v) ? v.map(wf) : v);
  const rows = (JSON.parse(readFileSync(arg("import"), "utf8")) as Array<Record<string, unknown>>).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, wf(v)])));
  const dry = flag("dry");
  // 段の名前は書く前に全部確かめる（途中まで書いて止まらない）
  const byStage = new Map<string, number>();
  for (const r of rows) {
    if (!isStage(String(r.stage))) throw new Error(`段が違う: ${r.stage}（${r.title}）`);
    byStage.set(String(r.stage), (byStage.get(String(r.stage)) ?? 0) + 1);
  }
  // 今ある行（同じ鍵は更新）。2026-12-24 作業員W1: .limit(5000) は1,000行で切れ、後ろの行を「無い」と見て二重に入れる穴だった＝全部読む。
  //   --dry でも鍵がある時は読む（読むだけ）＝足す・更新の数を書く前に見られる
  const canRead = !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  const db = canRead ? sb() : (null as unknown as SupabaseClient);
  if (!dry && !canRead) throw new Error("鍵が無い（.env.local）");
  const existing = canRead ? await readAllWorkItems<{ id: number; stage: string; switch_name: string | null; work_log_task: string | null; title: string }>(db as unknown as LedgerDb, "id,stage,switch_name,work_log_task,title", (q) => q, "work_items --import") : [];
  const plan = planImport(rows, existing);
  const nIns = plan.actions.filter((x) => x.kind === "insert").length, nUpd = plan.actions.length - nIns;
  if (plan.dupExisting.length) console.warn(`⚠ 台帳に同じ鍵の行が2つ以上: ${plan.dupExisting.length}（小さい id を更新する）: ${plan.dupExisting.slice(0, 5).join("・")}`);
  let ins = 0, upd = 0;
  const newIds = new Map<number, number>(); // 束の中の何番目 → 足した行の id
  if (!dry) for (const act of plan.actions) {
    const r = rows[act.i];
    const id = act.kind === "update" ? act.id : act.kind === "update_new" ? newIds.get(act.firstIndex) : undefined;
    if (act.kind !== "insert") {
      if (id == null) throw new Error(`更新する行の id が無い（${act.key}）`);
      // 段は人が進めた物を上書きしない（台帳の段が棚卸しより進んでいる時は残す）
      const { stage: _s, owner: _o, ...rest } = r; void _o; // 段と持ち主は人が決めた物を上書きしない（11/18 統括役の割り振りで書き換えた owner を残す）
      void _s;
      const { error } = await db.from("work_items").update({ ...rest, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw new Error(error.message);
      upd++;
    } else {
      const { data, error } = await db.from("work_items").insert(r).select("id").single();
      if (error) throw new Error(`${error.message}（${r.title}）`);
      newIds.set(act.i, data.id);
      await db.from("work_item_events").insert({ item_id: data.id, from_stage: null, to_stage: r.stage, actor: arg("actor", "作業員M"), note: "棚卸し 11/18 から入れた" });
      ins++;
    }
  }
  console.log(`${dry ? "（見るだけ）" : ""}${rows.length}行: ${[...byStage].map(([s, n]) => `${STAGE_JA[s as Stage] ?? s} ${n}`).join("・")}${dry ? (canRead ? `・足す見込み ${nIns}・更新の見込み ${nUpd}（台帳 ${existing.length}行と照らした）` : "・台帳を読めない（鍵が無い）＝足す・更新の数は出せない") : `・足した ${ins}・更新 ${upd}（台帳 ${existing.length}行と照らした）`}`);
  if (dry) for (const r of rows.slice(0, Number(arg("top", "10")) || 10)) console.log(`  p${r.priority} [${r.stage}] ${r.area} ${r.owner ?? ""}: ${String(r.title).slice(0, 80)}`);
}

// ── 見込み（2026-11-23 作業員P・台帳 #610・竹内さん「この予測と今の部分と次の部分を把握するように連携するように」）──
//   --forecast=<id> --metric=<quality_daily の metric> --low= --high= [--before= --before-n= --basis= --leaf=<地図の葉の鍵> --writer=style|device|all --window=<日> --start-at=<本番に入った時>]
//   --map [--metric=<根>] [--top=8] [--live]     数ごとの地図（今の値・動かす作業・見込み・次の一手の順位・穴・止まり）。--live は木を今作る（重い読み・夜だけ）
//   --forecast-check [--write]                   本番に入って 7日・14日経った作業の実測と見込みの突き合わせ（自己改善の芯も毎日回す）
//   --forecast-cause=<id> <material|misread|aix_turn_as_reply|counting> --note=...   外れの原因を4つのどれかに記録
//   --no-forecast                                 見込みの無い P0/P1 の作業
async function cmdForecast() {
  const id = Number(arg("forecast"));
  const metric = arg("metric");
  if (!id || !metric) throw new Error("--forecast=<id> --metric=<quality_daily の metric> --low= --high= が要る");
  const { rootOf } = await import("../app/lib/metric-map");
  const def = rootOf(metric);
  const n = (k: string) => (arg(k) === "" ? null : Number(arg(k)));
  const patch: Record<string, unknown> = {
    forecast_metric: metric, forecast_low: n("low"), forecast_high: n("high"), forecast_before: n("before"), forecast_before_n: n("before-n"), forecast_basis: arg("basis") || null,
    forecast_leaf: arg("leaf") || metric, forecast_writer_select: arg("writer") || def?.writerSelect || "style", forecast_window_days: n("window") ?? def?.windowDays ?? null,
    forecast_at: new Date().toISOString(), forecast_verdict: "pending", updated_at: new Date().toISOString(),
  };
  if (arg("start-at")) patch.forecast_start_at = arg("start-at");
  if (patch.forecast_low != null && patch.forecast_high != null && Number(patch.forecast_low) > Number(patch.forecast_high)) throw new Error("--low は --high 以下");
  if (!def) console.log(`注意: ${metric} は地図の根の表（app/lib/metric-map.ts MAP_ROOTS）に無い＝数え方の出所を basis に書く`);
  if (flag("dry")) { console.log(JSON.stringify({ id, ...patch })); return; }
  const db = sb();
  const { error } = await db.from("work_items").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
  await db.from("work_item_events").insert({ item_id: id, kind: "note", actor: arg("actor", "session"), note: `見込み: ${metric} ${patch.forecast_before ?? "—"} → ${patch.forecast_low}〜${patch.forecast_high}（${patch.forecast_writer_select}）` });
  console.log(`#${id}: 見込みを付けた（${metric}・${patch.forecast_before ?? "—"} → ${patch.forecast_low}〜${patch.forecast_high}・葉 ${patch.forecast_leaf}）`);
}

async function cmdMap() {
  const m = await import("./lib/metric-map-server");
  const { MAP_CAUSE_JA } = await import("../app/lib/metric-map");
  const db = sb();
  if (flag("write")) {
    // 毎朝の芯 ⑤ と同じ物を今流す（夜だけ木を作る・metric_map_nodes と quality_daily の map:* / forecast:* を書く）
    const r = await m.mapDaily(db, { write: true, night: m.isNightJst() });
    for (const l of r.lines) console.log(l);
    for (const f of r.fix) console.log(`要確認: ${f}`);
    if (r.qd.length) { const { error } = await db.from("quality_daily").upsert(r.qd.map((x) => ({ ...x, source: "scripts/work-items.ts --map --write（#610）" })), { onConflict: "day,metric,scope" }); if (error) throw new Error(error.message); }
    console.log(`書いた: quality_daily ${r.qd.length}行`);
    return;
  }
  const top = Number(arg("top", "8")) || 8;
  const items = await m.loadForecastItems(db);
  const { itemsForRoot } = await import("../app/lib/metric-map");
  const roots = m.rootsInOrder().filter((r) => !arg("metric") || r.metric === arg("metric"));
  for (const def of roots) {
    const its = def.dims.length ? itemsForRoot(items, def) : items.filter((it) => it.forecast_metric === def.metric || (it.forecast_leaf ?? "").split("/")[0] === def.metric);
    if (def.prefix) {
      const qs = await m.latestQdPrefix(db, def.metric, def.qdScope);
      console.log(`\n■ ${def.label}（${def.metric}* の束・scope ${def.qdScope}・出所 ${def.source}）`);
      for (const q of qs) console.log(`   - ${q.metric}: ${q.value ?? "—"}（n ${q.n ?? "—"}・${q.day}）`);
      if (!qs.length) console.log("   数がまだ無い（入り始めは持ち主のコミットが main に入ってから）");
      continue;
    }
    const q = await m.latestQd(db, def.metric, def.qdScope);
    console.log(`\n■ ${def.label}${def.primary ? "【主】" : def.compare ? `【並べて見る・主は ${def.compare}】` : ""}`);
    console.log(`  数の名前 ${def.metric}・書き手の選び方 ${def.writerSelect}・窓 ${def.windowDays}日・出所 ${def.source}・持ち主 ${def.owner}`);
    console.log(`  今の値（quality_daily の最新）: ${q ? `${q.value ?? "—"}（n ${q.n ?? "—"}・${q.day}）` : "まだ書かれていない"}`);
    console.log(`  動かす作業 ${its.length}:`);
    for (const it of its) console.log(`   - #${it.id} [${STAGE_JA[it.stage as Stage] ?? it.stage}] ${it.switch_name ?? ""} ${String(it.title).slice(0, 50)}｜見込み ${it.forecast_before ?? "—"} → ${it.forecast_low ?? "—"}〜${it.forecast_high ?? "—"}${it.forecast_leaf && it.forecast_leaf !== def.metric ? `｜葉 ${it.forecast_leaf.split("/").slice(1).join(" › ")}` : ""}${it.forecast_verdict && it.forecast_verdict !== "pending" ? `｜突き合わせ ${it.forecast_verdict}` : ""}${it.forecast_gap_cause ? `（${MAP_CAUSE_JA[it.forecast_gap_cause as keyof typeof MAP_CAUSE_JA]}）` : ""}${(it.forecast_exam as { phase?: string } | null)?.phase ? `［${(it.forecast_exam as { phase?: string }).phase}］` : ""}${it.blocker ? `｜止まり: ${it.blocker}` : ""}`);
    for (const it of its) for (const p of ((it.forecast_exam as { parts?: Array<{ leaf: string; fixes: number; switches?: string[]; exam?: { before_ok: number; after_ok: number; n: number; worse: number } }> } | null)?.parts ?? [])) console.log(`       部品 ${p.leaf.split("/").slice(1).join(" › ")}: 直る見込み ${p.fixes}番${p.switches?.length ? `（${p.switches.join("・")}）` : ""}${p.exam ? `・試験 ${p.exam.before_ok}→${p.exam.after_ok}/${p.exam.n}${p.exam.worse ? `・悪化 ${p.exam.worse}` : ""}` : "・試験まだ"}`);
    if (!def.builder) { console.log("  子の割り方: まだ（MAP_ROOTS に builder を足すと木になる）"); continue; }
    let nodes;
    let note: string;
    if (flag("live") && def.builder === "conductor_aix") {
      if (!m.isNightJst() && !flag("force")) throw new Error("--live は重い読み（60日）＝夜（JST 22〜9時）だけ。昼は前の木を読む（--live を外す）");
      const t = await m.buildRootTree(def); nodes = t?.nodes ?? []; note = "今作った";
    } else { const p = await m.readLatestTree(db, def.metric, def.writerSelect); nodes = m.nodesFromRows(p.rows); note = p.day ? `${p.day} に作った木` : "木がまだ無い（夜に self-improve か --live）"; }
    if (!nodes.length) { console.log(`  木: ${note}`); continue; }
    const examByLeaf = await m.examCountByLeaf(db, def.metric);
    // 2027-01-02 W1（#2235 の続き）: 動いていない todo の行（app/lib/metric-map の idleItemOf）は葉の作業に数えない＝穴のまま・行だけ（朝の1枚と同じ数え方）
    const ranked = m.rankLeaves(nodes, its, { examByLeaf, writerSelect: def.writerSelect, nowMs: Date.now() });
    const bad = m.sumMismatches(nodes);
    console.log(`  木（${note}）: 根 ${nodes[0].value}%（n ${nodes[0].n}・外れ ${nodes[0].misses}）・子の合計の食い違い ${bad.length}${bad.length ? `（${bad.slice(0, 3).map((b) => b.key).join("・")}）` : "（全部の親で子の合計が戻る）"}`);
    for (const x of nodes.filter((x) => x.depth === 1)) {
      console.log(`   ├ ${x.label}: ${x.value}%（n ${x.n}・外れ ${x.misses}）${examByLeaf.size ? `・試験の問題 ${[...examByLeaf].filter(([k]) => k === x.key || k.startsWith(`${x.key}/`)).reduce((s, [, c]) => s + c, 0)}` : ""}`);
      for (const y of nodes.filter((y) => y.parent === x.key && y.misses > 0).slice(0, 3)) console.log(`   │   └ ${y.label}: ${y.value}%（n ${y.n}・外れ ${y.misses}）`);
    }
    console.log(`  次の一手（伸びしろ＝外れ × 直る見込み ÷ 費用・n<5 は判断保留で 0.3倍・止まりは 0.5倍）:`);
    for (const r of ranked.slice(0, top)) console.log(`   ${m.leafLine(r)}`);
    const hs = m.holesOf(ranked, nodes).filter((h) => !h.hold);
    console.log(`  穴（作業も見込みも無い・外れ ${3} 以上）${hs.length}: ${hs.slice(0, 8).map((h) => `${h.key.split("/").slice(1).join(" › ")}（${h.misses}${h.idleOnly ? `・行だけ ${h.idle.slice(0, 2).map((x) => `#${x.id} ${x.days ?? "?"}日`).join("・")}` : ""}）`).join("・") || "なし"}${hs.some((h) => h.idleOnly) ? `（うち穴のまま・行だけ ${hs.filter((h) => h.idleOnly).length}＝動いていない todo の行が覆う・新しい行は作らない）` : ""}`);
  }
}

// --map-build=<根> --json=<出所の台本の json> [--write]   出所の台本（夜の重い読み）の json から木を作る（端末の版＝作業員A の audit-aix-turn-judgment.ts・
//   申込までの地図＝作業員R の audit-route-progress-takeuchi.ts）。読むのは json と、端末の版の場面の見張りの scene_key（番の id で引く・軽い）だけ＝昼でも回せる
async function cmdMapBuild() {
  const m = await import("./lib/metric-map-server");
  const { itemsForRoot, IDLE_TODO_DAYS } = await import("../app/lib/metric-map");
  const def = m.MAP_ROOTS.find((r) => r.metric === arg("map-build"));
  if (!def || !(def.builder && m.JSON_SOURCES[def.builder])) throw new Error(`--map-build=<根>（json から作る根: ${m.MAP_ROOTS.filter((r) => r.builder && m.JSON_SOURCES[r.builder]).map((r) => r.metric).join("・")}）`);
  if (!arg("json")) throw new Error("--json=<出所の台本の json> が要る");
  const db = sb();
  const rows = JSON.parse(readFileSync(arg("json"), "utf8")) as unknown[];
  // 竹内さんの決定で正解を改めた番（作業員A の案）: 試験の問題（scripts/brain-exam/spec.json の why・tags）と会話・時刻 ±2分で突き合わせ、外れと別に数える
  const specPath = arg("spec", "scripts/brain-exam/spec.json");
  const spec = existsSync(specPath) ? (JSON.parse(readFileSync(specPath, "utf8")) as Array<{ id: string; conv?: string; at?: string; why?: string; tags?: unknown }>) : undefined;
  const t = await m.buildTreeFromJson(db, def, rows, { spec });
  if (!t || !t.nodes.length) throw new Error("木が作れない（行が無い）");
  const items = itemsForRoot(await m.loadForecastItems(db), def);
  const examByLeaf = await m.examCountByLeaf(db, def.metric);
  // 2027-01-02 W1（#2235 の続き）: 動いていない todo の行は葉の作業に数えない（朝の1枚の mapDaily と同じ・行を作る側は mapDaily の cover だけ）
  const ranked = m.rankLeaves(t.nodes, items, { examByLeaf, writerSelect: def.writerSelect, nowMs: Date.now() });
  const bad = m.sumMismatches(t.nodes);
  console.log(`■ ${def.label}: 根 ${t.value}%（n ${t.n}・外れ ${t.nodes[0].misses}）・葉 ${m.leavesOf(t.nodes).length}・外れのある葉 ${ranked.length}・穴 ${m.holesOf(ranked, t.nodes).filter((h) => !h.hold).length}・判断保留 ${ranked.filter((r) => r.hold).length}・子の合計の食い違い ${bad.length}`);
  const decN = t.nodes.filter((x) => x.dim === "miss" && x.val === "decided").reduce((s, x) => s + x.n, 0);
  const minN = t.nodes.filter((x) => x.dim === "miss" && x.val === "minority").reduce((s, x) => s + x.n, 0);
  const timedN = t.nodes.filter((x) => x.dim === "miss" && x.val === "timed").reduce((s, x) => s + x.n, 0);
  const fixedN = t.nodes.filter((x) => x.dim === "miss" && x.val === "fixed_since").reduce((s, x) => s + x.n, 0);
  const splitN = t.nodes.filter((x) => x.dim === "miss" && x.val === "split").reduce((s, x) => s + x.n, 0);
  // 2026-11-25 作業員A（統括役の頼み）: ブレインも2段の約束を書いていた番（先後に数えていた）。今の数（根の value）は変えず、合うに数えた一致を並べる
  const tsdN = t.nodes.filter((x) => x.dim === "miss" && x.val === "two_stage_draft").reduce((s, x) => s + x.n, 0);
  const soN = t.nodes.filter((x) => x.dim === "miss" && x.val === "staff_only").reduce((s, x) => s + x.n, 0); // ④スタッフだけが知る結果（11/25 統括役の決め）
  const nShort = [...t.sides].filter(([, v]) => v.side === "n_short");
  if (spec) console.log(`  竹内さんの決定で正解を改めた番: 外れに数えていた ${decN}（${[...t.decided].map(([id, q]) => `${id}=${q}`).join("・") || "なし"}）`);
  if (def.builder === "aix_turn_device") {
    console.log(`  竹内さんの少数側（同じ形で竹内さん本人の別の一手が過半数・n ${10} 以上・ブレインは多い方）: ${minN}（${[...t.minority].map(([id, x]) => `${id}＝${x.shape} で ${x.majority} ${Math.round(x.share * 100)}%/${x.n}`).join("・") || "なし"}）`);
    console.log(`  直しが入った日より前の番: ${fixedN}（${[...t.fixed].map(([id, f]) => `${id}＝${f}`).join("・") || "なし"}）`);
    console.log(`  割れ（どちらにも決めない）: ${splitN}（${[...t.sides].filter(([, v]) => v.side === "split").map(([id, v]) => `${id}＝${v.shape} で ${v.majority}/${v.n}`).join("・") || "なし"}）`);
    console.log(`  n 不足（外れのまま・見張りで数え続ける）: ${nShort.length}（${nShort.map(([id, v]) => `${id}＝n ${v.n}`).join("・") || "なし"}）`);
    console.log(`  数の分け: 実送信で一致 ${t.nodes[0].ok}・外れ ${t.nodes[0].misses - decN - minN - timedN - fixedN - splitN - tsdN - soN}（うち n 不足 ${nShort.length}）・決定で改めた ${decN}・竹内さんの少数側 ${minN}・割れ ${splitN}・時刻で送る物 ${timedN}・直しが入る前の番 ${fixedN}・ブレインも2段の約束を書いていた ${tsdN}・スタッフだけが知る結果 ${soN}（n ${t.n}）`);
    console.log(`  並べて見る（2段を合うに・スタッフだけが知る結果を数えない）: ${t.n > soN ? Math.round(((t.nodes[0].ok + tsdN) / (t.n - soN)) * 1000) / 10 : "—"}%（${t.n - soN}番中 ${t.nodes[0].ok + tsdN}番）`);
    console.log(`  並べて見る（ブレインも2段の約束を書いていた番を合うに数える）: ${t.n ? Math.round(((t.nodes[0].ok + tsdN) / t.n) * 1000) / 10 : "—"}%（${t.n}番中 ${t.nodes[0].ok + tsdN}番・今の数え方 ${t.value}%）`);
  }
  if (def.builder === "route_next" || def.builder === "route_progress") {
    const { stationTableOf, leafJa } = await import("../app/lib/metric-map");
    const tb = stationTableOf(t.nodes);
    const sum = tb.reduce((a, x) => ({ n: a.n + x.n, ok: a.ok + x.ok, aside: a.aside + x.aside, real: a.real + x.real }), { n: 0, ok: 0, aside: 0, real: 0 });
    console.log(`  駅ごとの本当の一致（一致／分けて外した番を除いた数）: 全体 ${sum.ok}/${sum.n - sum.aside}（分けて外した ${sum.aside}・本当の外れ ${sum.real}）`);
    for (const x of tb) console.log(`   ${leafJa(x.key)}: ${x.ok}/${x.n - x.aside}${x.aside ? `（分けて外した ${x.aside}）` : ""}・本当の外れ ${x.real}`);
  }
  for (const x of t.nodes.filter((x) => x.depth === 1)) console.log(`   ├ ${x.label}: ${x.value}%（n ${x.n}・外れ ${x.misses}）`);
  for (const r of ranked.slice(0, Number(arg("top", "10")) || 10)) console.log(`   ${m.leafLine(r)}`);
  const hl = m.holesOf(ranked, t.nodes);
  console.log(`  穴（作業も見込みも無い・葉か場面の段で外れ 3 以上）${hl.length}: ${hl.map((h) => `${h.key.split("/").slice(1).join(" › ")}（外れ ${h.misses}/${h.n}${h.hold ? "・判断保留" : ""}${h.idleOnly ? `・行だけ ${h.idle.slice(0, 2).map((x) => `#${x.id} ${x.days ?? "?"}日`).join("・")}` : ""}）`).join("・") || "なし"}`);
  const scenes = t.nodes.filter((x) => x.dim === "scene" || (x.dim === "station" && x.depth === 1));
  const noP = scenes.filter((x) => x.misses > 0 && ![...examByLeaf].some(([k]) => m.covers(x.key, k)));
  console.log(`  試験の問題: ${scenes[0]?.dim === "station" ? "駅" : "種類×場面"}の段 ${scenes.length} のうち 外れがあって問題0 ${noP.length}: ${noP.sort((a, b) => b.misses - a.misses).map((x) => `${x.key.split("/").slice(1).join(" › ")}（${x.misses}）`).join("・") || "なし"}`);
  if (flag("write") && def.builder === "aix_turn_device") {
    // 11/23 作業員A（#624 組の物差しの本当の一致）: 割れ・少数側・n 不足の番ごとの印をファイルに（会話の頭8字・時刻・印）。読み先は COMBO_NET_SIDES_FILE か既定の scripts/.replay-out/aix-turn-sides.json
    const { writeFileSync, mkdirSync } = await import("node:fs");
    const { dirname } = await import("node:path");
    const out = arg("sides-out") || process.env.COMBO_NET_SIDES_FILE || "scripts/.replay-out/aix-turn-sides.json";
    const byId = new Map((rows as Array<{ id: number; conv: string; at: string }>).map((r) => [r.id, r]));
    const sides = [...t.sides].map(([id, v]) => ({ conv: byId.get(id)?.conv ?? "", at: byId.get(id)?.at ?? "", side: v.side, shape: v.shape, id })).filter((x) => x.conv && x.at);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(sides, null, 1));
    console.log(`書いた: 番ごとの印 ${sides.length}行（割れ ${sides.filter((x) => x.side === "split").length}・少数側 ${sides.filter((x) => x.side === "minority").length}・n 不足 ${sides.filter((x) => x.side === "n_short").length}）→ ${out}`);
  }
  if (flag("write")) {
    const day = m.jstDay(Date.now());
    const w = await m.writeTree(db, day, def, t.nodes, ranked);
    const qd = [
      { day, metric: `map:${def.metric}:value`, scope: "all", value: t.value, n: t.n, detail: { writer_select: def.writerSelect, built: true, from_json: arg("json").split(/[\\/]/).pop(), count_version: (await import("../app/lib/metric-map")).countVersionOf(def.metric, { routeFullTurns: (await import("./lib/route-full-turns")).routeFullTurnsOn() }) } }, // 2026-12-25 W2（決め1）: 地図の2つの根は切り替えが on の日から v7
      { day, metric: `map:${def.metric}:sum_mismatch`, scope: "all", value: bad.length, n: t.nodes.length },
      { day, metric: `map:${def.metric}:decided`, scope: "all", value: decN, n: t.n, detail: { turns: Object.fromEntries(t.decided) } },
      { day, metric: `map:${def.metric}:minority`, scope: "all", value: minN, n: t.n, detail: { turns: Object.fromEntries(t.minority) } },
      { day, metric: `map:${def.metric}:timed`, scope: "all", value: timedN, n: t.n },
      { day, metric: `map:${def.metric}:fixed_since`, scope: "all", value: fixedN, n: t.n, detail: { turns: Object.fromEntries(t.fixed) } },
      { day, metric: `map:${def.metric}:split`, scope: "all", value: splitN, n: t.n },
      { day, metric: `map:${def.metric}:staff_only`, scope: "all", value: soN, n: t.n, detail: { ok_two_stage_net: t.nodes[0].ok + tsdN, rate_two_stage_net: t.n > soN ? Math.round(((t.nodes[0].ok + tsdN) / (t.n - soN)) * 1000) / 10 : null } },
      { day, metric: `map:${def.metric}:two_stage_draft`, scope: "all", value: tsdN, n: t.n, detail: { ok_with_two_stage: t.nodes[0].ok + tsdN, rate_with_two_stage: t.n ? Math.round(((t.nodes[0].ok + tsdN) / t.n) * 1000) / 10 : null } },
      { day, metric: `map:${def.metric}:n_short`, scope: "all", value: nShort.length, n: t.n, detail: { turns: Object.fromEntries(nShort.map(([id, v]) => [id, v.n])) } },
      { day, metric: `map:${def.metric}:misses_net`, scope: "all", value: t.nodes[0].misses - decN - minN - timedN - fixedN - splitN - tsdN - soN, n: t.n, detail: { ok: t.nodes[0].ok, two_stage_draft: tsdN, staff_only: soN, decided: decN, minority: minN, split: splitN, timed: timedN, fixed_since: fixedN, n_short: nShort.length } },
      // 2027-01-02 W1: 朝の1枚（mapDaily）と同じ detail（穴のまま・行だけの穴と行・前の数え方の穴の数）
      ...(() => { const hsW = m.holesOf(ranked, t.nodes).filter((h) => !h.hold), idleW = hsW.filter((h) => h.idleOnly);
        const coverN = m.holesOf(m.rankLeaves(t.nodes, items, { examByLeaf, writerSelect: def.writerSelect }), t.nodes).filter((h) => !h.hold).length;
        return [{ day, metric: `map:${def.metric}:holes`, scope: "all", value: hsW.length, n: ranked.length, detail: { idle_only: idleW.length, idle_rows: [...new Set(idleW.flatMap((h) => h.idle.map((x) => x.id)))].slice(0, 40), cover_holes: coverN, idle_todo_days: IDLE_TODO_DAYS } }]; })(),
      { day, metric: `map:${def.metric}:hold`, scope: "all", value: ranked.filter((r) => r.hold).length, n: ranked.length },
      ...ranked.slice(0, 5).map((r) => ({ day, metric: `map:${def.metric}:rank${r.rank}`, scope: "all", value: r.score, n: r.n, detail: { leaf: r.key, misses: r.misses, gain: r.gain, items: r.items, next: r.nextStep, hold: r.hold, hole: r.hole, writer_select: def.writerSelect } })),
    ];
    const { error } = await db.from("quality_daily").upsert(qd.map((x) => ({ ...x, source: "scripts/work-items.ts --map-build（#610）" })), { onConflict: "day,metric,scope" });
    if (error) throw new Error(error.message);
    console.log(`書いた: metric_map_nodes ${w}行・quality_daily ${qd.length}行（${day}）`);
  }
}

async function cmdForecastCheck() {
  const m = await import("./lib/metric-map-server");
  const db = sb();
  const items = await m.loadForecastItems(db);
  const r = await m.forecastCheck(db, items, { write: flag("write"), night: m.isNightJst() || flag("force") });
  console.log(`見込みの突き合わせ: 見込みあり ${items.filter((i) => i.forecast_metric).length}・7/14日の頃 ${r.due}・突き合わせ済み ${r.checked}・幅の中 ${r.inBand}`);
  for (const l of r.lines) console.log(l);
  for (const f of r.fix) console.log(`要確認: ${f}`);
}

async function cmdForecastCause() {
  const id = Number(arg("forecast-cause"));
  const cause = argv.find((a) => !a.startsWith("--")) ?? "";
  if (!id || !["material", "misread", "aix_turn_as_reply", "counting"].includes(cause)) throw new Error("--forecast-cause=<id> <material|misread|aix_turn_as_reply|counting> --note=...");
  if (!arg("note")) throw new Error("--note= に、なぜその原因かを書く（実物の番の id など）");
  const db = sb();
  const { error } = await db.from("work_items").update({ forecast_gap_cause: cause, forecast_gap_note: arg("note"), updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(error.message);
  await db.from("work_item_events").insert({ item_id: id, kind: "note", actor: arg("actor", "session"), note: `見込みの外れの原因: ${cause}・${arg("note")}` });
  console.log(`#${id}: 外れの原因 ${cause}`);
}

async function cmdNoForecast() {
  const m = await import("./lib/metric-map-server");
  const rows = await m.loadUnforecastTop(sb());
  console.log(`見込みの無い P0/P1 の作業 ${rows.length}`);
  for (const r of rows) console.log(`- #${r.id} p${r.priority} [${STAGE_JA[r.stage as Stage] ?? r.stage}] ${r.owner ?? ""}: ${String(r.title).slice(0, 80)}`);
}

async function main() {
  if (arg("forecast") && /^\d+$/.test(arg("forecast"))) return cmdForecast();
  if (arg("map-build")) return cmdMapBuild();
  if (flag("map")) return cmdMap();
  if (flag("forecast-check")) return cmdForecastCheck();
  if (arg("forecast-cause")) return cmdForecastCause();
  if (flag("no-forecast")) return cmdNoForecast();
  if (flag("list")) return cmdList();
  if (arg("link") && /^\d+$/.test(arg("link"))) return cmdLink(); // --add より先（どちらも --work-log-task を使う）
  if (arg("move-switch")) return cmdMoveSwitch(); // 2027-01-02 作業員W1（#2267 決め1）: 閉じた行の名前を開いた行へ移す（--from・--to・--why）
  if (arg("name-switch") && /^\d+$/.test(arg("name-switch"))) return cmdNameSwitch(); // --add より先（どちらも --switch を使う）
  if (flag("add")) return cmdAdd();
  if (arg("stage") && /^\d+$/.test(arg("stage"))) return cmdStage();
  if (flag("done-check")) return cmdDoneCheck();
  if (arg("import")) return cmdImport();
  console.log("使い方: --list ／ --add --title=... ／ --stage=<id> <新しい段> --note=... ／ --link=<id> --work-log-task=<作業名> [--dry] ／ --name-switch=<id> --switch=<名前> [--dry] ／ --move-switch=<名前> --from=<閉じた行> --to=<開いた行> --why=<訳> [--dry] ／ --stage=<id> <段> --add-line=<1行>（か --add-line-file=・--next-file=） ／ --done-check ／ --import=<json> [--dry] ／ --forecast=<id> --metric= --low= --high= ／ --map [--metric=] ／ --forecast-check [--write] ／ --forecast-cause=<id> <原因> --note= ／ --no-forecast");
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
