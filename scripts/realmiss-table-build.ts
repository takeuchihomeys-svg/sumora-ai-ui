// scripts/realmiss-table-build.ts — 本物の外れの表（見張りの外れの番と合っていた番）を試験の問題にする（LLM なし・DB は読むだけ・本番に書かない）
//
// 2026-12-23 W2（統括役の頼み・竹内さんの決め 12/23 KB a42e7458「試験の物差しは本物の外れの表1つ・毎晩 main と作った直しを全部 on を比べる」）:
//   ① 窓の中の line_watch_turns を、本番の一致の物差し（reply-match-daily.classifyTurn・物差しの直し REPLY_MATCH_AIX_BY_TEXT・REPLY_MATCH_LATER_AIX を on）で分ける
//   ② 外れの番 → 正解（accept＝スタッフの道・mustNot＝本番の AI の違う道）。外す: 申込以降・スタッフだけが知る事の手打ち・M・?・道だけでは見えない
//   ③ 合っていた番から守りの番を場面ごとに偏らないように選ぶ（accept＝スタッフの道・mustNot なし）
//   ④ もう試験にある番（同じ会話・10分以内）は今の id を使う（spec は書き換えない）
//      2027-01-02 W1（#2256 の子）: 使う前に切れの一致と資料の読みを見る（合わない他の作りの問題は使わずに新しく作る・scripts/lib/realmiss-reuse-check.ts・REALMISS_REUSE_CHECK=off で戻す）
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
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { classifyTurn, type WatchTurn } from "./lib/reply-match-daily";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { copyGoldAtOf, REUSE_SIP_READ, reuseCandidateIdsOf, reuseCheckOn, reuseCutCheckOf, reuseSipCheckOf, reuseTallyLines, reuseVerdictOf, rowGoldAtOf, tallyReuse, type ReuseEvent, type SipProdRowLite } from "./lib/realmiss-reuse-check";
import { isNoLineTestConversation, isTestConversation } from "../app/lib/test-conversations";
import { addressNamesOf } from "../app/lib/text-mask-names";
import { assignExisting, FIXED_TAG, fixedMarkOf, fixedNoteProblem, guardSpecOf, missSpecOf, ownerAcceptOf, ownerOutcomeOf, pickGuards, problemPiiLeft, rollWindowOf, TABLE_SOURCE, tableTag, tallyReasons, type RealmissRow, type TableMeta, type TableSpec, type TurnClassLite } from "./lib/realmiss-table";

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => args.includes(`--${k}`);
const jstStart = (day: string) => new Date(Date.parse(`${day}T00:00:00+09:00`)).toISOString();
const md = (day: string) => day.slice(5, 7) + day.slice(8, 10);
export const TABLE_FILE = "scripts/brain-exam/realmiss-table.json";

