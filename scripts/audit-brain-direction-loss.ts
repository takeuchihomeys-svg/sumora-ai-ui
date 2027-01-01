// scripts/audit-brain-direction-loss.ts — ブレインの方向にある手が下書きで消え、スタッフの送った文にはある番を、決まり（型・行）ごとに数える（夜だけ・読むだけ・LLM なし）
//
// 2026-12-10 作業員D（統括役の最優先・竹内さん 12/10 17:13「ぶつかっておかしくなっている文がほかにも大量に・調べこんで改善」・KB 5c6adef9／
//   17:20「原因見つけて改善するように仕組化して細部までこだわって質上げに行く」KB 9ae2c7ec／17:35「過去３０位置よりもさかのぼって質上げていく・この仕組みもちゃんと整える」）。
//   台帳は scripts/lib/brain-direction-weakeners.ts（W01〜W32・F の brain-override-ledger の P02 を割り、F に無い物を足した）。
//   送った例（ai_reply_examples）の reply_context_snapshot（生成の時の控え）を読む:
//     手＝ブレインの方向にある 内覧／見積／探す／確認の約束／申込／電話／〇〇を受け止め（受け入れ方）
//     数える番＝手が方向にあり、下書き（ai_draft）に無く、スタッフの送った文にある番
//     どこで消えたか: 生成の素の文（postprocess.rawGen[0]）に無い＝生成の前の決まり（W の行・ここが数える）／
//       素の文にあり下書きに無い＝出口・最終チェック（F の audit-read-to-use ⑦ と root-cause-diff が数える＝ここは参考の表示だけ・書かない）
//     型の鍵（F と揃えた・英数字と : _ - だけ）: 方向の勝ち手 "W14:CR_ANY"（W の行＋往復の型）／当たった縛り "W18" "W21" "W23" "W24" "W25"
//   F との分け: 生成の前の方向の型は D（brain_dir_loss）。F は root_layer:override の合計に入れ、型ごとの行は書かない（F 12/10）。
// 書く（quality_daily・scope は CHECK で takeuchi/all/draft/employee だけ＝型の鍵は metric に入れる）:
//   brain_dir_loss:all（直近30日の合計）・brain_dir_loss:by:<型の鍵>（直近30日）・brain_dir_loss:cursor（遡りの印＝下の形）
//   遡りの印 detail: { oldest, newest, done, windows, totals: {鍵: 件数}, examples: {鍵: "会話id8/例id8…"} }
//     毎晩: 前の newest から今までを足し（前へ）、done でなければ oldest の前の30日を足す（後ろへ）。読んだ所は二重に数えない。
//     F の遡りの印と同じく「1つの行の detail に oldest/newest/done」を持つ形（F に知らせた）
// 台帳: --ledger で、直近30日で5件以上の型に work_items「材料に下げる: <型の鍵>」を todo で足す（統括役 12/10 了承・同じ題は足さない）
//   直った型＝台帳の行の段が on／done（段上げ済み）は印を付けて上位から外す（self-improve も同じ線）
// 費用: LLM・DeepSeek は使わない（$0）。本文は --list の時だけ画面に出す（外へ渡さない）
// 2026-12-25 作業員W1（台帳 #1719・統括役 12/25 08:05「作ったまま止まる形」KB b8320f9a）: 晩の費用0の仕事に入れた（scripts/lib/exam-night-jobs.ts qualityChainNightSteps）。足した物:
//   ・読みが途中で落ちた窓は書かない・印を進めない（12/10 の形は読めた所までで印を進め、後ろの窓が1頁目で落ちると done になり遡りが二度と進まなかった・印の読みが落ちると「初めての夜」で全期間を消した）
//   ・竹内さん本人の番（scope takeuchi）と他のスタッフ（employee）の brain_dir_loss:all（書き手は送信の記録 messages.staff_writer・app/lib/example-writer-recorded と同じ決まり）＝切れ目の物差し（scripts/lib/link-break-metrics.ts）
//   ・台帳の口: 1晩 --ledger-max 行まで（既定 QUALITY_CHAIN_LEDGER_MAX・件数の多い順・残りは次の晩）・W 行（W14）の行は往復の型つきの鍵（W14:CR_ANY）も受け持つ・
//     持ち主は --ledger-owner（既定 統括役・作業員D はもういない）・台帳を読めない晩は足さない（同じ題を2行にしない）
// 実行（夜 22〜8時 JST・--force で外す）:
//   npx tsx --env-file=.env.local scripts/audit-brain-direction-loss.ts [--days=30] [--list] [--json=<外のパス>] [--write] [--backfill] [--ledger [--ledger-min=5] [--ledger-max=5] [--ledger-owner=統括役]]
//   npx tsx scripts/audit-brain-direction-loss.ts --self-test
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { PAIR_MATRIX } from "../app/lib/reply-context";
import { nearestRecordedWriter } from "../app/lib/example-writer-recorded";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { planLedgerAdds, ledgerMaxArg, QUALITY_CHAIN_LEDGER_OWNER } from "./lib/quality-chain-health";
import { WEAKENERS, lostHands, textHas, handPosInDirection, directionWinner, lengthMax, ONE_ONLY_RE, dirHands, ex3, addToCursor, nextCursorOf, writerSplitOf, type Hand, type LossItem, type Cursor } from "./lib/brain-direction-weakeners";
import { rootKeysMerge, detKeyOf } from "./lib/root-keys"; // 2027-01-01 作業員W1（#2235・竹内さん 01/01「おすすめですすめていって」＝問1 ア・列 work_items.root_keys）

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const arg = (k: string, d = "") => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split("=").slice(1).join("=");
const flag = (k: string) => process.argv.includes(`--${k}`);
const TEST_IDS = new Set(["dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7"]);
const DAY_MS = 86400_000;
export const HAND_JA: Record<Hand, string> = { viewing: "内覧", estimate: "見積", pickup: "探す", check: "確認の約束", apply: "申込", phone: "電話", accept: "受け止め" };
const MUSTNOT_HAND: Partial<Record<Hand, RegExp>> = { viewing: /内覧|内見/, apply: /申込/, pickup: /別物件|物件追加|ピックアップ|再ピックアップ/, check: /確認宣言|再確認/, estimate: /見積|割引/ };

