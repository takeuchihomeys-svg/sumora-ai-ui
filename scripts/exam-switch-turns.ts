// scripts/exam-switch-turns.ts — 作ったまま off のスイッチの「直したい外れの型」の本番の番を、竹内さんの全部の記録（7/11〜）から探して数える（読むだけ・LLM 0）
//
// 2027-01-02 作業員W2（台帳 #2253 の5歩目・on-ready の ①「効く問題の当て先が無い」）。決まりは scripts/lib/exam-switch-turns.ts（理解の書面もそこ）。
//   何をするか:
//     1. 型の網（SWITCH_TURN_TYPES）ごとに、お客様の通を語で絞って読み（messages・sender=customer・7/11 から）、部品の判定で当てる／番の表の合図で当てる
//     2. 当たった通の次の竹内さんの送信を番にする（間にほかのスタッフの通があれば、その通は前の番で答えた＝この型の番でない）
//     3. 今ある問題の番か（同じ会話・お客様の時刻がその通〜送信の間）を外す門より先に見る（申込の後・初回でも今の問題なら結べる）
//     4. 外す門（申込の後・初回・続けての番・取っておいた組・YUMA・一手が符号にならない）を通った番を残す（書き手ごとに数える）
//   書く物: --out の JSON（型ごとの数・今ある問題の番号・残した番＝会話の id・時刻・一手だけ。字は持たない）。
//     --batch=<json> を付けると、build の型の竹内さんの番だけを brain-exam-add --add-batch の元にして書く（問題は作らない＝足すのは --add-batch）。
//     従業員・書き手なしの番は正解を作り直す必要がある（第2の竹内＋今の決まり）＝ここでは作らず数えるだけ。
//     竹内さんの一手が網の決め（今の決まり）と食い違う番も作らない（正解が1つに決まらない＝名簿に残す・switchTurnConflictOf）。
//   使い方（夜だけ＝9〜22時は本番 DB の重い読みをしない）:
//     npx tsx --env-file=.env.local scripts/exam-switch-turns.ts --out=<json> [--types=general_movein,prorated_ask] [--batch=<json>] [--spec=scripts/brain-exam/spec.json]
//     足す時: EXAM_SHARED_PROBLEMS=off npx tsx --env-file=.env.local scripts/brain-exam-add.ts --add-batch=<json>（写しで試す時は共有に入れない）→ scene-map.json の only に結ぶ
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { isTestConversation } from "../app/lib/test-conversations";
import { FULL_RECORD_TURNS_FILE, readNowButtonActs, withNowButtonActs } from "./lib/full-record-solve";
import { SWITCH_TURN_TYPES, SWITCH_TURN_SKIP, existingIdsOf, switchTurnConflictOf, switchTurnSkipOf, switchTurnSpecOf, turnOfHit, type SwitchTurn } from "./lib/exam-switch-turns";
import { acceptOfAct, specProblemOf } from "./lib/exam-pick-turns";

const arg = (k: string, d = "") => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const SINCE = "2026-07-11T00:00:00+09:00";
const ms = (s: string) => Date.parse(s);
const jstHour = () => Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hourCycle: "h23" }).format(new Date()));

