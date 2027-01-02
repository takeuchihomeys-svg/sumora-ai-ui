// scripts/realmiss-table-build.ts — 本物の外れの表（見張りの外れの番と合っていた番）を試験の問題にする（LLM なし・DB は読むだけ・本番に書かない）
//
// 2026-12-23 W2（統括役の頼み・竹内さんの決め 12/23 KB a42e7458「試験の物差しは本物の外れの表1つ・毎晩 main と作った直しを全部 on を比べる」）:
//   ① 窓の中の line_watch_turns を、本番の一致の物差し（reply-match-daily.classifyTurn・物差しの直し REPLY_MATCH_AIX_BY_TEXT・REPLY_MATCH_LATER_AIX を on）で分ける
//   ② 外れの番 → 正解（accept＝スタッフの道・mustNot＝本番の AI の違う道）。外す: 申込以降・スタッフだけが知る事の手打ち・M・?・道だけでは見えない
//   ③ 合っていた番から守りの番を場面ごとに偏らないように選ぶ（accept＝スタッフの道・mustNot なし）
//   ④ もう試験にある番（同じ会話・10分以内）は今の id を使う（spec は書き換えない）
//      2027-01-02 W1（#2256 の子）: 使う前に切れの一致と資料の読みを見る（合わない他の作りの問題は使わずに新しく作る・scripts/lib/realmiss-reuse-check.ts・REALMISS_REUSE_CHECK=off で戻す）
//      2027-01-02 W1（#2254 の関所③）: 正解が番の道を通さない他の作りの問題も使わない（決めが元の正解は通す・新しい窓だけ＝窓の印 reuseGold・REALMISS_REUSE_GOLD=off で戻す）
//   ⑤ の前（2027-01-02 W1・#2254 の C2）: 新しく作る竹内さんの返信の番は、竹内さんの文を試験の読みで読んだ道が正解を通らなければ作らない
//      （訳は竹内さんの番の行き先に残る・scripts/lib/realmiss-add-text-check.ts・REALMISS_ADD_TEXT_CHECK=off で戻す）
//   ⑤ --apply の時だけ: 問題を作り（brain-exam-add.buildProblem＝申込の門・申込の書類の手前で切る・伏せる）、伏せた後に個人の値が残れば足さない。
//      spec.json・problems.json・共有の置き場・表のファイル（scripts/brain-exam/realmiss-table.json）を書く
//   部品と決まりは scripts/lib/realmiss-table.ts。手順書 memory/test_protocol_brain.md（申込の書類の手前で切る・伏せる・YUMA 以外の会話に書かない）
//
// 使い方:
//   下見（書かない）: npx tsx --env-file=.env.local scripts/realmiss-table-build.ts [--since=2026-12-02] [--until=2026-12-19] [--guards=100]
//   足す:            … --apply
//   毎朝の束（2027-01-01 統括役・#1428 ②・#2160）: … --roll --apply   窓を前の窓の翌日〜判定がそろった日（今日の3日前）にずらす・3日に足りなければ何もしない。
//     守りの数は --guards が無ければ外れの問題の候補と同じ数（12/23 の決め＝外れ約106番＋合っていた番 約100番）。--since・--until と一緒に使わない
//   型の字: --types=scripts/brain-exam/realmiss-types-1202-1219.json（見張りの id → 型の字・無い番は "-"）
//   竹内さんの番だけ（2027-01-01 作業員W2・台帳 #2225・統括役 01/01 16時台の答え 問1〜3 ア）: … --writer=takeuchi --since=2026-08-01 --until=2026-08-31 [--cap=60] [--guards=60] [--apply]
//     書き手＝見張りの札（verdict_detail.staff_writer）→ 無ければ番の後48時間の最初のスタッフの送信の messages.staff_writer（sure だけ・writer-labels と同じ）。
//     テストの会話は竹内さんの番に数えない。窓の名は <MMDD-MMDD>@takeuchi（--roll の窓の始まりを動かさない）。messages を読むので 22時〜翌9時だけ。
//     外れの問題は1晩に新しく作るのが --cap（既定 60）まで・薄い場面（表の行の少ない場面）を先に。上限の外は「上限で次の晩へ」（held）＝次の晩に同じ窓を回すと続きを作る。
//     守りは窓に --guards（既定 60）まで・上限の外の合っていた番は unpicked（種ができるまで分けていない扱い・問2 ア）。
//   どの窓でも、竹内さんの番1つずつの行き先（問題・守り・訳付きの外し・held・unpicked）を表の窓の takeuchi に残す（物差し exam_takeuchi:coverage の分母と分子・scripts/audit-exam-takeuchi.ts）
import { createClient } from "@supabase/supabase-js";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { classifyTurn, type WatchTurn } from "./lib/reply-match-daily";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { copyGoldAtOf, REUSE_GOLD_WINDOW_FLAG, REUSE_SIP_READ, reuseCandidateIdsOf, reuseCheckOn, reuseCutCheckOf, reuseGoldCheckOf, reuseGoldGateOf, reuseGoldOn, reuseIntendedOf, reuseSipCheckOf, reuseTallyLines, reuseVerdictOf, rowGoldAtOf, tallyReuse, type ReuseEvent, type SipProdRowLite } from "./lib/realmiss-reuse-check";
import { ADD_TEXT_SKIP, addTextCheckOf, addTextCheckOn, addTextTallyLine } from "./lib/realmiss-add-text-check";
import { isNoLineTestConversation, isTestConversation } from "../app/lib/test-conversations";
import { addressNamesOf } from "../app/lib/text-mask-names";
import { assignExisting, FIXED_TAG, fixedMarkOf, fixedNoteProblem, guardSpecOf, missSpecOf, ownerAcceptOf, ownerOutcomeOf, pickGuards, problemPiiLeft, rollWindowOf, TABLE_SOURCE, tableTag, tallyReasons, type RealmissRow, type TableMeta, type TableSpec, type TurnClassLite } from "./lib/realmiss-table";
import { capByThinScene, missNightLoadOf, nightOkJst, rollWindowsOnly, TAKEUCHI_WINDOW_CAP, TAKEUCHI_WINDOW_SUFFIX, tableSceneCountsOf, takeuchiOutcomeOf, takeuchiWindowRecOf, watchLabelOf, watchWriterOf, writerSendWindowOf, type TableWindowLite, type TakeuchiOutcome } from "./lib/exam-takeuchi-coverage";
import type { StaffSendIn } from "./lib/exam-writer-labels";
import { keepAckSetGold, settleNewProblem } from "./lib/ack-set-gold"; // 2027-01-02 統括役（#2307）

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => args.includes(`--${k}`);
const jstStart = (day: string) => new Date(Date.parse(`${day}T00:00:00+09:00`)).toISOString();
const md = (day: string) => day.slice(5, 7) + day.slice(8, 10);
export const TABLE_FILE = "scripts/brain-exam/realmiss-table.json";
/** 一番新しい晩の組み方のファイル（<日>-plan.json）の main の組の上限・比・足した問題の額（読めなければ null・#2225 の晩の重さの下見） */
export function latestNightPlanOf(dir: string): { night: string; mainCap: number | null; ratio: number | null; addedUsd: number | null } | null {
  try {
    const f = readdirSync(dir).filter((n) => /^\d{8}-plan\.json$/.test(n)).sort().pop();
    if (!f) return null;
    const p = JSON.parse(readFileSync(join(dir, f), "utf8")) as { night?: string; caps?: { main?: unknown }; onRatio?: { value?: unknown }; est?: { byPart?: { added?: { usd?: unknown } } } };
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    return { night: p.night ?? f.slice(0, 8), mainCap: num(p.caps?.main), ratio: num(p.onRatio?.value), addedUsd: num(p.est?.byPart?.added?.usd) };
  } catch { return null; }
}