export type { LossItem, Cursor } from "./lib/brain-direction-weakeners";

/** 1つの送った例 → 消えた手ごとの当て（純関数） */
export function lossOfRow(r: Row): LossItem[] {
  const s: Row = r.snap ?? {};
  const dir = String(s.brainReplyDirection ?? "");
  const draft = String(r.ai_draft ?? "");
  const sent = String(r.sent_reply ?? "");
  if (!dir || !draft || !sent || draft.length >= 295) return []; // 下書きは 300字で切れて残る＝切れた番は判定しない
  const lost = lostHands(dir, draft, sent);
  if (!lost.length) return [];
  const raw = String((Array.isArray(s.postprocess?.rawGen) ? s.postprocess.rawGen[0] : "") ?? "");
  const eff = String(s.effectiveReplyDirection ?? "");
  const win = directionWinner(s);
  const rule = PAIR_MATRIX.find((p) => p.id === win.rule) ?? null;
  const edits: Row[] = Array.isArray(s.postprocess?.exitEdits) ? s.postprocess.exitEdits : [];
  const draftHands = dirHands(dir).filter((h) => textHas(h, draft, dir));
  return lost.map((hand) => {
    const keys: string[] = [];
    let stage: LossItem["stage"] = "unknown"; let exit: string | null = null;
    if (raw && textHas(hand, raw, dir)) {
      stage = "exit";
      const e = edits.find((x) => (x.removed ?? []).some((t: string) => textHas(hand, t, dir)) && !(x.added ?? []).some((t: string) => textHas(hand, t, dir)));
      exit = e ? String(e.exit) : "（記録に無い出口）";
    } else if (raw) {
      stage = "gen";
      keys.push(`${win.id}${win.rule ? `:${win.rule}` : ""}`); // 型の鍵＝台帳 id（＋往復の型）（統括役 12/10・F と揃える）
      if (handPosInDirection(hand, dir) >= 160) keys.push("W18");
      const max = lengthMax(rule?.length);
      if (max && sent.length > max && draft.length <= max + 10) keys.push("W23");
      if (ONE_ONLY_RE.test(eff) && draftHands.length >= 1) keys.push("W24");
      const mn = MUSTNOT_HAND[hand];
      if (rule && mn && rule.mustNot.some((x) => mn.test(x))) keys.push("W25");
      if (/内覧の依頼ではない/.test(eff)) keys.push("W21");
    }
    return { exId: String(r.id).slice(0, 8), conv: String(r.conversation_id ?? "").slice(0, 8), at: String(r.created_at ?? ""), hand, stage, keys, winner: win.id, rule: win.rule, exit };
  });
}