(async () => {
  if (process.argv.includes("--help")) { console.log("scripts/exam-switch-turns.ts --out=<json> [--types=<key,..>] [--batch=<json>] [--spec=<spec.json>]（夜だけ・読むだけ・LLM 0）"); return; }
  const h = jstHour();
  if (h >= 9 && h < 22) throw new Error(`今は ${h}時（JST）＝9〜22時は本番 DB の重い読みをしない（夜に回す）`);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const out = arg("out");
  if (!out) throw new Error("--out=<json> が要る");
  const want = arg("types").split(",").map((x) => x.trim()).filter(Boolean);
  const types = want.length ? SWITCH_TURN_TYPES.filter((t) => want.includes(t.key)) : SWITCH_TURN_TYPES;
  if (want.length && types.length !== want.length) throw new Error(`知らない型: ${want.filter((k) => !SWITCH_TURN_TYPES.some((t) => t.key === k)).join(",")}（${SWITCH_TURN_TYPES.map((t) => t.key).join(",")}）`);
  const specFile = arg("spec", "scripts/brain-exam/spec.json");
  const root = examCacheRoot();
  const tf = FULL_RECORD_TURNS_FILE(root);
  if (!existsSync(tf)) throw new Error(`全部の記録の番の表が無い（${tf}・scripts/full-record-turns.ts を先に）`);
  const raw = readFileSync(tf, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as SwitchTurn);
  const nb = readNowButtonActs(root);
  const turns = nb.at ? withNowButtonActs(raw, nb.by).turns : raw;
  const byConv = new Map<string, SwitchTurn[]>();
  for (const t of turns) { const a = byConv.get(t.conv) ?? []; a.push(t); byConv.set(t.conv, a); }
  for (const a of byConv.values()) a.sort((x, y) => ms(x.at) - ms(y.at));
  const spec = JSON.parse(readFileSync(specFile, "utf8")) as Array<{ id: string; conv: string; at: string }>;
  const specByConv8 = new Map<string, Array<{ id: string; at: string }>>();
  for (const s of spec) { const k = s.conv.slice(0, 8); const a = specByConv8.get(k) ?? []; a.push({ id: s.id, at: s.at }); specByConv8.set(k, a); }
  const sb = createClient(url, key, { auth: { persistSession: false } });

  const res: Record<string, unknown> = {};
  const batch: unknown[] = [];
  for (const ty of types) {
    const found = new Map<string, { turn: SwitchTurn; conv: string | null; hitAt: string | null }>();
    if (ty.signal) {
      for (const t of turns) if ((t.signal ?? []).includes(ty.signal) && ms(t.at) >= ms(SINCE)) found.set(`${t.conv}|${t.at}`, { turn: t, conv: null, hitAt: null });
    } else if (ty.ilike?.length && ty.test) {
      const or = ty.ilike.map((p) => `text.ilike.${p}`).join(",");
      const rows = await fetchAllRows<{ conversation_id: string; text: string | null; created_at: string }>((a, b) => sb.from("messages").select("conversation_id, text, created_at").eq("sender", "customer").gte("created_at", new Date(ms(SINCE)).toISOString()).or(or).order("created_at").range(a, b), { label: ty.key });
      for (const m of rows) {
        if (!ty.test(String(m.text ?? ""))) continue;
        const t = turnOfHit(byConv.get(m.conversation_id.slice(0, 8)) ?? [], m.created_at);
        if (!t) continue;
        const { data: mid } = await sb.from("messages").select("id").eq("conversation_id", m.conversation_id).neq("sender", "customer").gt("created_at", m.created_at).lt("created_at", t.at).limit(1);
        if ((mid ?? []).length) continue;
        found.set(`${t.conv}|${t.at}`, { turn: t, conv: m.conversation_id, hitAt: m.created_at });
      }
    }
    const kept: Array<{ conv: string; conv8: string; n: number | null; sendAt: string; custAt: string; writer: string | null; act: string | null; accept: string[] | null; scene: string | null }> = [];
    const haveIds: string[] = [];
    const drop: Record<string, number> = {};
    const bump = (k: string) => { drop[k] = (drop[k] ?? 0) + 1; };
    const addHave = (ids: string[]) => { for (const id of ids) if (!haveIds.includes(id)) haveIds.push(id); };
    for (const { turn: t, conv, hitAt } of found.values()) {
      const sib = byConv.get(t.conv) ?? [];
      const i = sib.indexOf(t);
      const lo = hitAt ? ms(hitAt) - 60_000 : i > 0 ? ms(sib[i - 1].at) : 0;
      const have0 = existingIdsOf(specByConv8.get(t.conv) ?? [], lo, ms(t.at));
      if (have0.length) { bump("今ある問題の番"); addHave(have0); continue; }
      const why = switchTurnSkipOf(t);
      if (why) { bump(why); continue; }
      let full = conv;
      if (!full) {
        const { data: c } = await sb.from("conversations").select("id").like("id", `${t.conv}%`).limit(2);
        if ((c ?? []).length !== 1) { bump("会話の id が1つに決まらない"); continue; }
        full = (c as Array<{ id: string }>)[0].id;
      }
      if (isTestConversation(full)) { bump(SWITCH_TURN_SKIP.yuma); continue; }
      const { data: cm } = await sb.from("messages").select("created_at").eq("conversation_id", full).eq("sender", "customer").lt("created_at", t.at).order("created_at", { ascending: false }).limit(1).maybeSingle();
      const custAt = (cm as { created_at: string } | null)?.created_at ?? null;
      if (!custAt) { bump("お客様の通が無い"); continue; }
      const have = existingIdsOf(specByConv8.get(t.conv) ?? [], ms(custAt) - 60_000, ms(t.at));
      if (have.length) { bump("今ある問題の番"); addHave(have); continue; }
      kept.push({ conv: full, conv8: t.conv, n: t.n ?? null, sendAt: t.at, custAt, writer: t.writerLabel ?? null, act: t.act ?? null, accept: acceptOfAct(t.act), scene: t.scene ?? null });
    }
    const w = (k: string) => kept.filter((r) => r.writer === k).length;
    const acts = kept.reduce((m: Record<string, number>, r) => ((m[String(r.act)] = (m[String(r.act)] ?? 0) + 1), m), {});
    let built = 0;
    if (ty.build) for (const r of kept) {
      if (r.writer !== "sure" || !r.act) continue;
      const conflict = switchTurnConflictOf(ty, r.act);
      if (conflict) { bump(`元にしない: ${conflict}`); continue; }
      const s = switchTurnSpecOf(ty, { conv: r.conv, custAt: r.custAt, act: r.act, scene: r.scene });
      const bad = specProblemOf(s, r.sendAt);
      if (bad) { bump(`元にしない: ${bad}`); continue; }
      batch.push(s); built++;
    }
    res[ty.key] = { sw: ty.sw, ledger: ty.ledger, ja: ty.ja, build: ty.build, note: ty.note ?? null, found: found.size, kept: kept.length, byWriter: { takeuchi: w("sure"), employee: w("other"), missing: w("missing") }, acts, drop, haveIds, batch: built, rows: kept };
    console.log(`${ty.key}（#${ty.ledger} ${ty.sw}）: 見つけた番 ${found.size}・今ある問題 ${haveIds.join(",") || "なし"}・残す ${kept.length}（竹内さん ${w("sure")}・従業員 ${w("other")}・書き手なし ${w("missing")}）・元にした ${built}・外した ${JSON.stringify(drop)}`);
  }
  writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), since: SINCE, spec: specFile, nowButtonAt: nb.at, types: res }, null, 1));
  console.log(`書いた: ${out}`);
  const bf = arg("batch");
  if (bf) { writeFileSync(bf, JSON.stringify(batch, null, 1)); console.log(`足す元: ${bf}（${batch.length}件・足すのは brain-exam-add --add-batch）`); }
})().catch((e) => { console.error(String(e instanceof Error ? e.message : e)); process.exit(1); });
