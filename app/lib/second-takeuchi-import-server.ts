// app/lib/second-takeuchi-import-server.ts — 第2の竹内 ①記録（takeuchi_records）と③問いの予想（takeuchi_predictions）を元の表から読んで書く
//   （手元の台本 scripts/second-takeuchi-import.ts と毎日の cron /api/cron/second-takeuchi-import が同じ物を使う・LLM なし・費用 0）
//
// 2026-12-24 作業員W1（竹内さんの決め KB 20a19fea・6241d4b1・台帳 #1613／#1624・統括役の決め 12/24 15:42「毎日の取り込みは JST 03:50・記憶は手元の台本から」）:
//   1行の作り方・伏せ方・二重の外し方は app/lib/second-takeuchi-records.ts（純関数）。ここは読む・書くだけ。
//   書くのは write の時だけ（台本の既定は dry＝数えるだけ）。記録は origin_ref で重ねない（ignoreDuplicates＝一度入った行は書き換えない）。
//   既に表にある行への二重の印（also_in）と、元の決めの退役（retired_at）だけは後から書き足す。
//   スイッチ（名簿 switch-stage・どちらも記録だけ＝既定 all・=off で止まる）: SECOND_TAKEUCHI_IMPORT（①の取り込み）・SECOND_TAKEUCHI_PREDICT（③の問いの予想）
//   返す物は数だけ（文は返さない）。peek は手元の台本の目読み用（伏せた文・cron は使わない）
//   12/24 夜 W1（#1635・種類ごとの「元の数＝入った数」・app/lib/second-takeuchi-coverage.ts）: coverage=true で、作った行の origin_ref が表にあるか・印が行き先の行にあるかを数える。
//     元ごとの行き先（作った・印・入れない）を bySource に数え、読んだ数との和を identity に出す。
//     数えを作って見つけた抜け2つも直した（表ができる前＝本番の行はまだ無い）:
//       ①既に表にある行（ignoreDuplicates で書き換えない）に、窓の中で当てた印が入らなかった（毎日の窓は3日重なる＝同じ行を作り直すたび印が落ちる）→ 書いた後に足す（marks-existing）
//       ②書き方の手本（takeuchi_compose_examples）を送信の時刻（sent_at）で窓に入れていた＝週1の作り直し（月曜）で入る4日より前の送信の手本は毎日の窓に入らない → 作った時刻（built_at）で入れる
import type { SupabaseClient } from "@supabase/supabase-js";
import { readRowsUpTo } from "./read-all-rows";
import { stagedOn } from "./switch-stage";
import { isTestConversation, TEST_CONVERSATIONS_IN } from "./test-conversations";
import { isOwnerDecisionKb } from "./owner-pointers";
import { st2CoverageOf, st2IdentityOf, st2MarkPrefixOf, type St2Coverage, type St2Identity, type St2SourceTally, type St2TableRow, type St2UnknownWriter } from "./second-takeuchi-coverage";
import {
  ownerTextNames, convNameTokens, kbRecord, pointerRecord, pointerKeepPlan, answerRecord, memoryRecord, sendRecord, editedDraftRecord, exemplarMerge, applyMerges,
  customerTurnBefore, isTakeuchiSend, watchSentText, watchSentTimes, questionPrediction, isUuid,
  type St2Built, type St2Kind, type St2Merge, type St2Record, type St2Prediction, type KbRowIn, type KbStateIn, type PointerRowIn, type QuestionRowIn, type MemoryFileIn,
  type MsgIn, type AixUseIn, type WatchTurnIn, type ThoughtLinkLite,
} from "./second-takeuchi-records";
import { pressGroupsOf } from "./takeuchi-press-once";
import { thoughtsWithKbHeir } from "./kb-heir-server";
import type { ThoughtKbHeirStat } from "./kb-heir";

/** ①の取り込み（記録だけ・既定 all・=off で止まる） */
export const secondTakeuchiImportOn = (env: Record<string, string | undefined> = process.env) => stagedOn("SECOND_TAKEUCHI_IMPORT", env, { kind: "all" });
/** ③の問いの予想の埋めと採点（記録だけ・既定 all・=off で止まる） */
export const secondTakeuchiPredictOn = (env: Record<string, string | undefined> = process.env) => stagedOn("SECOND_TAKEUCHI_PREDICT", env, { kind: "all" });
/**
 * 帳面の写し（source=kb）の合流先が作られない時に、帳面の行を指示として残す（記録だけ・既定 all・=off で今まで通り＝行き先なし）。
 *   2026-12-24 夜 W1（#1635 の found_gap・統括役の答え (b)）: 合流先の決めが P2/P3 で作られず、帳面の写し4行（#607・#705〜707）も一緒に落ちていた
 */
export const secondTakeuchiPointerKeepOn = (env: Record<string, string | undefined> = process.env) => stagedOn("SECOND_TAKEUCHI_POINTER_KEEP", env, { kind: "all" });
/**
 * 押した AIX の1回＝1行（記録だけ・既定 all・=off で今まで通り＝通ごとに1行）。
 *   2026-12-25 作業員W2（台帳 #1682 の決め2・統括役「今ある欄の中で、1回の押しを1行にする・古い行は消さない・新しい列は作らない・読み手の関所はそのまま」）:
 *   AIX の送信の2通目以降（AIX の記録に当たらない aix_unknown）は、同じ押しの行の also_in に msg:<id> で入れる（線は takeuchi-press-once.pressGroupsOf＝読み手の関所と同じ）
 */
export const secondTakeuchiPressOnceOn = (env: Record<string, string | undefined> = process.env) => stagedOn("SECOND_TAKEUCHI_PRESS_ONCE", env, { kind: "all" });