/** 生成で消えた番を型の鍵ごとに（方向の勝ち手と当たった縛りの両方・重なりあり） */
export function genGroupsOf(items: ReadonlyArray<LossItem>): Array<[string, LossItem[]]> {
  const m = new Map<string, LossItem[]>();
  for (const x of items) if (x.stage === "gen") for (const k of x.keys) m.set(k, [...(m.get(k) ?? []), x]);
  return [...m].sort((a, b) => b[1].length - a[1].length);
}
// 遡りの印（Cursor・addToCursor・nextCursorOf）と ex3 は scripts/lib/brain-direction-weakeners.ts（2026-12-25 W1 #1719 で移した・試験から読める）
export { ex3, addToCursor, nextCursorOf } from "./lib/brain-direction-weakeners";

// ─── 台帳の足し（純関数）──────────────────────────────────────────
export { LEDGER_MIN, LEDGER_TITLE_HEAD, ledgerCandidates, keyOfLedgerTitle, stateOfStage } from "./lib/brain-direction-weakeners";
import { LEDGER_MIN, LEDGER_TITLE_HEAD, ledgerCandidates, keyOfLedgerTitle, stateOfStage } from "./lib/brain-direction-weakeners";

function selfTest() {
  const ok = (c: boolean, m: string) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) process.exitCode = 1; };
  // はたけ 54f412ce の送った例 2894d969（12/10 17:08・名前は〇〇）
  const hatake = { id: "2894d969", conversation_id: "54f412ce", created_at: "2026-12-10T08:08:55Z",
    ai_draft: "かしこまりました！！\n1月ご入居ですと、先ほどのお部屋は1月でご入居出来る日程を管理会社に確認させて頂きます😊！！\n確認出来次第ご連絡させて頂きます！！",
    sent_reply: "かしこまりました！！\n1月ご入居ですとご入居日間に合います😊！！\n\nよろしければ一度お部屋ご内覧如何でしょうか！\n〇〇さんご都合よろしいお日にちにお部屋ご案内させて頂きます！！",
    snap: { brainReplyDirection: "お客様の1月入居のご希望を受け止め、1月ご入居で進めるために管理会社へ確認し、お客様のご都合に合わせて内覧の段取りをご案内する流れにする",
      effectiveReplyDirection: "我々が募集状況・確認の結果を報告した直後の返し。報告済みの内容を再宣言せず、お客様の返答の中身に直接答えてから次の一手を1つだけ宣言する。…60〜130字。必須要素: 1.次の一手 or 直接回答。禁止: 募集状況の再確認宣言（報告済み）／具体的な候補日時の提示（AIX 専用） brain方向性（参考）:「お客様の1月入居のご希望を受け止め…」",
      turnPair: { ruleId: "CR_ANY", precedence: "after_wait" },
      postprocess: { rawGen: ["かしこまりました！！\n1月ご入居ですと、〇〇の1月で入居出来る日程を管理会社に確認させて頂きます😊！！\n確認出来次第ご連絡させて頂きます！！"], exitEdits: [] } } };
  const L = lossOfRow(hatake);
  ok(L.length === 1 && L[0].hand === "viewing", `はたけ: 消えた手は内覧だけ（${L.map((x) => x.hand).join(",")}）`);
  ok(L[0]?.stage === "gen", "はたけ: 生成で消えた（素の文にも無い）");
  ok(L[0]?.keys[0] === "W14:CR_ANY" && L[0]?.keys.includes("W24"), `はたけ: 型の鍵 W14:CR_ANY・1つだけ W24（${L[0]?.keys.join(",")}）`);
  ok(!L[0]?.keys.includes("W23"), "はたけ: 送った文は字数の上限130の内（字数でなく1つだけの縛りが原因）");
  ok(L[0]?.keys.every((k) => /^[A-Za-z0-9:_-]+$/.test(k)), "型の鍵は英数字と : _ - だけ（F と揃える）");
  const ex = lossOfRow({ ...hatake, snap: { ...hatake.snap, postprocess: { rawGen: ["…確認させて頂きます！！\nよろしければご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！"], exitEdits: [{ exit: "final_check_revision", removed: ["よろしければご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！"], added: [] }] } } });
  ok(ex[0]?.stage === "exit" && ex[0]?.exit === "final_check_revision", "出口で消えた番は exit 名を出す（数えは F）");
  ok(genGroupsOf(ex).length === 0, "出口で消えた番は D の型の数えに入れない（F の ⑦ と重ねない）");
  ok(lossOfRow({ ...hatake, ai_draft: hatake.ai_draft + "\nお部屋ご案内させて頂きます！！" }).length === 0, "下書きに手があれば数えない");
  // 遡りの印
  const c0: Cursor = { oldest: "2026-11-10", newest: "2026-12-10", done: false, windows: 1, totals: { "W14:CR_ANY": 3 }, examples: {} };
  const c1 = addToCursor(c0, genGroupsOf(L), { oldest: "2026-10-11" });
  ok(c1.totals["W14:CR_ANY"] === 4 && c1.totals.W24 === 1 && c1.oldest === "2026-10-11" && c1.windows === 2, "遡りの印は足し算・oldest が後ろへ");
  // 台帳
  const cands = ledgerCandidates([{ key: "W14:CR_ANY", n: 7, examples: "a" }, { key: "brain", n: 9, examples: "b" }, { key: "W24", n: 3, examples: "c" }, { key: "W25", n: 8, examples: "d" }], 5, new Set(["W25"]));
  ok(cands.length === 1 && cands[0].title.startsWith("材料に下げる: W14:CR_ANY"), `台帳の足しは5件以上・brain と直った型を除く（${cands.map((c) => c.title).join("｜")}）`);
  ok(keyOfLedgerTitle(cands[0].title) === "W14:CR_ANY", "題から鍵を取れる");
  ok(stateOfStage("on") === "段上げ済み" && stateOfStage("testing") === "試験待ち" && stateOfStage("todo") === "材料に下げる案あり", "段→状態");
  ok(WEAKENERS.length >= 30 && new Set(WEAKENERS.map((w) => w.id)).size === WEAKENERS.length, `台帳の行 ${WEAKENERS.length}・id は重ならない`);
}