async function main() {
  // 2027-01-01 統括役（#1428 ②・#2182 ④・#2160）: --roll＝窓を前の窓の翌日〜判定がそろった日にずらす（決まりは realmiss-table.rollWindowOf・朝の束で回す）。
  //   足す窓が無い（日が足りない・表が空）時は何もせずに終わる＝終わりの番号 0（朝の束を止めない）
  if (flag("roll") && (arg("since") || arg("until"))) throw new Error("--roll と --since・--until は一緒に使わない（窓は前の窓から決める）");
  // 2027-01-01 作業員W2（#2225）: --writer=takeuchi＝竹内さんの番だけの窓（messages を読む＝夜だけ・--roll と一緒に使わない）
  const writerMode = arg("writer");
  if (writerMode && writerMode !== "takeuchi") throw new Error(`--writer は takeuchi だけ（${writerMode}）`);
  if (writerMode && flag("roll")) throw new Error("--writer=takeuchi と --roll は一緒に使わない（竹内さんの窓は過去の月を埋める物）");
  if (writerMode && !nightOkJst()) { console.error("--writer=takeuchi は messages を番ごとに読むので 22時〜翌9時だけ"); process.exitCode = 2; return; }
  const tkCap = Math.max(0, Math.floor(Number(arg("cap", String(TAKEUCHI_WINDOW_CAP))) || 0));
  // 竹内さんの窓（<MMDD-MMDD>@takeuchi）は --roll の窓の始まりを動かさない（rollWindowsOnly）
  const rolled = flag("roll") ? rollWindowOf(rollWindowsOnly(existsSync(TABLE_FILE) ? (JSON.parse(readFileSync(TABLE_FILE, "utf8")) as { windows?: Record<string, { until?: unknown }> }).windows : null), new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)) : null;
  if (rolled && rolled.since === null) { console.log(`■ --roll: ${"why" in rolled ? rolled.why : ""}`); return; }
  const rw = rolled && rolled.since !== null && "until" in rolled ? rolled : null;
  const since = rw ? rw.since : arg("since", "2026-12-02"), until = rw ? rw.until : arg("until", "2026-12-19");
  if (rw) console.log(`■ --roll: 窓 ${since}〜${until}（前の窓の翌日〜判定がそろった日）`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new Error("--since・--until は YYYY-MM-DD（JST）");
  const windowKey = `${md(since)}-${md(until)}${writerMode ? TAKEUCHI_WINDOW_SUFFIX : ""}`;
  const guardsArg = Number(arg("guards", "")) || 0;
  const typesFile = arg("types", `scripts/brain-exam/realmiss-types-${windowKey.replace("@", "-")}.json`);
  // 型の字のファイル: types＝見張りの id → 型の字・read＝目で読んだ決め（drop は外す理由・type は読んで直した型の字）・tags＝目で読んで足す札
  //   2026-12-23 W2: read の accept＋kb＝竹内さんの決め（P1・KB の id 頭8字）で正解を上書き（スタッフの一手が決めと違う番・例 22252 は b13a287b の AIX:property_check_result）
  //   2026-12-24 W2（統括役 12/24）: read の fixed＝直し済みの印（{ fix: 直した部品, why: 何をいつ直したか }・外れから外さず札「直し済み（直す前の番）」で分けて数える・drop と一緒は誤り）
  //   2026-12-24 W2（統括役 12/24・決め 5cb26143）: read の pair＝組の後の手（accept の手の後に一緒に要る返信・言ってはいけない側に入れない・それだけでは外れ）
  type ReadNote = { decision: "keep" | "drop"; why: string; type?: string; by?: string; accept?: string[]; kb?: string; pair?: string[]; fixed?: { fix: string; why: string } };
  const typesJson = existsSync(typesFile) ? (JSON.parse(readFileSync(typesFile, "utf8")) as { types?: Record<string, string>; read?: Record<string, ReadNote>; tags?: Record<string, string[]> }) : {};
  const read = typesJson.read ?? {}, extraTags = typesJson.tags ?? {};
  const types: Record<string, string> = { ...(typesJson.types ?? {}), ...Object.fromEntries(Object.entries(read).filter(([, v]) => v.type).map(([k, v]) => [k, String(v.type)])) };
  if (!Object.keys(types).length) console.warn(`⚠ 型の字のファイルが無い（${typesFile}）→ ?・S は外せない（型は全部 "-"）`);
  for (const [k, v] of Object.entries(read)) if (!v.why?.trim()) throw new Error(`型の字のファイルの read #${k} に理由（why）が無い（理由の無い決めは残さない）`);
  for (const [k, v] of Object.entries(read)) { const p = fixedNoteProblem(v); if (p) throw new Error(`型の字のファイルの read #${k}: ${p}`); }
  for (const [k, v] of Object.entries(read)) if ((v.accept !== undefined || v.kb !== undefined || v.pair !== undefined) && !ownerAcceptOf(v)) throw new Error(`型の字のファイルの read #${k} の正解の上書きは accept（符号の配列）と kb（KB の id 頭8字・決めが2つ以上は「,」でつなぐ）の両方が要る`);
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い（見張りの表は公開キーでは読めない）");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key, { auth: { persistSession: false } });
  const untilNext = new Date(Date.parse(jstStart(until)) + 86_400_000).toISOString();
  const { data, error } = await fetchAllRowsResult<RealmissRow>((f, t) => sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, conv_status, verdict, verdict_detail, brain_reply_mode, brain_action, scene_key, draft_last, staff_texts, staff_aix")
    .gte("customer_turn_at", jstStart(since)).lt("customer_turn_at", untilNext).not("verdict", "is", null).order("id").range(f, t) as unknown as PromiseLike<{ data: RealmissRow[] | null; error: { message: string } | null }>, { label: "line_watch_turns" });
  if (error) throw new Error(error.message);
  const allRows = data ?? [];
  // 本番の一致の物差し（物差しの直し2つを on）
  process.env.REPLY_MATCH_AIX_BY_TEXT = "on"; process.env.REPLY_MATCH_LATER_AIX = "on"; process.env.REPLY_MATCH_AIX_BY_TEXT_KINDS ??= "off"; process.env.REPLY_MATCH_AIX_SAME_TEXT ??= "off"; /* 2026-12-24 W1 午後: 2本を既定 all にした（毎日の物差し）。この台本の数え方は前のまま（env で on にした時だけ数える）＝揃えるかは持ち主の決め */
  const isTest = (c: string) => isTestConversation(c) || isNoLineTestConversation(c);
  // 2027-01-01 作業員W2（#2225）: 竹内さんの番（見張りの id → 書き手の決め方）。テストの会話は数えない。
  //   ふだんの窓は見張りの札だけ（messages は読まない）。--writer=takeuchi は札の無い番を messages で引く（1番1回・limit 3・writer-labels と同じ窓と sure の決め）
  const tkHow = new Map<number, string>();
  let writerStopped = "";
  if (writerMode) {
    const t0 = Date.now(), readSecs = Math.max(30, Number(arg("max-read-secs", "420")) || 420);
    const lookups = new Map<number, StaffSendIn[] | null>();
    for (const r of allRows) {
      if (isTest(r.conversation_id) || watchLabelOf(r.verdict_detail)) continue;
      if (Date.now() - t0 > readSecs * 1000) { writerStopped = `時間の枠 ${readSecs}秒`; break; }
      const w = writerSendWindowOf(r);
      if (!w) continue;
      const { data: ms, error: me } = await sb.from("messages").select("id, created_at, staff_writer, staff_writer_confidence").eq("conversation_id", w.conv).eq("sender", "staff")
        .gte("created_at", w.from).lte("created_at", w.to).order("created_at").limit(3);
      if (me) { lookups.set(r.id, null); writerStopped = `読みの誤り: ${me.message.slice(0, 80)}`; break; }
      lookups.set(r.id, (ms ?? []) as StaffSendIn[]);
    }
    const howN: Record<string, number> = {};
    for (const r of allRows) {
      if (isTest(r.conversation_id)) continue;
      const w = watchWriterOf(r.verdict_detail, lookups.has(r.id) ? lookups.get(r.id) : undefined);
      howN[`${w.writer}:${w.how}`] = (howN[`${w.writer}:${w.how}`] ?? 0) + 1;
      if (w.writer === "takeuchi") tkHow.set(r.id, w.how);
    }
    console.log(`■ 書き手（--writer=takeuchi）: 竹内さんの番 ${tkHow.size}・messages を読んだ ${lookups.size}回・${Math.round((Date.now() - t0) / 1000)}秒${writerStopped ? `・途中で止めた（${writerStopped}）` : ""}`);
    console.log(`  内訳: ${Object.entries(howN).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k} ${v}`).join("・")}`);
    if (writerStopped && flag("apply")) throw new Error(`messages を読み切れていない（${writerStopped}）＝竹内さんの番が欠けた窓は書かない（--apply を止めた）`);
  } else for (const r of allRows) if (!isTest(r.conversation_id) && watchLabelOf(r.verdict_detail) === "takeuchi") tkHow.set(r.id, "watch");
  const rows = writerMode ? allRows.filter((r) => tkHow.has(r.id)) : allRows;
  // messages で竹内さんと決めた番は、札（書き手:竹内さん）と meta.writer が竹内さんになるように印を立てる
  const cls = new Map<number, TurnClassLite>(rows.map((r) => { const c = classifyTurn(r as unknown as WatchTurn, isTest) as TurnClassLite; return [r.id, tkHow.get(r.id) === "msg" ? { ...c, writerTakeuchi: true } : c]; }));
  const scope = rows.filter((r) => !cls.get(r.id)!.skip);
  const missRows = scope.filter((r) => cls.get(r.id)!.cause);
  const missSkips: string[] = [], missOut: Array<{ spec: TableSpec; meta: TableMeta }> = [];
  // 型M（スタッフの AIX が2時間後）: 12/23 統括役「入れる」（まとまりの送信で作る・目で読んで外す番は read に理由）。--no-m で前の決め（外す）に戻す
  const typeOf = (id: number) => types[String(id)] ?? "-";
  const optsOf = (id: number) => ({ includeM: !flag("no-m"), drop: read[String(id)]?.decision === "drop" ? read[String(id)].why : null, tags: extraTags[String(id)] ?? [], owner: ownerAcceptOf(read[String(id)]), fixed: fixedMarkOf(read[String(id)]) });
  const skipById = new Map<number, string>(); // #2225: 番ごとの外した訳（竹内さんの番の行き先に使う）
  for (const r of missRows) {
    const o = missSpecOf(r, cls.get(r.id)!, typeOf(r.id), windowKey, optsOf(r.id));
    if ("skip" in o) { missSkips.push(o.skip); skipById.set(r.id, o.skip); } else missOut.push(o);
  }
  // 2026-12-24 W2（統括役 12/24・決め 470df100）: 合っていた番でも read の決めが AI の道を外す番は「決めで外れ」（OWNER_FLIP_TAG）。守りの候補からは外す。
  //   決めの道が AI の道を含む番（同じ符号）は今まで通り合っていた番（守りの候補のまま・外した理由にも数えない）
  const flipIds = new Set<number>();
  for (const r of scope.filter((x) => !cls.get(x.id)!.cause && ownerAcceptOf(read[String(x.id)]))) {
    const o = missSpecOf(r, cls.get(r.id)!, typeOf(r.id), windowKey, optsOf(r.id));
    if ("spec" in o) { missOut.push(o); flipIds.add(r.id); }
  }
  if (flipIds.size) console.log(`  決めで外れ（見張りでは合っていた番）: ${[...flipIds].map((id) => `#${id}`).join("・")}`);
  // 型M と ? の番で、目で読んだ決め（read）がまだ無い物（理由の無い外し・読まずに入れた番を残さない）
  const unreadM = missRows.filter((r) => ["M", "?"].includes(typeOf(r.id)) && !read[String(r.id)] && "spec" in missSpecOf(r, cls.get(r.id)!, typeOf(r.id) === "?" ? "-" : typeOf(r.id), windowKey, { includeM: true }));
  if (unreadM.length) console.warn(`⚠ 型M・? で問題になる番のうち、目で読んだ決め（read）がまだ無い: ${unreadM.map((r) => `#${r.id}（型${typeOf(r.id)}）`).join("・")}`);
  const guardSkips: string[] = [], guardCands: Array<{ spec: TableSpec; meta: TableMeta; conv: string; at: string; scene: string; code: string }> = [];
  for (const r of scope.filter((x) => !cls.get(x.id)!.cause && !flipIds.has(x.id))) {
    const o = guardSpecOf(r, cls.get(r.id)!, windowKey);
    if ("skip" in o) { guardSkips.push(o.skip); skipById.set(r.id, o.skip); } else guardCands.push({ ...o, conv: r.conversation_id, at: o.spec.at, scene: o.meta.scene, code: o.spec.accept[0] });
  }
  // ④ もう試験にある番
  const { readSpec, readProblems, buildProblem, SPEC_FILE, PROBLEMS_FILE } = await import("./brain-exam-add");
  const spec = readSpec();
  const specById = new Map(spec.map((s) => [s.id, s as unknown as Record<string, unknown>]));
  const isMine = (s: Record<string, unknown> | undefined) => !!s && s.addedBy === "W2 realmiss-table-build" && s.source === TABLE_SOURCE;
  const rowsById = new Map(rows.map((r) => [r.id, r]));
  type Item = { spec: TableSpec; meta: TableMeta; reuse: string | null; mine: boolean };
  // もう試験にある問題の id を当てる（外れ→守りの順・同じ id は1つの番だけ・この作りの問題は同じ見張りの番に当てる）
  const ordered = [...missOut, ...pickGuards(guardCands, guardCands.length)];
  const asgItems = ordered.map((o, idx) => { const r = rowsById.get(o.meta.watchId)!; return { idx, watchId: r.id, conv: r.conversation_id, ats: [r.customer_turn_at, r.customer_last_at ?? r.customer_turn_at] }; });
  // 2027-01-02 作業員W1（#2256 の子・統括役の決め #2254「使い回しも切れの一致を見るように直す」・KB f1083025）: 使い回しの関所。
  //   候補ごとに ①切れの一致（W2 の exam-time-shift.timeShiftOf）②資料の読み（pickSipRowsAsOfDesc と同じ決まり＝本番のその時点の写しに読みがあるのに今の写しに無い）を見る。
  //   他の作りの問題で合わない物は使い回さずに新しく作る側へ（訳を数えて出す）・自分の問題は数えるだけ（作り直しても同じ写し＝毎回 id が変わるだけ）。
  //   資料の表（sent_image_properties）は候補の会話と切れごとに1回だけ軽く読む（時刻と読みの有無だけ・中身は読まない）。読めない時は資料の読みを見ない（通す・数える）
  const reuseEvents: ReuseEvent[] = [];
  // 表のファイルの今の窓（関所③を入れるかの窓の印・下の薄い場面と晩の重さでも使う）
  const prevTable = existsSync(TABLE_FILE) ? (JSON.parse(readFileSync(TABLE_FILE, "utf8")) as { windows?: Record<string, TableWindowLite> }) : {};
  // 2027-01-02 作業員W1（#2254 の関所③・統括役 01/02「これから作る窓だけ・今ある2つの窓は作り直さない」）: 新しい窓と③を入れて作った窓（印 reuseGold）だけ断る・今ある窓は見るだけ
  const goldGate = reuseCheckOn() && reuseGoldGateOf({ on: reuseGoldOn(), prevWindow: prevTable.windows?.[windowKey] });
  let refuse: ((it: (typeof asgItems)[number], s: { id: string; conv: string; at: string }, own: boolean) => string | null) | undefined;
  if (reuseCheckOn()) {
    const copyById = new Map(readProblems().map((p) => { const q = p as unknown as { id?: string; at?: unknown; staffDelayMin?: unknown; ledger?: unknown }; return [String(q.id ?? ""), q] as const; }));
    const specTyped = new Map(spec.map((x) => [x.id, x]));
    const sipByKey = new Map<string, SipProdRowLite[] | null>(), sipById = new Map<string, SipProdRowLite[] | null>();
    for (const id of reuseCandidateIdsOf(asgItems, spec, (x) => isMine(specById.get(x.id)))) {
      const c = specTyped.get(id); if (!c) continue;
      const k = `${c.conv}|${c.at}`;
      if (!sipByKey.has(k)) {
        const { data, error } = await sb.from("sent_image_properties").select("created_at, source, facts_read_at, image_url, fsrc:facts->>src, fmodel:facts->>model").eq("conversation_id", c.conv).lte("created_at", c.at).order("created_at", { ascending: false }).limit(REUSE_SIP_READ);
        if (error) console.warn(`  ⚠ 使い回しの関所: 資料の表を読めない（${id}）: ${error.message}＝資料の読みは見ない`);
        sipByKey.set(k, error ? null : ((data ?? []) as unknown as Array<{ created_at: string; source: string | null; facts_read_at: string | null; image_url: string | null; fsrc: string | null; fmodel: string | null }>).map((r) => ({ created_at: r.created_at, source: r.source, facts_read_at: r.facts_read_at, image_url: r.image_url, has_facts: !!(r.fsrc || r.fmodel) })));
      }
      sipById.set(id, sipByKey.get(k) ?? null);
    }
    refuse = (it, s, own) => {
      const r = rowsById.get(it.watchId)!, copy = copyById.get(s.id) ?? null, copyGold = copyGoldAtOf(copy);
      const cut = reuseCutCheckOf({ existingAt: s.at, row: r, copyGoldAt: copyGold });
      const sip = reuseSipCheckOf({ copy, prodRows: sipById.get(s.id) ?? null, at: s.at, goldAt: copyGold ?? rowGoldAtOf(r) });
      // ③ この作りの問題（別の番の物も）は ⑤ で今の決まりに正解を揃え直す＝見ない。番の狙いの道は表の read の決めの正解か、スタッフの道
      const meta = ordered[it.idx].meta;
      const gold = reuseGoldCheckOf({ own: own || isMine(specById.get(s.id)), spec: specTyped.get(s.id) ?? null, intended: reuseIntendedOf(meta) });
      const v = reuseVerdictOf({ own, cut, sip, gold, goldGate });
      reuseEvents.push({ index: it.idx, id: s.id, own, whys: v.whys, refused: !!v.refuse, cutKind: cut.kind, sipProdHas: sip.prodHas, gold: { kind: gold.kind, decided: gold.decided, gate: goldGate, turnKind: meta.kind } });
      return v.refuse;
    };
  }
  const asg = assignExisting(asgItems, spec, (s) => isMine(specById.get(s.id)), undefined, { refuse });
  const allItems: Item[] = ordered.map((o, i) => ({ spec: o.spec, meta: o.meta, reuse: asg[i]?.id ?? null, mine: !!asg[i]?.mine }));
  // 2027-01-01 統括役（#1428 ②）: --roll の守りの数は外れの問題の候補と同じ（--guards が無い時・少なくとも 5）。手で決める窓は今まで通り 100
  //   2027-01-01 作業員W2（#2225 問1 ア）: 竹内さんの窓の守りは --guards が無ければ 60
  const guardsN = guardsArg || (writerMode ? TAKEUCHI_WINDOW_CAP : rw ? Math.max(missOut.length, 5) : 100);
  // 薄い場面を先に（表のほかの窓の行の少ない場面から1つずつ回す・場面の中は今の順のまま）
  const thin = (xs: Item[], cap: number, kind: "miss" | "guard") => { const r = capByThinScene(xs.map((it) => ({ scene: it.meta.scene, it })), cap, tableSceneCountsOf(prevTable.windows, kind, windowKey)); return { kept: r.kept.map((x) => x.it), held: r.held.map((x) => x.it) }; };
  // 守りは場面ごとに回した順に全部並べ、作れた番が guardsN になるまで使う（申込の門などで作れない番の代わりを次から取る）。
  //   前に作った守り（この作りの id）を先に使う＝決まりを直して作り直しても守りの顔ぶれが動かない
  const guardOrderAll = allItems.filter((x) => x.meta.kind === "guard");
  const guardRest = guardOrderAll.filter((x) => !x.mine);
  const guardOrder = [...guardOrderAll.filter((x) => x.mine), ...(writerMode ? thin(guardRest, guardRest.length, "guard").kept : guardRest)];
  const guardsPicked = guardOrder.slice(0, guardsN);
  // 2027-01-01 作業員W2（#2225 問1 ア）: 竹内さんの窓の外れは、1晩に新しく作るのが --cap まで（前に作った問題は数えない・薄い場面を先に）。上限の外は held（次の晩へ）
  const missAll = allItems.filter((x) => x.meta.kind === "miss");
  const missCapped = writerMode ? thin(missAll.filter((x) => !x.mine), tkCap, "miss") : { kept: missAll, held: [] as Item[] };
  const missKept = writerMode ? [...missAll.filter((x) => x.mine), ...missCapped.kept] : missAll;
  const heldIds = new Set(missCapped.held.map((x) => x.meta.watchId));
  console.log(`■ 見張りの番 ${rows.length}（${since}〜${until} JST）・数える番 ${scope.length}・外れ ${missRows.length}・合っていた番 ${scope.length - missRows.length}`);
  const fixedIn = missOut.filter((o) => o.meta.fixed);
  console.log(`  外れ → 問題の候補 ${missOut.length}（うち直し済み ${fixedIn.length}${fixedIn.length ? `: ${fixedIn.map((o) => `#${o.meta.watchId}`).join("・")}` : ""}）・外した ${missSkips.length}: ${tallyReasons(missSkips).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
  console.log(`  守り → 候補 ${guardCands.length}（外した ${guardSkips.length}: ${tallyReasons(guardSkips).map(([k, v]) => `${k} ${v}`).join("・")}）→ 選んだ ${guardsPicked.length}（場面 ${new Set(guardsPicked.map((g) => g.meta.scene)).size}）`);
  if (writerMode) console.log(`  竹内さんの窓: 外れの問題 ${missKept.length}（前に作った ${missKept.length - missCapped.kept.length}・今夜新しく ${missCapped.kept.length}／上限 ${tkCap}）・上限で次の晩へ ${heldIds.size}・守り ${guardsPicked.length}／上限 ${guardsN}・守りに選ばなかった合っていた番 ${Math.max(0, guardCands.length - guardsPicked.length)}`);
  const items: Item[] = [...missKept, ...(flag("apply") ? guardOrder : guardsPicked)];
  const reusedAll = items.filter((x) => x.reuse);
  const reused = [...reusedAll.filter((x) => x.meta.kind === "miss"), ...reusedAll.filter((x) => x.meta.kind === "guard" && guardsPicked.includes(x))];
  if (reuseCheckOn()) for (const l of reuseTallyLines(tallyReuse(reuseEvents, asg))) console.log(l);
  console.log(`  もう試験にある番 ${reused.length}（外れ ${reused.filter((x) => x.meta.kind === "miss").length}・守り ${reused.filter((x) => x.meta.kind === "guard").length}）＝今の id を使う: ${reused.map((x) => x.reuse).join(",") || "なし"}`);
  // 2027-01-02 作業員W1（#2254 の C2・統括役 01/02「足す時の関所として OK」）: 新しく作る竹内さんの返信の番は、竹内さんの文を試験の読みで読んだ道が正解を通すか。
  //   通らない番は作らない（⑤ で飛ばす・訳は作れなかった訳と竹内さんの番の行き先に残る）。下見でも同じ番を出す（文は符号に読むだけ・出さない）
  const textSkip = new Map<number, string>();
  if (addTextCheckOn()) {
    const kinds: Record<string, number> = {}, mism: Array<{ watch: number; read: string | null; accept: readonly string[] }> = [];
    for (const x of items.filter((i) => !i.reuse)) {
      const r = rowsById.get(x.meta.watchId);
      if (!r) continue;
      const c = addTextCheckOf({ writer: x.meta.writer, staffCodes: x.meta.staffCodes, ownerKb: x.meta.ownerKb ?? null, spec: x.spec, row: r });
      kinds[c.kind] = (kinds[c.kind] ?? 0) + 1;
      if (c.kind === "mismatch" && c.why) { textSkip.set(x.meta.watchId, c.why); mism.push({ watch: x.meta.watchId, read: c.read, accept: x.spec.accept }); }
    }
    console.log(addTextTallyLine(kinds, mism));
  }
  const textSkipShort = new Map<number, string>([...textSkip.keys()].map((k): [number, string] => [k, ADD_TEXT_SKIP]));
  const byPair = new Map<string, number>(); for (const x of items.filter((i) => i.meta.kind === "miss")) { const k = x.spec.tags.find((t) => t.startsWith("外れ:")) ?? "?"; byPair.set(k, (byPair.get(k) ?? 0) + 1); }
  console.log(`  外れの道の組: ${[...byPair].map(([k, v]) => `${k} ${v}`).join("・")}`);
  // --trace=<見張りの id,…>: その番が表でどうなったか（外れ・守り・外した理由・符号）
  for (const id of arg("trace").split(",").map(Number).filter(Boolean)) {
    const r = rowsById.get(id), c = cls.get(id);
    if (!r || !c) { console.log(`  trace #${id}: 窓に無い`); continue; }
    const o = c.cause || flipIds.has(id) ? missSpecOf(r, c, typeOf(id), windowKey, optsOf(id)) : guardSpecOf(r, c, windowKey);
    const kind = c.skip ? `数えない（${c.skip}）` : c.cause ? `外れ（型${types[String(id)] ?? "-"}）` : flipIds.has(id) ? `決めで外れ（見張りでは合っていた番・型${types[String(id)] ?? "-"}）` : "合っていた番";
    console.log(`  trace #${id}: ${kind} → ${"skip" in o ? `外す: ${o.skip}` : `正解=${o.spec.accept.join("|")}${o.spec.mustNot.length ? ` 言ってはいけない=${o.spec.mustNot.join("|")}` : ""}${o.meta.burstMoved ? "（まとまりで道が動いた）" : ""}`}`);
  }
  // 2026-12-23 W2: 決めで正解を上書きする番（read の accept・kb）が表でどうなったか（表の窓の ownerOutcome に残す＝表に行が無い番も試験が3つの置き場を確かめられる）
  const ownerOutcome: Record<string, string> = Object.fromEntries(Object.entries(read).filter(([, v]) => !!ownerAcceptOf(v)).map(([k]) => { const id = Number(k), r = rowsById.get(id), c = cls.get(id); return [k, ownerOutcomeOf(c, r && c && (c.cause || flipIds.has(id)) && !c.skip ? missSpecOf(r, c, typeOf(id), windowKey, optsOf(id)) : null)]; }));
  // 2026-12-24 W2（統括役 12/24）: 直し済みの印の番が表でどうなったか（表に行が無い番も理由を残す・形は ownerOutcome と同じ）
  const fixedOutcome: Record<string, string> = Object.fromEntries(Object.entries(read).filter(([, v]) => !!fixedMarkOf(v)).map(([k]) => { const id = Number(k), r = rowsById.get(id), c = cls.get(id); return [k, `${fixedMarkOf(read[k])!.fix}・${ownerOutcomeOf(c, r && c && (c.cause || flipIds.has(id)) && !c.skip ? missSpecOf(r, c, typeOf(id), windowKey, optsOf(id)) : null)}`]; }));
  if (Object.keys(fixedOutcome).length) console.log(`  直し済みの印の番（${FIXED_TAG}）: ${Object.entries(fixedOutcome).map(([k, v]) => `#${k} ${v}`).join("・")}`);
  if (Object.keys(ownerOutcome).length) console.log(`  決めで正解を上書きする番: ${Object.entries(ownerOutcome).map(([k, v]) => `#${k} ${v}`).join("・")}`);
  if (flag("show")) {
    // 1番ずつの符号（本文・名前・会話 id は出さない）
    for (const x of items.filter((i) => i.meta.kind === "miss" || guardsPicked.includes(i))) {
      console.log(`  ${x.meta.kind === "miss" ? "外れ" : "守り"} #${x.meta.watchId} 型${x.meta.missType} ${x.meta.scene} 正解=${x.spec.accept.join("|")}${x.spec.mustNot.length ? ` 言ってはいけない=${x.spec.mustNot.join("|")}` : ""}${x.reuse ? ` 今の id=${x.reuse}` : ""}${x.meta.staffOnlyAix ? " スタッフだけ:AIX" : ""}`);
    }
  }
  // 2027-01-01 作業員W2（#2225）: 竹内さんの番1つずつの行き先（下見は作る予定の形・--apply は作った後の形で表の窓の takeuchi に残す）
  const tkRecOf = (miss: ReadonlySet<number>, guard: ReadonlySet<number>, buildSkip: ReadonlyMap<number, string>) => takeuchiWindowRecOf(rows.filter((r) => tkHow.has(r.id)).map((r) => ({
    id: r.id, scene: r.scene_key || "場面なし", how: tkHow.get(r.id)!,
    outcome: takeuchiOutcomeOf({ clsSkip: cls.get(r.id)!.skip, missSkip: skipById.get(r.id), buildSkip: buildSkip.get(r.id), kind: miss.has(r.id) ? "miss" : guard.has(r.id) ? "guard" : null, held: heldIds.has(r.id) }),
  })));
  const tkLine = (rec: ReturnType<typeof tkRecOf>) => {
    const t = new Map<string, number>();
    for (const oc of Object.values(rec.rows)) { const k = oc.startsWith("skip:") ? "訳付きの外し" : oc; t.set(k, (t.get(k) ?? 0) + 1); }
    const skips = tallyReasons(Object.values(rec.rows).filter((o) => o.startsWith("skip:")).map((o) => o.slice(5)));
    const done = (t.get("problem") ?? 0) + (t.get("guard") ?? 0) + (t.get("訳付きの外し") ?? 0);
    return `竹内さんの番 ${rec.turns}: 問題 ${t.get("problem") ?? 0}・守り ${t.get("guard") ?? 0}・訳付きの外し ${t.get("訳付きの外し") ?? 0}（${skips.slice(0, 6).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}）・上限で次の晩へ ${t.get("held") ?? 0}・守りに選ばなかった ${t.get("unpicked") ?? 0}＝分けた ${rec.turns ? Math.round((done / rec.turns) * 1000) / 10 : 0}%`;
  };
  if (tkHow.size) console.log(`  ${tkLine(tkRecOf(new Set(missKept.map((x) => x.meta.watchId)), new Set(guardsPicked.map((x) => x.meta.watchId)), textSkipShort))}（下見＝作る予定の形）`);
  if (writerMode) {
    // 晩の上限の中で、減らさない外れと足した問題（減らさない）の回がどれだけ重くなるか・今夜新しく作る問題の初めの晩の見込み。
    //   2027-01-01 W2（#2225・統括役 01/01 18時台 ア「外れも場面ごとに回す・直した印と新しく足した外れは先に流す」）: 減らさないのは 直した印の外れ＋この窓の外れ（初めの晩は
    //   まだ流れていない新しい外れ）だけ。ほかの外れ（回す外れ）と守りは残りの額で場面ごとに回る＝越えるかは減らさない分だけで見る
    //   上限・比・足した問題の額は一番新しい晩の組み方のファイル（<exam-cache>/realmiss-candidates/<日>-plan.json の caps.main・onRatio・est.byPart.added）＝係が本当に使った数。
    //   無ければ realmiss-table-run の既定（$10・2組・比 1.3・足した問題 $0）
    const { PLAN_UNIT, PLAN_ON_RATIO_DEFAULT, groupCapsOf, stageWhyOf } = await import("./lib/realmiss-plan");
    const { examCacheRoot } = await import("./lib/llm-cassette");
    const lastPlan = latestNightPlanOf(join(examCacheRoot(), "realmiss-candidates"));
    const ratio = lastPlan?.ratio ?? PLAN_ON_RATIO_DEFAULT;
    const caps = { main: lastPlan?.mainCap ?? groupCapsOf(10, 2, ratio).main };
    const addedUsd = lastPlan?.addedUsd ?? 0;
    const specAll = new Map(spec.map((s) => [s.id, s as unknown as { accept?: string[]; mustNot?: string[] }]));
    type RowLite = { id?: string; kind?: string; ai?: string[]; staff?: string[]; tags?: string[] };
    const otherMiss = Object.entries(prevTable.windows ?? {}).filter(([k]) => k !== windowKey).flatMap(([, w]) => ((w?.rows ?? []) as ReadonlyArray<RowLite>).filter((r) => r.kind === "miss"));
    const draftOf = (s: { accept?: string[]; mustNot?: string[] } | undefined, ai?: string[] | null, staff?: string[] | null) => stageWhyOf({ accept: s?.accept ?? [], mustNot: s?.mustNot ?? [] }, { ai: ai ?? null, staff: staff ?? null }).draft;
    const otherDraft = otherMiss.filter((r) => draftOf(specAll.get(String(r.id)), r.ai, r.staff)).length;
    const winDraft = missKept.filter((x) => draftOf(x.spec, x.meta.aiCodes, x.meta.staffCodes)).length;
    const otherFixed = otherMiss.filter((r) => (r.tags ?? []).includes(FIXED_TAG));
    const otherFixedDraft = otherFixed.filter((r) => draftOf(specAll.get(String(r.id)), r.ai, r.staff)).length;
    const before = missNightLoadOf({ misses: otherMiss.length, draft: otherDraft, unit: PLAN_UNIT, mainCapUsd: caps.main - addedUsd });
    const first = missNightLoadOf({ misses: otherFixed.length + missKept.length, draft: otherFixedDraft + winDraft, unit: PLAN_UNIT, mainCapUsd: caps.main - addedUsd });
    const fresh = [...missCapped.kept, ...guardsPicked.filter((x) => !x.mine)].filter((x) => !x.reuse);
    const freshDraft = fresh.filter((x) => draftOf(x.spec, x.meta.aiCodes, x.meta.staffCodes)).length;
    const freshUsd = missNightLoadOf({ misses: fresh.length, draft: freshDraft, unit: PLAN_UNIT, mainCapUsd: caps.main }).usd * (1 + ratio);
    console.log(`  晩の重さ（${lastPlan ? `${lastPlan.night} の組み方` : "組み方のファイルなし＝既定 $10"}・main の組の上限 ${caps.main.toFixed(2)}・足した問題 ${addedUsd.toFixed(2)}・比 ${ratio}）: 外れの回（減らさない）は今 ${otherMiss.length}問 ${before.usd.toFixed(2)}（回す外れ ${otherMiss.length - otherFixed.length}・直した印 ${otherFixed.length}） → 減らさない外れ（直した印 ${otherFixed.length}＋この窓の新しい外れ ${missKept.length}） ${first.usd.toFixed(2)}${first.over ? `＝上限を越える（回す外れと守りは 0・--cap を下げる）` : `（回す外れと守りに回せる額 ${first.roomUsd.toFixed(2)}）`}`);
    console.log(`  今夜新しく作る問題 ${fresh.length}（外れ ${missCapped.kept.filter((x) => !x.reuse).length}・守り ${fresh.length - missCapped.kept.filter((x) => !x.reuse).length}・下書きまで ${freshDraft}）＝写しを作る数・初めの晩の見込み 2組で $${freshUsd.toFixed(2)}`);
  }
  if (!flag("apply")) { console.log("\n（--apply で問題を作って spec.json に足す。今は書かない・--show で1番ずつの符号）"); return; }

  // ⑤ 問題を作って足す
  const { ensureLedger, nextIdNumber, withSpec, writeLedger } = await import("./lib/exam-id-ledger");
  const { examCacheRoot } = await import("./lib/llm-cassette");
  const { publishProblems, sharedProblemsEnabled } = await import("./lib/exam-problems-store");
  const probs = readProblems();
  let n = nextIdNumber(spec, (() => { try { return ensureLedger(examCacheRoot(), process.cwd(), spec); } catch { return null; } })()) - 1;
  const built: Array<Record<string, unknown>> = [], buildSkips: string[] = [], added: Item[] = [];
  const buildSkipById = new Map<number, string>(); // #2225: 作れなかった番の訳（竹内さんの番の行き先）
  const addedAt = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  let guardsKept = 0;
  const updated: string[] = [];
  const probIdx = new Map(probs.map((p, i) => [String((p as unknown as { id?: string }).id ?? ""), i]));
  for (const it of items) {
    if (it.meta.kind === "guard" && guardsKept >= guardsN) { (it as Item & { dropped?: boolean }).dropped = true; continue; }
    if (it.reuse) {
      // この作りが前に作った問題は、今の決まり（まとまり・挨拶・同じ窓の約束・型M・札）で正解と札を揃える（id はそのまま・会話の写しは作り直さない）
      if (it.mine) {
        const cur = specById.get(it.reuse)!;
        const want = keepAckSetGold(cur, { type: it.spec.type, accept: it.spec.accept, mustNot: it.spec.mustNot, why: it.spec.why, tags: it.spec.tags, watch: it.spec.watch }); // 2027-01-02 統括役（#2307）: 決めにそろえた正解（札 決め:2d0f33cf）は元に戻さない
        if ((Object.keys(want) as Array<keyof typeof want>).some((k) => JSON.stringify(cur[k]) !== JSON.stringify(want[k]))) {
          Object.assign(cur, want);
          const pi = probIdx.get(it.reuse); if (pi !== undefined) Object.assign(probs[pi] as unknown as Record<string, unknown>, want);
          updated.push(it.reuse);
        }
      }
      if (it.meta.kind === "guard") guardsKept++;
      continue;
    }
    // C2: 竹内さんの文が正解を通らない番は作らない（守りなら次の守りを使う＝guardsKept を増やさない）
    const tw = textSkip.get(it.meta.watchId);
    if (tw) { buildSkips.push(ADD_TEXT_SKIP); buildSkipById.set(it.meta.watchId, ADD_TEXT_SKIP); console.log(`  飛ばした #${it.meta.watchId}（${it.meta.kind}）: ${tw}`); continue; }
    const r = rowsById.get(it.meta.watchId)!;
    const s = { ...it.spec, id: `q${String(n + 1).padStart(3, "0")}`, addedAt };
    const b = await buildProblem(s as never);
    if (typeof b === "string") { buildSkips.push(b.startsWith("申込の門") ? "申込の門" : b.slice(0, 40)); buildSkipById.set(r.id, b.startsWith("申込の門") ? "申込の門" : b.slice(0, 40)); console.log(`  飛ばした #${r.id}（${it.meta.kind}）: ${b}`); continue; }
    const { data: conv } = await sb.from("conversations").select("customer_name").eq("id", r.conversation_id).maybeSingle();
    const raw = String((conv as { customer_name?: string | null } | null)?.customer_name ?? "");
    const names = [raw, ...raw.split(/[\s　]+/), ...addressNamesOf((Array.isArray(r.staff_texts) ? r.staff_texts : []).map((x) => (typeof x === "string" ? x : String((x as { text?: unknown })?.text ?? ""))))];
    const pii = problemPiiLeft(b as never, names);
    if (pii) { buildSkips.push(`個人の値が残った（${pii}）`); buildSkipById.set(r.id, "個人の値が残った"); console.log(`  飛ばした #${r.id}（${it.meta.kind}）: 伏せた後に個人の値が残った（${pii}）`); continue; }
    const settled = settleNewProblem(s as unknown as Record<string, unknown>, b as unknown as Record<string, unknown>); // 2027-01-02 統括役（#2307）: 約束の返信は済み・お客様はお礼だけの番は、約束の言い直しを正解にしない（2d0f33cf・d9dbb756・4caa9324）
    if (settled) console.log(`  正解をそろえた: ${s.id} ${settled}`);
    n++; spec.push(s as never); probs.push(b); built.push(b as unknown as Record<string, unknown>); added.push({ ...it, reuse: null, spec: s as TableSpec });
    if (it.meta.kind === "guard") guardsKept++;
    (it as Item & { id?: string }).id = s.id;
    console.log(`  足した: ${s.id} [${s.type}] #${r.id} 正解=${s.accept.join("|")}${s.mustNot.length ? ` 言ってはいけない=${s.mustNot.join("|")}` : ""}`);
  }
  // 表のファイル（本文・名前・会話 id は入れない＝見張りの id・場面・型・符号・札だけ）
  const table = items.filter((it) => !(it as Item & { dropped?: boolean }).dropped).map((it) => ({ id: (it as Item & { id?: string }).id ?? it.reuse, kind: it.meta.kind, watch: it.meta.watchId, scene: it.meta.scene, type: it.meta.missType, ai: it.meta.aiCodes, staff: it.meta.staffCodes, writer: it.meta.writer, reused: !!it.reuse, tags: it.spec.tags, ...(it.meta.staffOnlyAix ? { staffOnlyAix: true } : {}), ...(it.meta.burstMoved ? { burstMoved: true } : {}), ...(it.meta.ownerKb ? { ownerAccept: it.meta.ownerAccept, ownerKb: it.meta.ownerKb, ...(it.meta.ownerPair ? { ownerPair: it.meta.ownerPair } : {}) } : {}), ...(it.meta.fixed ? { fixed: it.meta.fixed } : {}) })).filter((x): x is typeof x & { id: string } => !!x.id);
  // この作りが前にこの窓で作った問題のうち、今の決まりで表から外れた物は spec・problems から除く（id は控えに残る＝使い直さない）
  const keepIds = new Set(table.map((x) => x.id));
  const winTags = new Set([tableTag("miss", windowKey), tableTag("guard", windowKey)]);
  const removed = spec.filter((s) => isMine(s as unknown as Record<string, unknown>) && ((s as unknown as { tags?: string[] }).tags ?? []).some((t) => winTags.has(t)) && !keepIds.has(s.id)).map((s) => s.id);
  if (removed.length) {
    const rm = new Set(removed);
    spec.splice(0, spec.length, ...spec.filter((s) => !rm.has(s.id)));
    probs.splice(0, probs.length, ...probs.filter((p) => !rm.has(String((p as unknown as { id?: string }).id ?? ""))));
    console.log(`  表から外れた前の問題を除いた: ${removed.join(",")}`);
  }
  // 2026-12-24 W2（#1622）: 表は自動で作る（正解はスタッフの実際の一手）＝試す決めの欄の門は通さない。欄の無い新しい問題の数だけ出す（付けは scripts/exam-problem-decisions.ts --apply・費用0）
  if (added.length) console.log(`  試す決めの欄の無い新しい問題 ${added.length}（表は門を通さない・付けは scripts/exam-problem-decisions.ts --apply）`);
  if (updated.length) console.log(`  前に作った問題の正解・札を今の決まりに揃えた: ${updated.join(",")}`);
  writeFileSync(SPEC_FILE, JSON.stringify(spec, null, 1));
  try { writeLedger(examCacheRoot(), withSpec(ensureLedger(examCacheRoot(), process.cwd(), spec), spec)); } catch { /* 控えを書けなくても足す */ }
  writeFileSync(PROBLEMS_FILE, JSON.stringify(probs, null, 1));
  const toPublish = [...built, ...updated.map((id) => probs[probIdx.get(id) ?? -1]).filter(Boolean).map((p) => p as unknown as Record<string, unknown>)];
  if (sharedProblemsEnabled() && toPublish.length) { try { console.log(`共有の置き場に ${publishProblems(toPublish)}問を置いた`); } catch (e) { console.warn("共有の置き場に置けない:", String(e)); } }
  const prev = existsSync(TABLE_FILE) ? (JSON.parse(readFileSync(TABLE_FILE, "utf8")) as { windows?: Record<string, unknown> }) : {};
  // #2225: 作った後の竹内さんの番の行き先（表に入った外れ・守り・作れなかった訳・上限で次の晩へ・選ばなかった）
  const tkRec = tkRecOf(new Set(table.filter((x) => x.kind === "miss").map((x) => x.watch)), new Set(table.filter((x) => x.kind === "guard").map((x) => x.watch)), buildSkipById);
  if (tkRec.turns) console.log(`  ${tkLine(tkRec)}`);
  const out = {
    note: "本物の外れの表（KB a42e7458）。毎晩 main と『作った直しを全部 on』をこの id に当てる（scripts/realmiss-table-run.ts）。作り方は scripts/realmiss-table-build.ts・決まりは scripts/lib/realmiss-table.ts",
    windows: { ...(prev.windows ?? {}), [windowKey]: { since, until, builtAt: new Date().toISOString(), counts: { watchTurns: rows.length, scope: scope.length, misses: missRows.length, missProblems: table.filter((x) => x.kind === "miss").length, missFixed: table.filter((x) => x.kind === "miss" && "fixed" in x).length, guards: table.filter((x) => x.kind === "guard").length, reused: table.filter((x) => x.reused).length, missSkips: Object.fromEntries(tallyReasons(missSkips)), buildSkips: Object.fromEntries(tallyReasons(buildSkips)) }, ...(Object.keys(ownerOutcome).length ? { ownerOutcome } : {}), ...(Object.keys(fixedOutcome).length ? { fixedOutcome } : {}), ...(tkRec.turns ? { takeuchi: tkRec } : {}), ...(goldGate ? { [REUSE_GOLD_WINDOW_FLAG]: true } : {}), rows: table } },
  };
  writeFileSync(TABLE_FILE, JSON.stringify(out, null, 1) + "\n");
  console.log(`\n足した ${added.length}・使った今の id ${table.filter((x) => x.reused).length}・作れなかった ${buildSkips.length}（${tallyReasons(buildSkips).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}）`);
  console.log(`表: 外れ ${table.filter((x) => x.kind === "miss").length}・守り ${table.filter((x) => x.kind === "guard").length} → ${TABLE_FILE}`);
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