export type St2Source = "kb" | "op" | "oq" | "msg" | "turn" | "ex" | "mem";
export const ST2_SOURCES: readonly St2Source[] = ["kb", "op", "oq", "msg", "turn", "ex", "mem"];
export type St2ImportOpts = {
  sinceIso: string;
  untilIso?: string | null;
  sources?: ReadonlyArray<St2Source>;
  write: boolean;
  /** 記憶のファイル（手元の台本だけが渡す） */
  memory?: ReadonlyArray<MemoryFileIn>;
  budgetMs?: number;
  /** 手元の目読み: 種類ごとに伏せた文を n 行ずつ返す（cron は渡さない） */
  peek?: number;
  /** 種類ごとの「元の数＝入った数」を数える（作った行・印を表で引く。write の時は書いた後に数える） */
  coverage?: boolean;
};
export type St2Peek = { kind: St2Kind; ref8: string; quote: string; context: string | null };
export type St2ImportReport = {
  ok: boolean; dry: boolean; since: string; until: string | null;
  read: Record<string, number>;
  built: Partial<Record<St2Kind, number>>;
  skipped: Record<string, number>;
  /** 元ごとの行き先（作った・印・入れない）。読んだ数との和は identity */
  bySource: Record<string, St2SourceTally>;
  identity?: Record<string, St2Identity>;
  /** kept＝帳面の写しを指示として残した数・keptRetired＝合流先ができて退役した、前に残した帳面の行（12/24 夜 W1 (b)） */
  /** pressOnce＝押した AIX の2通目以降を同じ押しの行の also_in に入れた数（12/25 W2 #1682 決め2・前の版の回には無い） */
  merges: { built: number; applied: number; unresolved: number; existingUpdated: number; missing: number; marksAdded: number; kept?: number; keptRetired?: number; pressOnce?: number };
  written: number; already: number; retiredMarked: number;
  timeBudgetHit: boolean; errors: string[]; ms: number;
  peeks?: St2Peek[];
  coverage?: St2Coverage;
};

type Res<T> = { data: T[] | null; error: { message: string } | null };
// 頁ごとの読み（range）は並びの列が同じ行の間で頁の境が揺れる＝2つ目の並びに主キーを付ける（12/24 W1）
async function readAll<T>(label: string, mk: (from: number, to: number) => PromiseLike<Res<T>>, max = 100_000): Promise<T[]> {
  const r = await readRowsUpTo<T>((a, b) => mk(a, b), max, true);
  if (r.error) throw new Error(`${label}: ${r.error.message}`);
  return r.data;
}
const chunks = <T>(xs: ReadonlyArray<T>, n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out; };
const MSG_COLS = "id, conversation_id, sender, text, created_at, is_aix_generated, line_message_id, staff_writer, staff_writer_confidence";
const KB_COLS = "id, title, context, tags, priority, is_current, created_at, updated_at, retired_at, retired_reason";
type Conv = { id: string; customer_name: string | null; call_name: string | null };

/** 名前の名簿と会話の表（全部の会話・534行ほど・テストの会話は名簿に入れない） */
async function loadPeople(sb: SupabaseClient): Promise<{ convOf: Map<string, Conv>; names: string[] }> {
  const convs = await readAll<Conv>("conversations", (a, b) => sb.from("conversations").select("id, customer_name, call_name").order("id").range(a, b));
  return { convOf: new Map(convs.map((c) => [c.id, c])), names: ownerTextNames(convs.filter((c) => !isTestConversation(c.id))) };
}