/** 窓 [from, to) の送った例を読んで消えた手を返す（重い読み・夜だけ）。failed＝読み切れなかった（読みが落ちた・80頁を超えた）＝書かない・印を進めない */
async function countWindow(sb: SupabaseClient, fromIso: string, toIso: string, keepRows = false): Promise<{ items: LossItem[]; scanned: number; withDir: number; rows: Map<string, Row>; dirRows: Array<{ exId: string; conv: string; at: string }>; failed: boolean }> {
  const items: LossItem[] = []; const rows = new Map<string, Row>(); const dirRows: Array<{ exId: string; conv: string; at: string }> = [];
  let scanned = 0, withDir = 0, failed = false;
  for (let p = 0; p < 80; p++) {
    const { data, error } = await sb.from("ai_reply_examples")
      .select("id, created_at, sent_at, conversation_id, sent_reply, ai_draft, snap:reply_context_snapshot")
      .gte("created_at", fromIso).lt("created_at", toIso).order("created_at").order("id").range(p * 250, p * 250 + 249);
    if (error) { console.log(`⚠ ${error.message}`); failed = true; break; }
    for (const r of (data ?? []) as Row[]) {
      if (TEST_IDS.has(r.conversation_id)) continue;
      scanned++;
      if (r.snap?.brainReplyDirection) { withDir++; dirRows.push({ exId: String(r.id).slice(0, 8), conv: String(r.conversation_id ?? ""), at: String(r.sent_at ?? r.created_at ?? "") }); }
      const L = lossOfRow(r);
      if (L.length) { items.push(...L); if (keepRows) rows.set(String(r.id).slice(0, 8), r); }
    }
    if ((data ?? []).length < 250) break;
    if (p === 79) { failed = true; console.log("⚠ 80頁（2万行）で読み切れなかった"); }
  }
  return { items, scanned, withDir, rows, dirRows, failed };
}