async function main() {
  // 2027-01-01 統括役（#1428 ②・#2182 ④・#2160）: --roll＝窓を前の窓の翌日〜判定がそろった日にずらす（決まりは realmiss-table.rollWindowOf・朝の束で回す）。
  //   足す窓が無い（日が足りない・表が空）時は何もせずに終わる＝終わりの番号 0（朝の束を止めない）
  if (flag("roll") && (arg("since") || arg("until"))) throw new Error("--roll と --since・--until は一緒に使わない（窓は前の窓から決める）");
  const rolled = flag("roll") ? rollWindowOf(existsSync(TABLE_FILE) ? (JSON.parse(readFileSync(TABLE_FILE, "utf8")) as { windows?: Record<string, { until?: unknown }> }).windows : null, new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)) : null;
  if (rolled && rolled.since === null) { console.log(`■ --roll: ${"why" in rolled ? rolled.why : ""}`); return; }
  const rw = rolled && rolled.since !== null && "until" in rolled ? rolled : null;
  const since = rw ? rw.since : arg("since", "2026-12-02"), until = rw ? rw.until : arg("until", "2026-12-19");
  if (rw) console.log(`■ --roll: 窓 ${since}〜${until}（前の窓の翌日〜判定がそろった日）`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new Error("--since・--until は YYYY-MM-DD（JST）");
  const windowKey = `${md(since)}-${md(until)}`;
  const guardsArg = Number(arg("guards", "")) || 0;
  const typesFile = arg("types", `scripts/brain-exam/realmiss-types-${windowKey}.json`);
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
  const rows = data ?? [];
  // 本番の一致の物差し（物差しの直し2つを on）
  process.env.REPLY_MATCH_AIX_BY_TEXT = "on"; process.env.REPLY_MATCH_LATER_AIX = "on"; process.env.REPLY_MATCH_AIX_BY_TEXT_KINDS ??= "off"; process.env.REPLY_MATCH_AIX_SAME_TEXT ??= "off"; /* 2026-12-24 W1 午後: 2本を既定 all にした（毎日の物差し）。この台本の数え方は前のまま（env で on にした時だけ数える）＝揃えるかは持ち主の決め */
  const isTest = (c: string) => isTestConversation(c) || isNoLineTestConversation(c);
  const cls = new Map<number, TurnClassLite>(rows.map((r) => [r.id, classifyTurn(r as unknown as WatchTurn, isTest) as TurnClassLite]));
  const scope = rows.filter((r) => !cls.get(r.id)!.skip);
  const missRows = scope.filter((r) => cls.get(r.id)!.cause);
  const missSkips: string[] = [], missOut: Array<{ spec: TableSpec; meta: TableMeta }> = [];
  // 型M（スタッフの AIX が2時間後）: 12/23 統括役「入れる」（まとまりの送信で作る・目で読んで外す番は read に理由）。--no-m で前の決め（外す）に戻す
  const typeOf = (id: number) => types[String(id)] ?? "-";
  const optsOf = (id: number) => ({ includeM: !flag("no-m"), drop: read[String(id)]?.decision === "drop" ? read[String(id)].why : null, tags: extraTags[String(id)] ?? [], owner: ownerAcceptOf(read[String(id)]), fixed: fixedMarkOf(read[String(id)]) });
  for (const r of missRows) {
    const o = missSpecOf(r, cls.get(r.id)!, typeOf(r.id), windowKey, optsOf(r.id));
    if ("skip" in o) missSkips.push(o.skip); else missOut.push(o);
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
    if ("skip" in o) guardSkips.push(o.skip); else guardCands.push({ ...o, conv: r.conversation_id, at: o.spec.at, scene: o.meta.scene, code: o.spec.accept[0] });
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
      const v = reuseVerdictOf({ own, cut, sip });
      reuseEvents.push({ index: it.idx, id: s.id, own, whys: v.whys, refused: !!v.refuse, cutKind: cut.kind, sipProdHas: sip.prodHas });
      return v.refuse;
    };
  }
  const asg = assignExisting(asgItems, spec, (s) => isMine(specById.get(s.id)), undefined, { refuse });
  const allItems: Item[] = ordered.map((o, i) => ({ spec: o.spec, meta: o.meta, reuse: asg[i]?.id ?? null, mine: !!asg[i]?.mine }));
  // 2027-01-01 統括役（#1428 ②）: --roll の守りの数は外れの問題の候補と同じ（--guards が無い時・少なくとも 5）。手で決める窓は今まで通り 100
  const guardsN = guardsArg || (rw ? Math.max(missOut.length, 5) : 100);
  // 守りは場面ごとに回した順に全部並べ、作れた番が guardsN になるまで使う（申込の門などで作れない番の代わりを次から取る）。
  //   前に作った守り（この作りの id）を先に使う＝決まりを直して作り直しても守りの顔ぶれが動かない
  const guardOrderAll = allItems.filter((x) => x.meta.kind === "guard");
  const guardOrder = [...guardOrderAll.filter((x) => x.mine), ...guardOrderAll.filter((x) => !x.mine)];
  const guardsPicked = guardOrder.slice(0, guardsN);
  console.log(`■ 見張りの番 ${rows.length}（${since}〜${until} JST）・数える番 ${scope.length}・外れ ${missRows.length}・合っていた番 ${scope.length - missRows.length}`);
  const fixedIn = missOut.filter((o) => o.meta.fixed);
  console.log(`  外れ → 問題の候補 ${missOut.length}（うち直し済み ${fixedIn.length}${fixedIn.length ? `: ${fixedIn.map((o) => `#${o.meta.watchId}`).join("・")}` : ""}）・外した ${missSkips.length}: ${tallyReasons(missSkips).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
  console.log(`  守り → 候補 ${guardCands.length}（外した ${guardSkips.length}: ${tallyReasons(guardSkips).map(([k, v]) => `${k} ${v}`).join("・")}）→ 選んだ ${guardsPicked.length}（場面 ${new Set(guardsPicked.map((g) => g.meta.scene)).size}）`);
  const items: Item[] = [...allItems.filter((x) => x.meta.kind === "miss"), ...(flag("apply") ? guardOrder : guardsPicked)];
  const reusedAll = items.filter((x) => x.reuse);
  const reused = [...reusedAll.filter((x) => x.meta.kind === "miss"), ...reusedAll.filter((x) => x.meta.kind === "guard" && guardsPicked.includes(x))];
  if (reuseCheckOn()) for (const l of reuseTallyLines(tallyReuse(reuseEvents, asg))) console.log(l);
  console.log(`  もう試験にある番 ${reused.length}（外れ ${reused.filter((x) => x.meta.kind === "miss").length}・守り ${reused.filter((x) => x.meta.kind === "guard").length}）＝今の id を使う: ${reused.map((x) => x.reuse).join(",") || "なし"}`);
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
  if (!flag("apply")) { console.log("\n（--apply で問題を作って spec.json に足す。今は書かない・--show で1番ずつの符号）"); return; }

  // ⑤ 問題を作って足す
  const { ensureLedger, nextIdNumber, withSpec, writeLedger } = await import("./lib/exam-id-ledger");
  const { examCacheRoot } = await import("./lib/llm-cassette");
  const { publishProblems, sharedProblemsEnabled } = await import("./lib/exam-problems-store");
  const probs = readProblems();
  let n = nextIdNumber(spec, (() => { try { return ensureLedger(examCacheRoot(), process.cwd(), spec); } catch { return null; } })()) - 1;
  const built: Array<Record<string, unknown>> = [], buildSkips: string[] = [], added: Item[] = [];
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
        const want = { type: it.spec.type, accept: it.spec.accept, mustNot: it.spec.mustNot, why: it.spec.why, tags: it.spec.tags, watch: it.spec.watch };
        if ((Object.keys(want) as Array<keyof typeof want>).some((k) => JSON.stringify(cur[k]) !== JSON.stringify(want[k]))) {
          Object.assign(cur, want);
          const pi = probIdx.get(it.reuse); if (pi !== undefined) Object.assign(probs[pi] as unknown as Record<string, unknown>, want);
          updated.push(it.reuse);
        }
      }
      if (it.meta.kind === "guard") guardsKept++;
      continue;
    }
    const r = rowsById.get(it.meta.watchId)!;
    const s = { ...it.spec, id: `q${String(n + 1).padStart(3, "0")}`, addedAt };
    const b = await buildProblem(s as never);
    if (typeof b === "string") { buildSkips.push(b.startsWith("申込の門") ? "申込の門" : b.slice(0, 40)); console.log(`  飛ばした #${r.id}（${it.meta.kind}）: ${b}`); continue; }
    const { data: conv } = await sb.from("conversations").select("customer_name").eq("id", r.conversation_id).maybeSingle();
    const raw = String((conv as { customer_name?: string | null } | null)?.customer_name ?? "");
    const names = [raw, ...raw.split(/[\s　]+/), ...addressNamesOf((Array.isArray(r.staff_texts) ? r.staff_texts : []).map((x) => (typeof x === "string" ? x : String((x as { text?: unknown })?.text ?? ""))))];
    const pii = problemPiiLeft(b as never, names);
    if (pii) { buildSkips.push(`個人の値が残った（${pii}）`); console.log(`  飛ばした #${r.id}（${it.meta.kind}）: 伏せた後に個人の値が残った（${pii}）`); continue; }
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
  const out = {
    note: "本物の外れの表（KB a42e7458）。毎晩 main と『作った直しを全部 on』をこの id に当てる（scripts/realmiss-table-run.ts）。作り方は scripts/realmiss-table-build.ts・決まりは scripts/lib/realmiss-table.ts",
    windows: { ...(prev.windows ?? {}), [windowKey]: { since, until, builtAt: new Date().toISOString(), counts: { watchTurns: rows.length, scope: scope.length, misses: missRows.length, missProblems: table.filter((x) => x.kind === "miss").length, missFixed: table.filter((x) => x.kind === "miss" && "fixed" in x).length, guards: table.filter((x) => x.kind === "guard").length, reused: table.filter((x) => x.reused).length, missSkips: Object.fromEntries(tallyReasons(missSkips)), buildSkips: Object.fromEntries(tallyReasons(buildSkips)) }, ...(Object.keys(ownerOutcome).length ? { ownerOutcome } : {}), ...(Object.keys(fixedOutcome).length ? { fixedOutcome } : {}), rows: table } },
  };
  writeFileSync(TABLE_FILE, JSON.stringify(out, null, 1) + "\n");
  console.log(`\n足した ${added.length}・使った今の id ${table.filter((x) => x.reused).length}・作れなかった ${buildSkips.length}（${tallyReasons(buildSkips).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}）`);
  console.log(`表: 外れ ${table.filter((x) => x.kind === "miss").length}・守り ${table.filter((x) => x.kind === "guard").length} → ${TABLE_FILE}`);
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