export async function importSecondTakeuchi(sb: SupabaseClient, o: St2ImportOpts): Promise<St2ImportReport> {
  const t0 = Date.now();
  const budget = o.budgetMs ?? 10 * 60_000;
  const since = new Date(o.sinceIso).toISOString();
  const until = o.untilIso ? new Date(o.untilIso).toISOString() : null;
  const untilQ = until ?? new Date(Date.now() + 60_000).toISOString();
  const want = new Set<St2Source>(o.sources?.length ? o.sources : ST2_SOURCES);
  const rep: St2ImportReport = {
    ok: true, dry: !o.write, since, until, read: {}, built: {}, skipped: {}, bySource: {}, merges: { built: 0, applied: 0, unresolved: 0, existingUpdated: 0, missing: 0, marksAdded: 0 },
    written: 0, already: 0, retiredMarked: 0, timeBudgetHit: false, errors: [], ms: 0,
  };
  const records: St2Record[] = [];
  const merges: St2Merge[] = [];
  /** 窓の中で入れなかった元（msg:<id> → 「msg:apply_docs」等）＝印の行き先なしの理由 */
  const skippedRefs = new Map<string, string>();
  const tally = (src: St2Source) => (rep.bySource[src] ??= { built: 0, merged: 0, skipped: 0 });
  const skip = (src: St2Source, why: string, ref?: string) => {
    const k = `${src}:${why}`;
    rep.skipped[k] = (rep.skipped[k] ?? 0) + 1;
    tally(src).skipped++;
    if (ref) skippedRefs.set(ref, k);
  };
  const take = (src: St2Source, b: St2Built, ref?: string) => {
    if (b.record) { records.push(b.record); rep.built[b.record.kind] = (rep.built[b.record.kind] ?? 0) + 1; tally(src).built++; }
    else if (b.merge) { merges.push(b.merge); rep.merges.built++; tally(src).merged++; }
    else if (b.skip) skip(src, b.skip, ref);
  };
  const over = () => { if (Date.now() - t0 > budget) { rep.timeBudgetHit = true; return true; } return false; };
  const step = async (label: string, fn: () => Promise<void>) => {
    if (over()) return;
    try { await fn(); } catch (e) { rep.ok = false; rep.errors.push(`${label}: ${e instanceof Error ? e.message : String(e)}`); }
  };

  const { convOf, names } = await loadPeople(sb);
  rep.read.conversations = convOf.size;
  const retiredKb: KbRowIn[] = [];

  // ── 言葉: 竹内さんの決め（設計知見）
  if (want.has("kb")) await step("kb", async () => {
    const rows = await readAll<KbRowIn>("system_design_thinking", (a, b) => sb.from("system_design_thinking").select(KB_COLS).gte("created_at", since).lt("created_at", untilQ).order("created_at").order("id").range(a, b));
    // 2026-12-24 夜 W1（#1635 (a) の続き）: 窓の前に作って窓の中で段を上げた決め（P2→P1・週の見張りの直し）も入れる。作った日で読むだけだと --all まで入らない。
    //   表に既にある行は書き換えない（ignoreDuplicates）＝読むのは竹内さんの決めの印の P0/P1 の現行だけ
    const promoted = (await readAll<KbRowIn>("system_design_thinking(updated)", (a, b) => sb.from("system_design_thinking").select(KB_COLS).lt("created_at", since).gte("updated_at", since).lt("updated_at", untilQ).eq("is_current", true).lte("priority", 1).order("updated_at").order("id").range(a, b)))
      .filter((r) => isOwnerDecisionKb(r));
    rep.read.kb = rows.length + promoted.length; // 読んだ数＝行き先の和（identity）に段を上げた決めも入れる
    if (promoted.length) rep.read.kb_promoted = promoted.length;
    for (const r of [...rows, ...promoted]) take("kb", kbRecord(r, names), `kb:${r.id}`);
    // 窓の前に入って窓の中で退役した決め（表の行の retired_at を後から書く）
    const ret = await readAll<KbRowIn>("system_design_thinking(retired)", (a, b) => sb.from("system_design_thinking").select(KB_COLS).eq("is_current", false).gte("retired_at", since).order("retired_at").order("id").range(a, b));
    rep.read.kb_retired = ret.length;
    retiredKb.push(...ret);
  });
  // ── 言葉: 指摘の帳面（8字の kb_ids を表の uuid に引き直す）
  if (want.has("op")) await step("op", async () => {
    const rows = await readAll<PointerRowIn>("owner_pointers", (a, b) => sb.from("owner_pointers").select("id, said_at, quote, areas, kb_ids, source, source_ref, created_at").gte("created_at", since).lt("created_at", untilQ).order("id").range(a, b));
    rep.read.op = rows.length;
    let resolve: (id8: string) => string | null = () => null;
    if (rows.some((r) => (r.kb_ids ?? []).length)) {
      const ids = await readAll<{ id: string }>("system_design_thinking(ids)", (a, b) => sb.from("system_design_thinking").select("id").order("id").range(a, b));
      const by8 = new Map<string, string | null>();
      for (const { id } of ids) { const k = id.slice(0, 8).toLowerCase(); by8.set(k, by8.has(k) ? null : id); }
      resolve = (id8) => by8.get(id8) ?? null;
    }
    const keep = secondTakeuchiPointerKeepOn();
    for (const r of rows) take("op", pointerRecord(r, names, resolve, { keep }));
  });
  // ── 言葉: 竹内さんの答え（★ 数え方は isOwnerAnswered）
  if (want.has("oq")) await step("oq", async () => {
    const rows = await readAll<QuestionRowIn>("owner_questions", (a, b) => sb.from("owner_questions").select("id, topic, question, recommended, status, answer, answered_at, kb_id, created_at").eq("status", "answered").gte("answered_at", since).lt("answered_at", untilQ).order("answered_at").order("id").range(a, b));
    rep.read.oq = rows.length;
    for (const r of rows) take("oq", answerRecord(r, names));
  });
  // ── 言葉: 記憶のファイル（手元の台本だけ）
  if (want.has("mem") && o.memory?.length) {
    rep.read.mem = o.memory.length;
    for (const f of o.memory) take("mem", memoryRecord(f, names));
  }

  // ── 行動: 竹内さんの送信（AIX でない文・押した AIX）
  const sendsByConv = new Map<string, MsgIn[]>();
  if (want.has("msg") || want.has("turn")) await step("msg", async () => {
    const sends = (await readAll<MsgIn>("messages(takeuchi)", (a, b) => sb.from("messages").select(MSG_COLS).eq("staff_writer", "takeuchi").eq("staff_writer_confidence", "sure").neq("sender", "customer")
      .gte("created_at", since).lt("created_at", untilQ).order("created_at").order("id").range(a, b))).filter((m) => isTakeuchiSend(m) && !isTestConversation(m.conversation_id));
    rep.read.msg = sends.length;
    for (const m of sends) { const l = sendsByConv.get(m.conversation_id) ?? []; l.push(m); sendsByConv.set(m.conversation_id, l); }
  });
  const pressOnce = secondTakeuchiPressOnceOn();
  if (want.has("msg")) await step("msg:build", async () => {
    for (const convs of chunks([...sendsByConv.keys()], 25)) {
      if (over()) break;
      const mine = convs.flatMap((c) => sendsByConv.get(c) ?? []);
      const tMin = new Date(Math.min(...mine.map((m) => Date.parse(m.created_at))) - 3 * 86_400_000).toISOString();
      const tMax = new Date(Math.max(...mine.map((m) => Date.parse(m.created_at))) + 60_000).toISOString();
      const around = await readAll<MsgIn>("messages(around)", (a, b) => sb.from("messages").select("id, conversation_id, sender, text, created_at").in("conversation_id", convs).gte("created_at", tMin).lte("created_at", tMax).order("created_at").order("id").range(a, b));
      const allOf = new Map<string, MsgIn[]>();
      for (const m of around) { const l = allOf.get(m.conversation_id) ?? []; l.push(m); allOf.set(m.conversation_id, l); }
      // AIX の記録: line_message_id で引く・引けない AIX の送信は同じ会話の送信の15分前〜2分後の記録で引く（conductor-turn-vectors-server と同じ線）
      const aixSends = mine.filter((m) => m.is_aix_generated);
      const lineIds = aixSends.map((m) => m.line_message_id).filter((x): x is string => !!x);
      const byLine = new Map<string, AixUseIn>();
      // 12/24 W1: 1,000行切れの関所（supabase-limit-guard）に合わせて頁の読みに（200件の id で1,000行を超える事は無いが、黙って切れない形にそろえる）
      for (const ids of chunks(lineIds, 200)) {
        const rows = await readAll<AixUseIn>("aix_usage_logs", (a, b) => sb.from("aix_usage_logs").select("id, aix_type, check_pattern, line_message_id").in("line_message_id", ids).order("id").range(a, b));
        for (const r of rows) if (r.line_message_id) byLine.set(r.line_message_id, r);
      }
      const needTime = aixSends.filter((m) => !(m.line_message_id && byLine.has(m.line_message_id)));
      let nearRows: Array<AixUseIn & { conversation_id: string; created_at: string }> = [];
      if (needTime.length) {
        const a0 = new Date(Math.min(...needTime.map((m) => Date.parse(m.created_at))) - 15 * 60_000).toISOString();
        const a1 = new Date(Math.max(...needTime.map((m) => Date.parse(m.created_at))) + 2 * 60_000).toISOString();
        nearRows = await readAll<AixUseIn & { conversation_id: string; created_at: string }>("aix_usage_logs(time)", (a, b) => sb.from("aix_usage_logs").select("id, aix_type, check_pattern, line_message_id, conversation_id, created_at").in("conversation_id", [...new Set(needTime.map((m) => m.conversation_id))]).gte("created_at", a0).lte("created_at", a1).order("created_at").order("id").range(a, b));
      }
      const usedAix = new Set<string>();
      const aixOf = (m: MsgIn): AixUseIn | null => {
        if (!m.is_aix_generated) return null;
        const hit = m.line_message_id ? byLine.get(m.line_message_id) : undefined;
        if (hit && !usedAix.has(hit.id)) { usedAix.add(hit.id); return hit; }
        const t = Date.parse(m.created_at);
        const near = nearRows.filter((r) => r.conversation_id === m.conversation_id && !usedAix.has(r.id) && Date.parse(r.created_at) >= t - 15 * 60_000 && Date.parse(r.created_at) <= t + 2 * 60_000)
          .sort((x, y) => Math.abs(Date.parse(x.created_at) - t) - Math.abs(Date.parse(y.created_at) - t))[0];
        if (near) { usedAix.add(near.id); return near; }
        return null;
      };
      for (const c of convs) {
        const s = sendsByConv.get(c) ?? [];
        const tokens = convNameTokens(convOf.get(c), s.map((m) => m.text));
        const all = allOf.get(c) ?? [];
        const built = s.map((m) => ({ ref: `msg:${m.id}`, b: sendRecord({ m, aix: aixOf(m), customerTurn: customerTurnBefore(all, m.id), tokens, names }) }));
        // 2026-12-25 作業員W2（#1682 決め2）: 1回の押し＝1行。この会話の押した AIX の行に読み手の関所と同じ線を当て、続きの通（2通目以降の aix_unknown）は
        //   行を作らず、同じ押しの行（種類つき aix:<id>・無ければ続きの最初の aix_unknown）の also_in に msg:<id>（印の数え merged・元の数＝入った数は変わらない）
        //   窓の端（since より前の通は読まない）をまたぐ種類なしの押しは、窓の中の後ろの通が新しい行になり得る＝読み手の dedupe が落とす（本番で種類つきの行から10分より離れた種類なしの通は 2,151 のうち1・12/25）
        if (pressOnce) {
          const press = built.filter((x) => x.b.record?.kind === "pressed_aix");
          const g = pressGroupsOf(press.map((x) => x.b.record!));
          press.forEach((x, i) => {
            const k = g[i].into;
            if (k == null) return;
            x.b = { merge: { into: press[k].b.record!.origin_ref, also: x.ref } };
            rep.merges.pressOnce = (rep.merges.pressOnce ?? 0) + 1;
          });
        }
        for (const x of built) take("msg", x.b, x.ref);
      }
    }
  });
  // ── 行動: 直した下書き（見張りの番）
  if (want.has("turn")) await step("turn", async () => {
    type Row = Omit<WatchTurnIn, "verdict_detail"> & { staff_writer: string | null };
    const rows = await readAll<Row>("line_watch_turns", (a, b) => sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at, draft_first, staff_texts, staff_first_at, scene_key, staff_writer:verdict_detail->>staff_writer")
      .eq("verdict_detail->>staff_writer", "takeuchi").gte("customer_turn_at", since).lt("customer_turn_at", untilQ).order("customer_turn_at").order("id").range(a, b));
    rep.read.turn = rows.length;
    for (const r of rows) {
      const sends = sendsByConv.get(r.conversation_id) ?? [];
      const times = watchSentTimes(r.staff_texts).map((x) => Date.parse(x));
      const also = sends.filter((m) => !m.is_aix_generated && times.some((t) => Math.abs(Date.parse(m.created_at) - t) <= 5_000)).map((m) => `msg:${m.id}`);
      const tokens = convNameTokens(convOf.get(r.conversation_id), [watchSentText(r.staff_texts)]);
      take("turn", editedDraftRecord({ ...r, verdict_detail: { staff_writer: r.staff_writer } }, { tokens, names, also }));
    }
  });
  // ── 手本の表（全部 messages／aix_usage_logs の写し＝二重の印だけ）
  //   窓に入れるのは表の行を作った時刻（tc は built_at・tx は updated_at・st2 は created_at）。tc を送信の時刻で入れると、週1の作り直しで入る古い送信の手本が毎日の窓に入らない（12/24 W1 ②）
  if (want.has("ex")) await step("ex", async () => {
    const tc = await readAll<{ message_id: string }>("takeuchi_compose_examples", (a, b) => sb.from("takeuchi_compose_examples").select("message_id").gte("built_at", since).lt("built_at", untilQ).order("built_at").order("message_id").range(a, b));
    const tx = await readAll<{ id: string; source_turn: string | null }>("takeuchi_exemplars", (a, b) => sb.from("takeuchi_exemplars").select("id, source_turn").gte("updated_at", since).lt("updated_at", untilQ).order("updated_at").order("id").range(a, b));
    const st = await readAll<{ id: number; src: string | null }>("second_takeuchi_examples", (a, b) => sb.from("second_takeuchi_examples").select("id, src").gte("created_at", since).lt("created_at", untilQ).order("created_at").order("id").range(a, b));
    rep.read.ex = tc.length + tx.length + st.length;
    const mark = (m: St2Merge | null) => { if (m) { merges.push(m); rep.merges.built++; tally("ex").merged++; } else skip("ex", "no_ref"); };
    for (const r of tc) mark(exemplarMerge("takeuchi_compose_examples", r.message_id, r.message_id));
    for (const r of tx) mark(exemplarMerge("takeuchi_exemplars", r.id, r.source_turn));
    for (const r of st) mark(exemplarMerge("second_takeuchi_examples", r.id, r.src));
  });

  const merged = applyMerges(records, merges);
  rep.merges.applied = merged.applied;
  rep.merges.unresolved = merged.unresolved.length;
  // 帳面の写し（fallback 付き）のうち、この回の中で合流した物（前の回に帳面の行として残した写しを退役する印）
  const fbResolved = new Set<string>(merges.filter((m) => m.fallback && !merged.unresolved.includes(m)).map((m) => m.also));
  // 2026-12-24 夜 W1（#1635 の found_gap・統括役の答え (b)・SECOND_TAKEUCHI_POINTER_KEEP）: 帳面の写しの合流先 kb:<id> が窓の中にも表にも無く、
  //   その決めが現行で取り込みの作らない段（P2/P3・印なし）なら、帳面の行を指示として残す（pointerKeepPlan）。表にあれば下の merge-existing が印を足す
  const withFb = merged.unresolved.filter((m) => m.fallback && m.into.startsWith("kb:"));
  if (withFb.length) await step("pointer-keep", async () => {
    const intos = [...new Set(withFb.map((m) => m.into))];
    const inTable = new Set<string>();
    for (const c of chunks(intos, 100)) {
      const rows = await readAll<{ id: number; origin_ref: string }>("takeuchi_records(keep)", (a, b) => sb.from("takeuchi_records").select("id, origin_ref").in("origin_ref", c).order("id").range(a, b));
      for (const r of rows) inTable.add(r.origin_ref);
    }
    const ids = intos.filter((x) => !inTable.has(x)).map((x) => x.slice(3)).filter(isUuid);
    const kb = new Map<string, KbStateIn | null>(ids.map((id) => [id, null]));
    for (const c of chunks(ids, 100)) {
      const rows = await readAll<KbStateIn>("system_design_thinking(keep)", (a, b) => sb.from("system_design_thinking").select("id, title, tags, priority, is_current").in("id", c).order("id").range(a, b));
      for (const r of rows) kb.set(r.id, r);
    }
    const plan = pointerKeepPlan({ unresolved: withFb, inTable, kb });
    const kept = new Set(plan.keep);
    for (const m of plan.keep) { const r = m.fallback as St2Record; merged.records.push(r); rep.built[r.kind] = (rep.built[r.kind] ?? 0) + 1; }
    merged.unresolved = merged.unresolved.filter((m) => !kept.has(m));
    rep.merges.kept = plan.keep.length;
    rep.merges.unresolved = merged.unresolved.length;
  });
  if (o.peek) {
    const per = new Map<St2Kind, number>();
    rep.peeks = merged.records.filter((r) => { const n = per.get(r.kind) ?? 0; if (n >= (o.peek as number)) return false; per.set(r.kind, n + 1); return true; })
      .map((r) => ({ kind: r.kind, ref8: r.origin_ref.slice(0, r.origin_ref.indexOf(":") + 9), quote: r.quote, context: r.context }));
  }

  if (o.write) {
    const inserted = new Set<string>();
    let wrote = false;
    await step("write", async () => {
      for (const c of chunks(merged.records, 200)) {
        const { data, error } = await sb.from("takeuchi_records").upsert(c, { onConflict: "origin_ref", ignoreDuplicates: true }).select("id, origin_ref");
        if (error) throw new Error(`takeuchi_records: ${error.message}`);
        for (const r of (data ?? []) as Array<{ origin_ref: string }>) inserted.add(r.origin_ref);
        rep.written += (data ?? []).length;
      }
      rep.already = merged.records.length - rep.written;
      wrote = true;
    });
    // 既に表にあった行（ignoreDuplicates＝書き換えない）に、窓の中で当てた印（op:・tc:・tx:・st2:）を足す（12/24 W1 ①・足すだけ・消さない）
    if (wrote) await step("marks-existing", async () => {
      const need = merged.records.filter((r) => !inserted.has(r.origin_ref) && r.also_in.some((a) => st2MarkPrefixOf(a)));
      for (const c of chunks(need, 100)) {
        const rows = await readAll<{ id: number; origin_ref: string; also_in: string[] | null }>("takeuchi_records(marks)", (a, b) => sb.from("takeuchi_records").select("id, origin_ref, also_in").in("origin_ref", c.map((r) => r.origin_ref)).order("id").range(a, b));
        const byRef = new Map(rows.map((r) => [r.origin_ref, r]));
        for (const r of c) {
          const row = byRef.get(r.origin_ref);
          if (!row) continue;
          const have = row.also_in ?? [];
          const add = r.also_in.filter((a) => st2MarkPrefixOf(a) && !have.includes(a));
          if (!add.length) continue;
          const u = await sb.from("takeuchi_records").update({ also_in: [...have, ...add] }).eq("id", row.id);
          if (u.error) throw new Error(`takeuchi_records(marks): ${u.error.message}`);
          rep.merges.marksAdded += add.length;
        }
      }
    });
    // 表にある行への二重の印（例: 窓の中で作られた手本が、窓の前に入った送信の写しだった）
    await step("merge-existing", async () => {
      for (const c of chunks(merged.unresolved, 100)) {
        const { data, error } = await sb.from("takeuchi_records").select("id, origin_ref, also_in").in("origin_ref", [...new Set(c.map((m) => m.into))]);
        if (error) throw new Error(`takeuchi_records(merge): ${error.message}`);
        const byRef = new Map(((data ?? []) as Array<{ id: number; origin_ref: string; also_in: string[] | null }>).map((r) => [r.origin_ref, r]));
        for (const m of c) {
          let row = byRef.get(m.into);
          if (!row && m.into.startsWith("msg:")) {
            // AIX の送信（aix:<uuid> の行が also_in に msg:<id> を持つ）。直した下書きの行（同じ msg: を持つ）には付けない（applyMerges と同じ線）
            const r2 = await sb.from("takeuchi_records").select("id, origin_ref, also_in").eq("kind", "pressed_aix").contains("also_in", [m.into]).limit(1);
            row = ((r2.data ?? []) as Array<{ id: number; origin_ref: string; also_in: string[] | null }>)[0];
          }
          if (!row) { rep.merges.missing++; continue; }
          if (m.fallback) fbResolved.add(m.also);
          const also = row.also_in ?? [];
          if (also.includes(m.also) || row.origin_ref === m.also) continue;
          const next = [...also, m.also];
          const u = await sb.from("takeuchi_records").update({ also_in: next }).eq("id", row.id);
          if (u.error) throw new Error(`takeuchi_records(also_in): ${u.error.message}`);
          row.also_in = next;
          rep.merges.existingUpdated++;
        }
      }
    });
    // 2026-12-24 夜 W1（#1635 (b)）: 前の回に帳面の行として残した写しは、合流先の決めの行ができたら退役（消さない・同じ決めを二重に数えない）
    if (fbResolved.size) await step("pointer-keep-retire", async () => {
      for (const c of chunks([...fbResolved], 100)) {
        const { data, error } = await sb.from("takeuchi_records").update({ retired_at: new Date().toISOString(), retired_reason: "合流先の決めの行ができた（帳面の写しは決めの行の also_in に）" })
          .in("origin_ref", c).eq("source_table", "owner_pointers").is("retired_at", null).select("id");
        if (error) throw new Error(`takeuchi_records(keep-retire): ${error.message}`);
        rep.merges.keptRetired = (rep.merges.keptRetired ?? 0) + (data ?? []).length;
      }
    });
    // 元の決めの退役（消さない・retired_at を書くだけ）
    await step("retire", async () => {
      for (const r of retiredKb) {
        const { data, error } = await sb.from("takeuchi_records").update({ retired_at: r.retired_at ?? r.updated_at ?? new Date().toISOString(), retired_reason: String(r.retired_reason ?? "").trim() || "退役（理由の記録なし）" })
          .eq("origin_ref", `kb:${r.id}`).is("retired_at", null).select("id");
        if (error) throw new Error(`takeuchi_records(retire): ${error.message}`);
        rep.retiredMarked += (data ?? []).length;
      }
    });
  }
  // 種類ごとの「元の数＝入った数」（#1635・書いた後に数える）。時間切れの後も数える（数え切れない回は identity と timeBudgetHit で分かる）
  if (o.coverage) {
    try {
      const refs = [...new Set([...merged.records.map((r) => r.origin_ref), ...merged.unresolved.map((m) => m.into)])];
      const table = new Map<string, St2TableRow>();
      for (const c of chunks(refs, 100)) {
        const rows = await readAll<St2TableRow & { id: number }>("takeuchi_records(coverage)", (a, b) => sb.from("takeuchi_records").select("id, origin_ref, kind, also_in").in("origin_ref", c).order("id").range(a, b));
        for (const r of rows) table.set(r.origin_ref, r);
      }
      // AIX の送信の写し（msg:<id>）の行き先は、also_in にそれを持つ押した AIX の行
      const needMsg = [...new Set(merged.unresolved.map((m) => m.into).filter((x) => x.startsWith("msg:") && !table.has(x)))];
      const pressedByMsg = new Map<string, St2TableRow>();
      for (const c of chunks(needMsg, 100)) {
        const rows = await readAll<St2TableRow & { id: number }>("takeuchi_records(coverage:aix)", (a, b) => sb.from("takeuchi_records").select("id, origin_ref, kind, also_in").eq("kind", "pressed_aix").overlaps("also_in", c).order("id").range(a, b));
        const wantMsg = new Set(c);
        for (const r of rows) for (const x of r.also_in ?? []) if (wantMsg.has(x) && !pressedByMsg.has(x)) pressedByMsg.set(x, r);
      }
      rep.coverage = st2CoverageOf({ records: merged.records, unresolved: merged.unresolved, table, pressedByMsg, skippedRefs });
    } catch (e) {
      rep.ok = false;
      rep.errors.push(`coverage: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  // 元ごとの読んだ数＝行き先の和（頼んだ元だけ＝turn だけの時の送信の読みは行き先を持たないので数えない・読めなかった元は read が無い＝出ない）
  rep.identity = st2IdentityOf(rep.read, rep.bySource, ST2_SOURCES.filter((s) => want.has(s)));
  rep.ms = Date.now() - t0;
  return rep;
}

/**
 * 書き手の分からない送信（#1635・30日・テストの会話を除く）: スタッフの送信のうち、竹内さん sure・従業員 sure でない物。
 *   第2の竹内に入らない竹内さんの送信かもしれない＝別に数える。数え（head）を4回・行は読まない
 */
export async function st2UnknownWriter(sb: SupabaseClient, nowMs = Date.now(), days = 30): Promise<St2UnknownWriter> {
  const since = new Date(nowMs - days * 86_400_000).toISOString();
  const base = () => sb.from("messages").select("id", { count: "exact", head: true }).eq("sender", "staff").gte("created_at", since).not("conversation_id", "in", TEST_CONVERSATIONS_IN);
  const count = async (label: string, f: (q: ReturnType<typeof base>) => ReturnType<typeof base>): Promise<number> => {
    const { count: c, error } = await f(base());
    if (error) throw new Error(`messages(${label}): ${error.message}`);
    return c ?? 0;
  };
  const staffSends = await count("staff", (q) => q);
  const takeuchiSure = await count("takeuchi", (q) => q.eq("staff_writer", "takeuchi").eq("staff_writer_confidence", "sure"));
  const employeeSure = await count("employee", (q) => q.eq("staff_writer", "employee").eq("staff_writer_confidence", "sure"));
  const unknownAix = await count("unknown_aix", (q) => q.is("staff_writer", null).eq("is_aix_generated", true)).catch(() => null);
  return { days, staffSends, takeuchiSure, employeeSure, unknown: Math.max(0, staffSends - takeuchiSure - employeeSure), unknownAix };
}

// ─── ③ 問いの予想 ─────────────────────────────────────────────────────────────────────────────

export type St2PredictReport = {
  ok: boolean; dry: boolean; questions: number; built: number; written: number; keptHumanVerdict: number; verdicts: Record<string, number>; missThoughtDropped: number; knownThoughts: number; errors: string[];
  /** 2027-01-02 作業員W1（#2235・統括役の頼み 3）: 考えの根拠の決め（kb_ids）を読む時に今の後継ぎへ読み替えた数（切れた＝後継ぎの無い退役だけが直す物）。読めなかった時は null と kbHeirError */
  kbHeir?: ThoughtKbHeirStat | null; kbHeirError?: string | null;
};
/**
 * 問いを作った時に書いたおすすめ・予想（owner_questions の recommended・ai_verdict）を③に1行ずつ。答えが来ていれば答えと当たり外れも。
 *   考えの id は表（takeuchi_thoughts）にある ax:／pr: だけを使う（表が空なら thought_ids も空）。人が後から付けた当たり外れ（verdict_by が rule: でない行）は書き換えない
 */
export async function importQuestionPredictions(sb: SupabaseClient, o: { sinceIso: string; write: boolean; names?: string[] }): Promise<St2PredictReport> {
  const rep: St2PredictReport = { ok: true, dry: !o.write, questions: 0, built: 0, written: 0, keptHumanVerdict: 0, verdicts: {}, missThoughtDropped: 0, knownThoughts: 0, errors: [] };
  try {
    const since = new Date(o.sinceIso).toISOString();
    const cols = "id, topic, question, recommended, status, answer, answered_at, kb_id, created_at, ai_verdict, owner_verdict";
    const [made, answered] = await Promise.all([
      readAll<QuestionRowIn>("owner_questions(created)", (a, b) => sb.from("owner_questions").select(cols).gte("created_at", since).order("created_at").order("id").range(a, b)),
      readAll<QuestionRowIn>("owner_questions(answered)", (a, b) => sb.from("owner_questions").select(cols).gte("answered_at", since).order("answered_at").order("id").range(a, b)),
    ]);
    const qs = [...new Map([...made, ...answered].map((q) => [q.id, q])).values()].filter((q) => q.status !== "obsolete");
    rep.questions = qs.length;
    // 2027-01-02 作業員W1（#1667 ②）: 外れを考えに結ぶため、id に加えて種類・名前・根拠の決め（kb_ids）も読む（46行ほど・文は読まない）
    const th = await readAll<ThoughtLinkLite>("takeuchi_thoughts", (a, b) => sb.from("takeuchi_thoughts").select("id, kind, name, kb_ids, status").neq("status", "retired").order("id").range(a, b));
    // 2027-01-02 作業員W1（#2235・統括役の頼み 3）: 根拠の決めがまとめ直しで退役していたら、読む時に今の後継ぎの id も持たせて結ぶ
    //   （元の id は残す・表には書かない・読めない時は元のまま・app/lib/kb-heir.ts）。新しい決めの id8 が欄にある外れも、古い決めを根拠に持つ考えへ渡れる
    const heir = await thoughtsWithKbHeir(sb, th);
    rep.kbHeir = heir.stat; rep.kbHeirError = heir.error;
    const known = new Set(th.map((r) => r.id));
    rep.knownThoughts = known.size;
    const axes = new Set([...known].filter((x) => x.startsWith("ax:")).map((x) => x.slice(3)));
    const principles = new Set([...known].filter((x) => x.startsWith("pr:")).map((x) => x.slice(3)));
    const names = o.names ?? (await loadPeople(sb)).names;
    const rows: St2Prediction[] = [];
    for (const q of qs) {
      const p = questionPrediction(q, { axes, principles, names, thoughts: heir.rows });
      if (!p) continue;
      if (p.miss_thought_id && !known.has(p.miss_thought_id)) { p.miss_thought_id = null; rep.missThoughtDropped++; }
      rows.push(p);
    }
    rep.built = rows.length;
    // 人が付けた当たり外れは残す（rule: の採点と owner_verdict からの採点だけ書き直す）
    type ExistingPred = { verdict: string | null; verdict_by: string | null; verdict_at: string | null; miss_layer: string | null; miss_thought_id: string | null; new_axis: string | null; note: string | null };
    const existing = new Map<string, ExistingPred>();
    for (const c of chunks(rows.map((r) => r.target_ref), 200)) {
      const { data, error } = await sb.from("takeuchi_predictions").select("target_ref, predicted_by, verdict, verdict_by, verdict_at, miss_layer, miss_thought_id, new_axis, note").eq("target_kind", "owner_question").in("target_ref", c);
      if (error) throw new Error(`takeuchi_predictions: ${error.message}`);
      for (const r of (data ?? []) as Array<ExistingPred & { target_ref: string; predicted_by: string }>) existing.set(`${r.target_ref}|${r.predicted_by}`, r);
    }
    // 全部の行に同じ列を持たせる（束の upsert は列の和で書く＝無い列が null になる）
    const out: St2Prediction[] = rows.map((p) => {
      const e = existing.get(`${p.target_ref}|${p.predicted_by}`);
      const human = !!e?.verdict && !!e.verdict_by && !/^(?:rule:|owner_verdict$)/.test(e.verdict_by);
      if (human && e) { rep.keptHumanVerdict++; return { ...p, verdict: e.verdict as St2Prediction["verdict"], verdict_by: e.verdict_by, verdict_at: e.verdict_at, miss_layer: e.miss_layer as St2Prediction["miss_layer"], miss_thought_id: e.miss_thought_id, new_axis: e.new_axis, note: e.note }; }
      return { ...p, new_axis: e?.new_axis ?? null, note: e?.note ?? p.note };
    });
    // 2026-12-31 統括役（#2177）: 任せた問い（verdict null・verdict_by owner_verdict）は採点待ちと分けて数える
    for (const p of out) { const k = p.verdict ?? (p.verdict_by === "owner_verdict" ? "任せた" : p.resolved_at ? "採点待ち" : "答え待ち"); rep.verdicts[k] = (rep.verdicts[k] ?? 0) + 1; }
    if (o.write) {
      for (const c of chunks(out, 200)) {
        const { data, error } = await sb.from("takeuchi_predictions").upsert(c, { onConflict: "target_kind,target_ref,predicted_by" }).select("id");
        if (error) throw new Error(`takeuchi_predictions(write): ${error.message}`);
        rep.written += (data ?? []).length;
      }
    }
  } catch (e) {
    rep.ok = false;
    rep.errors.push(e instanceof Error ? e.message : String(e));
  }
  return rep;
}

/**
 * ②考えの表の id と退役した行の id（2026-12-26 作業員W1・#1763 (d)＝種の数＝表に入った数の見張り）。お客様の番も仕事の進め方も全部読む（work の絞りを付けない＝数えるため）。
 *   読むのは id・status・retired_by だけ（考えの文は読まない）
 */
export async function st2ThoughtTableState(sb: SupabaseClient): Promise<{ ids: string[]; retired: string[] }> {
  const rows = await readAll<{ id: string; status: string | null; retired_by: string | null }>("takeuchi_thoughts(state)", (a, b) => sb.from("takeuchi_thoughts").select("id, status, retired_by").order("id").range(a, b));
  return { ids: rows.map((r) => r.id), retired: rows.filter((r) => r.status === "retired" || r.retired_by != null).map((r) => r.id) };
}
/** 記録の origin_ref → 表の id（②考えの根拠の記録を引く・台本の --thoughts が使う） */
export async function recordIdsByOrigin(sb: SupabaseClient, refs: ReadonlyArray<string>): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const c of chunks([...new Set(refs)], 100)) {
    const { data, error } = await sb.from("takeuchi_records").select("id, origin_ref").in("origin_ref", c);
    if (error) throw new Error(`takeuchi_records(ids): ${error.message}`);
    for (const r of (data ?? []) as Array<{ id: number; origin_ref: string }>) out.set(r.origin_ref, r.id);
  }
  return out;
}
/** 8字の id を表の uuid に（設計知見・問い）。2つに当たる物・無い物は入れない */
export async function fullIdsOf(sb: SupabaseClient, table: "system_design_thinking" | "owner_questions", id8s: ReadonlyArray<string>): Promise<Map<string, string>> {
  const want = new Set(id8s.map((x) => x.toLowerCase().slice(0, 8)));
  const ids = await readAll<{ id: string }>(`${table}(ids)`, (a, b) => sb.from(table).select("id").order("id").range(a, b));
  const by8 = new Map<string, string | null>();
  for (const { id } of ids) { const k = id.slice(0, 8).toLowerCase(); if (!want.has(k)) continue; by8.set(k, by8.has(k) ? null : id); }
  return new Map([...by8.entries()].filter((e): e is [string, string] => isUuid(e[1])));
}