/** 送った例の書き手（送信の記録 messages.staff_writer の確かな物・送った時刻の前後5分・app/lib/example-writer-recorded と同じ決まり）。読めない会話の例は分からないのまま */
async function writersOf(sb: SupabaseClient, dirRows: ReadonlyArray<{ exId: string; conv: string; at: string }>, fromIso: string, toIso: string): Promise<{ map: Map<string, "takeuchi" | "employee">; failed: boolean }> {
  type Msg = { conversation_id: string; created_at: string; staff_writer: string | null; staff_writer_confidence: string | null; is_aix_generated: boolean | null };
  const map = new Map<string, "takeuchi" | "employee">(); let failed = false;
  const byConv = new Map<string, Array<{ exId: string; at: string }>>();
  for (const r of dirRows) if (r.conv) byConv.set(r.conv, [...(byConv.get(r.conv) ?? []), r]);
  const convs = [...byConv.keys()];
  const lo = new Date(Date.parse(fromIso) - 10 * 60_000).toISOString(), hi = new Date(Date.parse(toIso) + 10 * 60_000).toISOString();
  for (let i = 0; i < convs.length; i += 40) {
    const chunk = convs.slice(i, i + 40);
    const { data, error } = await fetchAllRowsResult<Msg>((a, b) => sb.from("messages").select("id, conversation_id, created_at, staff_writer, staff_writer_confidence, is_aix_generated").in("conversation_id", chunk).eq("sender", "staff").gte("created_at", lo).lt("created_at", hi).order("id").range(a, b), { label: "brain-dir-loss の書き手", enabled: true });
    if (error) { console.log(`⚠ 書き手の読み: ${error.message}`); failed = true; continue; }
    const byC = new Map<string, Msg[]>();
    for (const m of data ?? []) byC.set(m.conversation_id, [...(byC.get(m.conversation_id) ?? []), m]);
    for (const c of chunk) for (const r of byConv.get(c) ?? []) { const w = nearestRecordedWriter(r.at, byC.get(c) ?? []); if (w) map.set(r.exId, w); }
  }
  return { map, failed };
}

async function main() {
  if (flag("self-test")) return selfTest();
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (h >= 8 && h < 22 && !flag("force")) { console.log(`昼（JST ${h}時）は数えない（夜 22〜8時・--force で外す）`); return; }
  const days = Math.max(1, Number(arg("days", "30")) || 30);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  // 晩の鍵（F の nightKeyOf と同じ・JST の日付を12時で切る: 23:30 でも翌1時でも同じ day）
  const day = new Date(nowMs + 9 * 3600_000 - 12 * 3600_000).toISOString().slice(0, 10);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");

  // 直った型（台帳の行の段が on／done）。読めない晩は台帳に足さない（空の台帳と取り違えると同じ題を2行にする）
  const { data: led, error: ledE } = await sb.from("work_items").select("title,stage").like("title", `${LEDGER_TITLE_HEAD}%`).limit(500);
  const ledStage = new Map<string, string>();
  for (const r of (led ?? []) as Array<{ title: string; stage: string }>) { const k = keyOfLedgerTitle(r.title); if (k) ledStage.set(k, r.stage); }
  const fixed = new Set([...ledStage].filter(([, s]) => stateOfStage(s) === "段上げ済み").map(([k]) => k));

  // ① 直近30日
  const fromIso = new Date(nowMs - days * DAY_MS).toISOString();
  const recent = await countWindow(sb, fromIso, nowIso, flag("list"));
  if (recent.failed) { console.log("⚠ 直近の窓を読み切れなかった＝書かない・台帳に足さない・遡りも進めない（半端な数を残さない）"); process.exitCode = 1; return; }
  const items = recent.items;
  const hands = new Map<string, number>(); for (const x of items) hands.set(HAND_JA[x.hand], (hands.get(HAND_JA[x.hand]) ?? 0) + 1);
  const st = { gen: items.filter((x) => x.stage === "gen").length, exit: items.filter((x) => x.stage === "exit").length, unknown: items.filter((x) => x.stage === "unknown").length };
  const groups = genGroupsOf(items);
  const wName = (k: string) => WEAKENERS.find((w) => w.id === k.split(":")[0])?.name.slice(0, 40) ?? (k.startsWith("brain") ? "ブレインの方向がそのまま（型以外で消えた）" : "");
  console.log(`=== ブレインの方向の手が下書きで消え、送った文にある番（直近 ${days}日）===`);
  console.log(`送った例 ${recent.scanned}・ブレインの方向あり ${recent.withDir}・消えた手 ${items.length}（送った例 ${new Set(items.map((x) => x.exId)).size}・会話 ${new Set(items.map((x) => x.conv)).size}）`);
  console.log(`手ごと: ${[...hands].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・")}`);
  console.log(`どこで: 生成で消えた ${st.gen}（D が数える）・出口／最終チェックで消えた ${st.exit}（F の ⑦・root-cause-diff が数える＝参考）・素の文の控え無し ${st.unknown}`);
  // 書き手（竹内さん本人の番＝お手本・切れ目の物差しが竹内さんの番どうしで AIX のボタン比べと並べる）
  const wr = await writersOf(sb, recent.dirRows, fromIso, nowIso);
  const split = writerSplitOf(recent.dirRows, items, wr.map);
  console.log(`書き手（送信の記録・前後5分）: 竹内さん 方向あり ${split.takeuchi.seen}・手が消えた ${split.takeuchi.turns}（手 ${split.takeuchi.hands}）／他のスタッフ ${split.employee.seen}・${split.employee.turns}（手 ${split.employee.hands}）／分からない ${split.unknown}${wr.failed ? "（読めない会話あり＝書き手の行は書かない）" : ""}`);
  console.log("\n--- 生成で消えた: 型の鍵ごと（方向の勝ち手 W01〜W17＋往復の型／当たった縛り W18〜W25・重なりあり）---");
  for (const [k, xs] of groups) console.log(`  ${k.padEnd(20)} ${String(xs.length).padStart(4)}  ${fixed.has(k) ? "［直った］" : ""}${stateOfStage(ledStage.get(k))}  ${wName(k)}  例 ${ex3(xs)}`);
  const exitBy = new Map<string, number>(); for (const x of items) if (x.stage === "exit") exitBy.set(x.exit ?? "?", (exitBy.get(x.exit ?? "?") ?? 0) + 1);
  console.log(`\n--- 出口／最終チェック（参考・数えは F）: ${[...exitBy].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・") || "—"}`);
  if (flag("list")) {
    console.log("\n--- 実例（目で読む・外へ渡さない）---");
    for (const [id, r] of recent.rows) {
      const L = items.filter((x) => x.exId === id);
      console.log(`■ ${id} ${L[0].conv} ${L[0].at.slice(0, 16)} 手[${L.map((x) => HAND_JA[x.hand]).join(",")}] ${L[0].stage} ${L[0].keys.join(" ")} ${L[0].exit ?? ""}`);
      console.log(`  方向: ${String(r.snap?.brainReplyDirection ?? "").slice(0, 200)}`);
      console.log(`  下書き: ${String(r.ai_draft ?? "").replace(/\s+/g, " ").slice(0, 200)}`);
      console.log(`  送った: ${String(r.sent_reply ?? "").replace(/\s+/g, " ").slice(0, 200)}`);
    }
  }
  const out = arg("json", "");
  if (out) writeFileSync(out, JSON.stringify(items, null, 1));

  // ② 遡り（前の印の newest から今まで＝前へ／oldest の前の30日＝後ろへ・読んだ所は二重に数えない）
  let cursor: Cursor | null = null;
  if (flag("backfill")) {
    const { data: cq, error: cqE } = await sb.from("quality_daily").select("day,detail").eq("metric", "brain_dir_loss:cursor").eq("scope", "all").order("day", { ascending: false }).limit(1);
    const prev = ((cq ?? [])[0]?.detail ?? null) as Cursor | null;
    if (cqE) { console.log(`\n⚠ 遡りの印を読めない（${cqE.message}）＝遡りは進めない・印は書かない（「初めての夜」と取り違えて全期間を消さない）`); process.exitCode = 1; }
    else if (!prev) {
      cursor = addToCursor({ oldest: new Date(nowMs - days * DAY_MS).toISOString(), newest: nowIso, done: false, windows: 0, totals: {}, examples: {} }, groups, {});
      console.log(`\n遡り: 初めての夜＝直近 ${days}日を全期間の始まりにした`);
    } else {
      const fwd = await countWindow(sb, prev.newest, nowIso);
      const olderIso = new Date(Date.parse(prev.oldest) - days * DAY_MS).toISOString();
      const back = prev.done ? null : await countWindow(sb, olderIso, prev.oldest);
      cursor = nextCursorOf(prev, { groups: genGroupsOf(fwd.items), failed: fwd.failed }, back ? { groups: genGroupsOf(back.items), failed: back.failed, withDir: back.withDir, olderIso } : null, nowIso);
      if (fwd.failed || back?.failed) process.exitCode = 1;
      if (back) console.log(`\n遡り: 前へ ${prev.newest.slice(0, 10)}〜今（送った例 ${fwd.scanned}${fwd.failed ? "・読み切れない＝印を進めない" : ""}）・後ろへ ${olderIso.slice(0, 10)}〜${prev.oldest.slice(0, 10)}（送った例 ${back.scanned}・方向あり ${back.withDir}${back.failed ? "・読み切れない＝印を進めない" : back.withDir === 0 ? "＝ここで終わり" : ""}）`);
      else console.log(`\n遡り: 済み（${prev.oldest.slice(0, 10)} まで）・前へ ${prev.newest.slice(0, 10)}〜今だけ足した${fwd.failed ? "（読み切れない＝印を進めない）" : ""}`);
    }
    if (cursor) console.log(`全期間（${cursor.oldest.slice(0, 10)}〜）の上位: ${Object.entries(cursor.totals).filter(([k]) => !fixed.has(k)).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join("・")}`);
  }

  if (flag("write")) {
    const q = [
      { metric: "brain_dir_loss:all", scope: "all", value: items.length, n: recent.withDir, detail: { days, stage: st, hands: Object.fromEntries(hands), gen_keys: groups.length, turns: new Set(items.map((x) => x.exId)).size, gen_turns: new Set(items.filter((x) => x.stage === "gen").map((x) => x.exId)).size, writer_unknown: split.unknown } },
      // 2026-12-25 W1（#1719）: 竹内さん本人の番と他のスタッフ（value＝消えた手・n＝方向のある送った例・detail.turns＝手が消えた送った例）。書き手の読みが落ちた晩は書かない
      ...(wr.failed ? [] : (["takeuchi", "employee"] as const).map((w) => ({ metric: "brain_dir_loss:all", scope: w, value: split[w].hands, n: split[w].seen, detail: { days, turns: split[w].turns, gen_turns: split[w].genTurns, writer_from: "messages.staff_writer（sure・前後5分）" } }))),
      ...groups.slice(0, 40).map(([k, xs]) => ({ metric: `brain_dir_loss:by:${k}`.slice(0, 120), scope: "all", value: xs.length, n: st.gen, detail: { key: k, examples: ex3(xs), ledger: k.split(":")[0], hands: [...new Set(xs.map((x) => HAND_JA[x.hand]))], fixed: fixed.has(k) } })),
      ...(cursor ? [{ metric: "brain_dir_loss:cursor", scope: "all", value: Object.values(cursor.totals).reduce((a, b) => a + b, 0), n: cursor.windows, detail: cursor }] : []),
    ].map((r) => ({ day, source: "scripts/audit-brain-direction-loss.ts", ...r }));
    const { error } = await sb.from("quality_daily").upsert(q, { onConflict: "day,metric,scope" });
    console.log(error ? `quality_daily: ${error.message}` : `quality_daily に ${q.length}行（${day}）`);
  }

  // ③ 件数の多い型に「材料に下げる直し」の台帳の行を足す（直近30日で5件以上・同じ題があれば足さない・直った型は除く）
  //   2026-12-25 W1（#1719）: 1晩 --ledger-max 行まで（件数の多い順・残りは次の晩）・W 行の行は往復の型つきの鍵も受け持つ・持ち主 --ledger-owner・台帳を読めない晩は足さない
  if (flag("ledger")) {
    if (ledE) { console.log(`台帳を読めない（${ledE.message}）＝足さない（同じ題を2行にしない）`); process.exitCode = 1; }
    else {
      const min = Number(arg("ledger-min", String(LEDGER_MIN))) || LEDGER_MIN;
      const max = ledgerMaxArg(arg("ledger-max", ""));
      const owner = arg("ledger-owner", "").trim() || QUALITY_CHAIN_LEDGER_OWNER;
      const want = ledgerCandidates(groups.map(([k, xs]) => ({ key: k, n: xs.length, examples: ex3(xs) })), min, fixed);
      const plan = planLedgerAdds(want, new Set(ledStage.keys()), max);
      let added = 0;
      for (const c of plan.add) {
        // 2027-01-01 作業員W1（#2235・竹内さん 01/01「おすすめですすめていって」＝問1 ア・列 work_items.root_keys）: 行の根の鍵＝その型の検出器（W 行の id）
        const rootKeys = rootKeysMerge([], [detKeyOf(c.key.split(":")[0])]);
        const { data, error } = await sb.from("work_items").insert({ title: c.title, area: "返信", origin: "found_gap", stage: "todo", owner, next_step: c.next, requested_at: new Date().toISOString(), ...(rootKeys.length ? { root_keys: rootKeys } : {}) }).select("id").single();
        if (error) { console.log(`台帳 ${c.key}: ${error.message}`); continue; }
        await sb.from("work_item_events").insert({ item_id: data.id, from_stage: null, to_stage: "todo", actor: "晩の仕事（audit-brain-direction-loss）", note: `audit-brain-direction-loss の自動の足し（${days}日 ${c.n}件・例 ${c.examples}・持ち主 ${owner}）` });
        added++;
      }
      console.log(`台帳の足し: 候補 ${want.length}・足した ${added}・行がある型 ${plan.covered.length}・次の晩へ ${plan.deferred.length}${plan.deferred.length ? `（${plan.deferred.map((c) => `${c.key} ${c.n}`).join("・")}）` : ""}（${min}件以上・1晩 ${max}行まで・持ち主 ${owner}・W 行の行は往復の型つきの鍵も受け持つ・直った型は除く）`);
    }
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
