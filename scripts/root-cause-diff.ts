// scripts/root-cause-diff.ts — スタッフが下書きを直して送った番の差を部分に分け、根本の層（読み違い／材料／上書き／生成／最終チェック／言い回し）ごとに数える
//
// 2026-12-10 作業員F（竹内さん 12/10 17:25・17:35・17:40・統括役の頼み・KB【決定】）。分け方は app/lib/root-cause-diff.ts（純関数）。
//   既存の差分の学び（app/api/analyze-diffs・cron/aix-analyze-diffs＝言い回しの学び）の横。言い回しの学びはそのまま。
//   2つの読み方:
//     既定（直近）: --days=30 の番を読み、quality_daily に root_layer:<層>（層の合計）・root_layer:<層>:<型の鍵>（型ごと）・
//       root_layer_fixed:<層>:<型の鍵>（直近7日0件＝直った型・上位の数えから外す）・brain_staff_match:<往復の型>（ブレインの読みと送った文の手の一致率）を書く
//     --backfill: 前の晩までに読んだ所（印＝<exam-cache>/root-cause/state.json と quality_daily root_layer:progress）から 30日ずつ過去へ。
//       過去の型は root_layer_past:<層>:<型の鍵>（今も直近に出る型）か root_layer_fixed:…（直近に出ない＝直った）に積む。全部読み切れば止まる
//   DeepSeek（--llm-budget=<ドル>・既定 0＝決定論だけ）: 差を部分に分ける所だけ（名前・電話・住所を伏せた文だけ渡す）。上限を超えたら決定論の分け方で続ける
//   生成の前の往復の型（pregen）の型ごとの行は作業員D（brain_dir_loss:by）が書く。F は層の合計の detail.pregen_by_D に件数だけ
//   返信の番だけ（entry_source が aix_* の AIX の文は除く＝控えに生成の記録が無い・言い回しの学びは cron/aix-analyze-diffs の受け持ち。12/10 の 7日で aix_action 131・aix_property 15 が控え無し、line_reply 88 は全部控えあり）
//   day＝晩の鍵（JST の日付を12時で切った日＝22時と翌2時は同じ日）。会話 id は頭8字だけ。本文は出力の json（exam-cache・リポジトリの外）に伏せて短く
// 実行（重い読み＝夜 22時〜8時だけ）:
//   npx tsx --env-file=.env.local scripts/root-cause-diff.ts [--days=30] [--write] [--llm-budget=0] [--examples=5]
//   npx tsx --env-file=.env.local scripts/root-cause-diff.ts --backfill [--write] [--llm-budget=0]
// 2026-12-25 作業員W1（台帳 #1722・統括役「final:unknown_exit の出口を分ける」・「全部の記録で切れ目の件数の多い順に」）:
//   --ruler=now|next（既定 now＝今の物差しで書く）: 次の物差し（app/lib/root-cause-diff.ts の ①出口の控えを1文ずつ ②final:unknown_exit を版の跡で3つ）。
//     どちらで書いても、もう一方の物差しも同じ番に当てて「■ 物差しの比べ」に層の数・鍵の移りを並べ、番ごとの cmp（違う時だけ・ラベルだけ）を写しに残す＝竹内さんに新旧の数を見せる元
//     （比べの数え方は scripts/lib/root-cause-ruler.ts）
//   --to=<ISO> --days=N --cache=<本番の写しでない置き場>（読むだけ・--write と --backfill とは一緒に使えない）: [to − N日, to) を今の物差しで読み直す。
//     全部の記録の切れ目の数え（scripts/reply-miss-chain.ts）が、同じ物差しの番ごとの層を 30日ずつ揃えて使う（本番の写し exam-cache/root-cause は触らない）
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { maskPII } from "../app/lib/pii-mask";
import { readTurn, partOf, safeKey, isFixedKey, ROOT_LAYERS, PART_JA, RULER_NEXT_NAME, type RootTurn, type RootRuler, type DiffItem, type Part, type Verdict, type Move, type LedgerLookup } from "../app/lib/root-cause-diff";
import { firstRaw, genNoteOf, lastRawOf, otherRuler, rawVersionsOf, rulerCompareLines, type GenNote } from "./lib/root-cause-ruler";
import { ledgerOfDs, ledgerOfExit } from "./lib/brain-override-ledger";
import { nightKeyOf } from "./lib/exam-night-jobs";
import { setupLlmTest } from "./lib/llm-test-harness";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { reconnectRowOf, type ReconnectRow } from "../app/lib/root-cause-reconnect";
import { resolveReplyScene } from "../app/lib/reply-scene";
import { AIX_GREETING_EXCLUDED_METRIC, aixGreetingAsReplyOf, aixGreetingLine, tallyAixGreeting, type GreetingAsReply, type GreetingSend } from "./lib/aix-greeting-as-reply";

const arg = (k: string, d: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=")[1] || d;
const has = (k: string) => process.argv.includes(`--${k}`);
const DAYS = Number(arg("days", "30"));
const WRITE = has("write");
const BACKFILL = has("backfill");
const LLM_BUDGET = Number(arg("llm-budget", "0")); // 12/10 の1日の比べ: DeepSeek の分けは向き（lost/extra）を取り違え、決定論の分けの方が 54f412ce を正しく読んだ→既定は決定論（費用0）
const EXAMPLES = Number(arg("examples", "5"));
const CACHE_DEFAULT = join(process.cwd(), "..", "..", "exam-cache", "root-cause");
const CACHE = arg("cache", CACHE_DEFAULT);
/** 2026-12-25 W1（#1722）: 書く物差し（既定 now）・読む期間の終わり（読むだけの読み直し） */
const RULER_ARG = arg("ruler", "now");
const TO_ARG = arg("to", "");
const EARLIEST = "2026-05-01T00:00:00Z";
const SOURCE = "root-cause-diff";
// 2026-12-24 W2（#1665）: 物差しの版。この日から 気遣い・名乗り・探す約束・内覧の誘い・申込の後の番・待ち合わせ・古い判断 を読み違い（read:missing_*）に数えない
//   （同じ30日で read:missing_answer 17→2・missing_proposal 9→2・missing_next 12→14・3つの合計 38→18）＝数が落ちたのは物差しの直しで、質が上がったのではない
// 2026-12-27 W2（#1665・統括役 12/27 0時台「読み違いと分けて数えるのは良い」）: AIX【内覧挨拶】の送信が返信の記録（line_reply ほか）に入った番を層に分けない
//   （画面の内覧挨拶のピッカーの保存に entry_source が無い＝記録の付け方の穴。12/26 の 30日で 167番のうち 12番・read:missing_next 15番のうち 5番）。
//   見分けは scripts/lib/aix-greeting-as-reply.ts（AIX の送信の記録と同じ文か・決まった文の形）。外した数は root_turns_excluded:aix_greeting に別に書く＝数が落ちたのは物差しの直し
//   同じ版で、会話の束ごとの判断の記録とスタッフの文の読みを頁で読む（前は 1,000行で切れ、竹内さんの番の見分けが欠けていた）＝竹内さんの数が増えたのも物差しの直し
const RULER = "2026-12-27-w2-1665b";

const L: LedgerLookup = {
  ofExit: (e) => { const r = ledgerOfExit(e); return r ? { id: r.id, layer: r.layer } : null; },
  ofDs: (ds) => { const r = ledgerOfDs(ds); return r && r.layer === "brain" && !r.safety ? { id: r.id, layer: r.layer } : null; },
};

type Ex = { id: string; conversation_id: string; created_at: string; customer_message: string | null; ai_draft: string; sent_reply: string;
  raw: string | null; ee: unknown; bdir: string | null; erd: string | null; cell: string | null; misses: unknown; lsh: string | null; mats: string | null; scm: string | null; bsd: string | null; bdm: string | null; bss: string | null;
  /** 2026-12-24 W2（#1665）: 番の本質の出所（turnContract.source）・お礼の型（isGratitudeReplyTPO） */
  tcs?: string | null; grat?: string | null };

/** 名前（〇〇さん・様）・電話・住所を伏せる */
const NAME_HON_RE = /[一-龥ぁ-んァ-ヶーA-Za-zＡ-Ｚａ-ｚ]{1,12}(?=さん|様|ちゃん|くん)/g;
export const maskText = (s: string | null | undefined) => maskPII(String(s ?? "").replace(NAME_HON_RE, "〇〇"));
// rawGen の最初の版の読み（firstRaw）は 2026-12-25 から scripts/lib/root-cause-ruler.ts（中身は同じ・最後の版の読み lastRawOf と並べた）
const asArr = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);

// ── DeepSeek: 差を部分に分ける（伏せた文だけ）──────────────────────────────
const PARTS: Part[] = ["accept", "answer", "next", "proposal", "viewing", "fact"];
const SYS = `あなたは不動産仲介の LINE 返信の点検係です。AI の下書きと、スタッフが実際に送った文を比べ、中身の差だけを部分ごとに挙げます。
部分は次のどれか: accept（受け入れ・お礼）／answer（質問への答え・説明）／next（次の一手＝確認する・お送りする・ご連絡する・探す の約束）／proposal（提案・お申込みの打診）／viewing（内覧へ進める・ご案内）／fact（数・日付・金額などの事実）。
kind: lost（送った文にあり下書きに無い）／extra（下書きにあり送った文に無い）／changed（両方にあるが中身が違う）。言い回しだけの差・挨拶・締めの決まり文句・絵文字は挙げない。
JSON だけを返す: {"diffs":[{"part":"…","kind":"…","sent":"送った文のその部分（短く）","draft":"下書きのその部分（短く）"}]}`;
async function llmDiffs(t: { customer: string; draft: string; sent: string }, spent: { usd: number; calls: number; fail: number }): Promise<DiffItem[] | null> {
  if (spent.usd >= LLM_BUDGET) return null;
  const [{ callDeepSeek }, { DEEPSEEK_FLASH_MODEL }, { altPriceOf }] = await Promise.all([import("../app/lib/vision-alt-provider"), import("../app/lib/llm-alt-provider"), import("../app/lib/llm-price")]);
  const user = `お客様の発言:\n${maskText(t.customer).slice(0, 400)}\n\nAI の下書き:\n${maskText(t.draft).slice(0, 900)}\n\nスタッフが送った文:\n${maskText(t.sent).slice(0, 900)}`;
  const res = await callDeepSeek(SYS, user, { model: DEEPSEEK_FLASH_MODEL, maxTokens: 600, timeoutMs: 60_000, thinking: false, temperature: 0, action: "root_cause_diff", conversationId: null }).catch(() => null);
  spent.calls++;
  if (!res) { spent.fail++; return null; }
  const p = altPriceOf(res.model);
  if (p) spent.usd += ((res.usage.input - res.usage.cacheHit) * p.in + res.usage.cacheHit * p.read + res.usage.output * p.out) / 1e6;
  try {
    const m = res.text.match(/\{[\s\S]*\}/);
    const j = JSON.parse(m ? m[0] : res.text) as { diffs?: Array<{ part?: string; kind?: string; sent?: string; draft?: string }> };
    return asArr<{ part?: string; kind?: string; sent?: string; draft?: string }>(j.diffs)
      .filter((d) => PARTS.includes(d.part as Part) && ["lost", "extra", "changed"].includes(String(d.kind)))
      .map((d) => {
        // 向き（lost/extra/changed）は LLM に任せず、どちらの文の切れ端があるかで決める。部分も語で決まる物（内覧・約束・提案・数）は語を採る
        const sentText = String(d.sent ?? "").trim(), draftText = String(d.draft ?? "").trim();
        const kind: DiffItem["kind"] = sentText && !draftText ? "lost" : draftText && !sentText ? "extra" : "changed";
        const byWord = partOf(sentText || draftText);
        const part: Part = byWord && byWord !== "answer" ? byWord : (d.part as Part);
        return { part, kind, sentText, draftText };
      })
      .filter((d) => d.sentText || d.draftText);
  } catch { spent.fail++; return null; }
}

type TurnOut = { id8: string; conv8: string; at: string; cell: string | null; takeuchi: boolean; split: "llm" | "rule"; verdicts: Array<Pick<Verdict, "part" | "kind" | "layer" | "key" | "pregen" | "why">>; staff: Move; brain: Move | null; match: boolean | null;
  /** 2026-12-25 W1（#1722）: もう一方の物差しの層（書いた物差しと違う番だけ・ラベルだけ） */
  cmp?: { ruler: RootRuler; verdicts: Array<Pick<Verdict, "part" | "kind" | "layer" | "key">> };
  /** 2026-12-25 W1（#1722）: 跡の無い差のある番だけ、版の数・長さ・下書きの重なり・出口の名前（数だけ・文なし） */
  gv?: GenNote };

async function main() {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date()));
  if (h >= 8 && h < 22 && !has("small")) { console.error("重い読みは 22時〜8時だけ（--small で 1日分・書かずに試せる）"); process.exit(1); }
  if (RULER_ARG !== "now" && RULER_ARG !== "next") { console.error(`止めた: --ruler は now か next（${RULER_ARG}）`); process.exit(1); }
  if (TO_ARG && (WRITE || BACKFILL || CACHE === CACHE_DEFAULT || !Number.isFinite(Date.parse(TO_ARG)))) { console.error("止めた: --to は読むだけ（--write・--backfill と一緒に使えない・--cache に本番の写しでない置き場・ISO の時刻）"); process.exit(1); }
  const ruler = RULER_ARG as RootRuler, other = otherRuler(ruler);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  mkdirSync(CACHE, { recursive: true });
  const stateF = join(CACHE, "state.json"), pastF = join(CACHE, "past.json"), recentF = join(CACHE, "recent.json");
  const day = nightKeyOf(Date.now());

  // 読む期間
  let from: string, to: string;
  if (BACKFILL) {
    let oldest: string | null = existsSync(stateF) ? (JSON.parse(readFileSync(stateF, "utf8")) as { oldest?: string }).oldest ?? null : null;
    if (!oldest) {
      const { data } = await sb.from("quality_daily").select("detail").eq("metric", "root_layer:progress").eq("scope", "all").order("day", { ascending: false }).limit(1);
      oldest = ((data?.[0] as { detail?: { oldest?: string } } | undefined)?.detail?.oldest) ?? null;
    }
    if (!oldest) oldest = new Date(Date.now() - DAYS * 86_400_000).toISOString(); // 直近の読みの続きから
    if (oldest <= EARLIEST) { console.log(`遡り: 全期間を読み切っています（${oldest.slice(0, 10)} まで）`); return; }
    to = oldest; from = new Date(Math.max(Date.parse(EARLIEST), Date.parse(oldest) - 30 * 86_400_000)).toISOString();
  } else {
    const end = TO_ARG ? Date.parse(TO_ARG) : Date.now();
    to = new Date(end).toISOString(); from = new Date(end - (has("small") ? 1 : DAYS) * 86_400_000).toISOString();
  }
  console.log(`読む期間: ${from.slice(0, 10)} 〜 ${to.slice(0, 10)}（${BACKFILL ? "遡り" : "直近"}）`);

  const rows: Ex[] = [];
  for (let off = 0; ; off += 200) {
    const { data, error } = await sb.from("ai_reply_examples")
      .select("id, conversation_id, created_at, customer_message, ai_draft, sent_reply, raw:reply_context_snapshot->postprocess->>rawGen, ee:reply_context_snapshot->postprocess->exitEdits, bdir:reply_context_snapshot->>brainReplyDirection, erd:reply_context_snapshot->>effectiveReplyDirection, cell:reply_context_snapshot->turnPair->>ruleId, misses:reply_context_snapshot->turnContract->misses, lsh:reply_context_snapshot->>lastStaffMsgHead, mats:reply_context_snapshot->>materials, scm:reply_context_snapshot->>sceneMaterials, bsd:reply_context_snapshot->>brainStrategyDirection, bdm:reply_context_snapshot->>brainDirMissing, bss:reply_context_snapshot->>brainStrategySource, tcs:reply_context_snapshot->turnContract->>source, grat:reply_context_snapshot->>isGratitudeReplyTPO")
      .gte("created_at", from).lt("created_at", to).eq("was_ai_modified", true).not("entry_source", "like", "aix%").not("ai_draft", "is", null).not("sent_reply", "is", null)
      .order("created_at", { ascending: true }).range(off, off + 199);
    if (error) { console.error("読めない:", error.message); process.exit(1); }
    rows.push(...((data ?? []) as Ex[]));
    if (!data || data.length < 200) break;
  }
  const turns = rows.filter((r) => r.conversation_id && !isTestConversation(r.conversation_id) && String(r.ai_draft).trim() && String(r.sent_reply).trim());
  console.log(`直して送った番 ${turns.length}（テストの会話を除く）`);

  // ブレインの勝った決まり（その番の前の最後の判断）・送り手（竹内さんか）
  const convs = [...new Set(turns.map((r) => r.conversation_id))];
  const dsOf = new Map<string, Array<{ at: string; ds: string | null; aix?: string | null; picker?: string | null }>>(), writerOf = new Map<string, Array<{ at: string; w: string }>>();
  const greetOf = new Map<string, GreetingSend[]>();
  const fromPad = new Date(Date.parse(from) - 2 * 86_400_000).toISOString(), toPad = new Date(Date.parse(to) + 3_600_000).toISOString();
  for (let i = 0; i < convs.length; i += 40) {
    const chunk = convs.slice(i, i + 40);
    // 2026-12-27 W2（#1665）: 束ごとの読みは頁で読む（前は .limit(20000) でも1回 1,000行で切れていた: 12/26 の 30日で 束1 のスタッフの文 1,582行のうち 582行が落ち、竹内さんの番の見分けが欠けた）
    const logs = await fetchAllRows<{ conversation_id: string; created_at: string; decision_source: string | null; suggested_reply_mode: string | null; suggested_action: string | null; suggested_check_pattern: string | null }>((a, b) => sb.from("brain_decision_logs").select("conversation_id, created_at, decision_source, suggested_reply_mode, suggested_action, suggested_check_pattern").in("conversation_id", chunk).gte("created_at", fromPad).lt("created_at", toPad).order("id").range(a, b), { label: "root-cause-diff brain_decision_logs" });
    for (const l of (logs ?? []) as Array<{ conversation_id: string; created_at: string; decision_source: string | null; suggested_reply_mode: string | null; suggested_action: string | null; suggested_check_pattern: string | null }>) { const a = dsOf.get(l.conversation_id) ?? []; a.push({ at: l.created_at, ds: l.decision_source, aix: l.suggested_reply_mode === "aix" ? l.suggested_action : null, picker: l.suggested_check_pattern }); dsOf.set(l.conversation_id, a); }
    const msgs = await fetchAllRows<{ conversation_id: string; created_at: string; staff_writer: string | null }>((a, b) => sb.from("messages").select("conversation_id, created_at, staff_writer").in("conversation_id", chunk).neq("sender", "customer").gte("created_at", from).lt("created_at", toPad).order("id").range(a, b), { label: "root-cause-diff messages" });
    for (const m of (msgs ?? []) as Array<{ conversation_id: string; created_at: string; staff_writer: string | null }>) { const a = writerOf.get(m.conversation_id) ?? []; a.push({ at: m.created_at, w: String(m.staff_writer ?? "") }); writerOf.set(m.conversation_id, a); }
    // 2026-12-27 W2（#1665）: AIX【内覧挨拶】の送信（送った物だけ・文は送った文）。返信の記録に入った AIX の送信を層に分けない為（頁で読む＝1,000行で切れない）
    //   読めない時は止める（外さずに続けると AIX の送信を読み違いに数える）
    const gl = await fetchAllRows<{ conversation_id: string; sent_at: string; generated_text: string | null; app_sub_mode: string | null }>((a, b) => sb.from("aix_usage_logs").select("conversation_id, sent_at, generated_text, app_sub_mode").in("conversation_id", chunk).eq("aix_type", "greeting_viewing").not("sent_at", "is", null)
      .gte("sent_at", fromPad).lt("sent_at", toPad).order("id").range(a, b), { label: "root-cause-diff aix_usage_logs" });
    for (const g of gl) { const a = greetOf.get(String(g.conversation_id)) ?? []; a.push({ at: g.sent_at, text: g.generated_text, sub: g.app_sub_mode }); greetOf.set(String(g.conversation_id), a); }
  }
  const lastBefore = <T extends { at: string }>(a: T[] | undefined, at: string) => (a ?? []).filter((x) => x.at <= at).sort((x, y) => (x.at < y.at ? 1 : -1))[0] ?? null;
  const nearest = (a: Array<{ at: string; w: string }> | undefined, at: string) => {
    const t0 = Date.parse(at); let best: { d: number; w: string } | null = null;
    for (const x of a ?? []) { const d = Math.abs(Date.parse(x.at) - t0); if (d <= 15 * 60_000 && (!best || d < best.d)) best = { d, w: x.w }; }
    return best?.w ?? "";
  };
  // 2026-12-27 W2（#1665）: 返信の記録に入った AIX【内覧挨拶】の送信を層に分ける前に外す（読み違いではなく記録の付け方の穴・数は別の名前で書く）
  const greetHits: Array<{ hit: GreetingAsReply; takeuchi: boolean; ex: string }> = [];
  const replyTurns = turns.filter((r) => {
    const hit = aixGreetingAsReplyOf(r, greetOf.get(r.conversation_id));
    if (!hit) return true;
    greetHits.push({ hit, takeuchi: nearest(writerOf.get(r.conversation_id), r.created_at) === "takeuchi", ex: `${r.conversation_id.slice(0, 8)}/${r.id.slice(0, 8)}` });
    return false;
  });
  const greet = tallyAixGreeting(greetHits);
  console.log(aixGreetingLine(greet, turns.length));

  // DeepSeek だけを呼ぶ（Claude は呼ばない）。使用量の記録の入口（llm-test-harness）を通し、夜の鎖からも同じ形で動くよう種類を自分で付ける
  if (LLM_BUDGET > 0 && !process.env.LLM_TEST_MODE && !process.env.LLM_TEST_FINAL_CLAUDE) process.env.LLM_TEST_MODE = "deepseek-all";
  const harness = LLM_BUDGET > 0 ? await setupLlmTest(`root-cause-diff-${BACKFILL ? "past" : "recent"}`) : null;
  const spent = { usd: 0, calls: 0, fail: 0 };
  const out: TurnOut[] = [];
  const reconnect: ReconnectRow[] = []; // --reconnect: 読み違いの番 → exam-cache/root-cause/reconnect-<日>.json（12/11 統括役 04:20 の下書き・つなぎは別）
  const eyes: Array<{ id8: string; conv8: string; customer: string; bdir: string; erdHead: string; raw: string; draft: string; sent: string; verdicts: TurnOut["verdicts"] }> = [];
  // 2026-12-24 W2（#1665）: 同じ会話の前の番と同じブレインの方向＝古い判断の使い回し（758091e4 は朝の内覧の前の方向を夕方の内覧の後に使っていた）
  const prevBdir = new Map<string, string>();
  for (const r of replyTurns) {
    const repeated = !!r.bdir && prevBdir.get(r.conversation_id) === r.bdir;
    if (r.bdir) prevBdir.set(r.conversation_id, r.bdir);
    const t: RootTurn = {
      customer: String(r.customer_message ?? ""), draft: String(r.ai_draft), sent: String(r.sent_reply), rawGen: firstRaw(r.raw), rawGenLast: lastRawOf(r.raw).last, rawGenVersions: lastRawOf(r.raw).n, rawGenAll: rawVersionsOf(r.raw),
      // 12/10: last_brain_meta の方針で生成した番は brainStrategyDirection に残る（それより前の番は理由だけ brainStrategySource で分ける）
      brainDir: r.bdir || r.bsd || null, noDirReason: r.bdm ?? (r.bss === "last_brain_meta" ? "last_brain_meta_only" : r.bss === "none" ? "no_brain" : r.bss ? "meta_without_direction" : "no_snapshot"), effectiveDir: r.erd, cell: r.cell, tcMisses: asArr<string>(r.misses).map(String),
      exitEdits: asArr<{ exit?: string; removed?: string[]; added?: string[] }>(r.ee).map((e) => ({ exit: String(e.exit ?? ""), removed: asArr<string>(e.removed), added: asArr<string>(e.added) })),
      ds: lastBefore(dsOf.get(r.conversation_id), r.created_at)?.ds ?? null,
      brainAix: lastBefore(dsOf.get(r.conversation_id), r.created_at)?.aix ?? null,
      brainPicker: lastBefore(dsOf.get(r.conversation_id), r.created_at)?.picker ?? null,
      knownText: [r.lsh, r.mats, r.scm].filter(Boolean).join("\n"),
      brainStale: (!r.bdir && !!r.bsd) || repeated,
      brainBlocked: r.tcs !== "brain" && r.grat === "true",
    };
    const items = LLM_BUDGET > 0 ? await llmDiffs(t, spent) : null;
    const res = readTurn(t, L, items ?? undefined, { ruler });
    const alt = readTurn(t, L, items ?? undefined, { ruler: other });
    const differs = alt.verdicts.some((v, i) => v.key !== res.verdicts[i]?.key || v.layer !== res.verdicts[i]?.layer);
    const gv = genNoteOf(t, res.verdicts, alt.verdicts);
    const o: TurnOut = { id8: r.id.slice(0, 8), conv8: r.conversation_id.slice(0, 8), at: r.created_at, cell: r.cell, takeuchi: nearest(writerOf.get(r.conversation_id), r.created_at) === "takeuchi",
      split: items ? "llm" : "rule", verdicts: res.verdicts.map(({ part, kind, layer, key, pregen, why }) => ({ part, kind, layer, key, pregen, why })), staff: res.staff, brain: res.brain, match: res.match,
      ...(differs ? { cmp: { ruler: other, verdicts: alt.verdicts.map(({ part, kind, layer, key }) => ({ part, kind, layer, key })) } } : {}), ...(gv ? { gv } : {}) };
    out.push(o);
    if (has("reconnect")) {
      const row = reconnectRowOf({ conv: r.conversation_id, at: r.created_at, scene: resolveReplyScene({ customerText: t.customer }).scene, customer: maskText(t.customer), brainDir: maskText(t.brainDir), sent: maskText(t.sent), verdicts: res.verdicts, writer: o.takeuchi ? "takeuchi" : "unknown" });
      if (row) reconnect.push(row);
    }
    if (eyes.length < EXAMPLES && res.verdicts.some((v) => v.layer !== "wording") && new Set(res.verdicts.map((v) => v.layer)).size >= 2)
      eyes.push({ id8: o.id8, conv8: o.conv8, customer: maskText(t.customer).slice(0, 200), bdir: maskText(t.brainDir).slice(0, 300), erdHead: maskText(t.effectiveDir).slice(0, 120), raw: maskText(t.rawGen).slice(0, 400), draft: maskText(t.draft).slice(0, 400), sent: maskText(t.sent).slice(0, 400), verdicts: o.verdicts });
  }

  await harness?.finish();

  // 数える（番の数＝その層・型が1つでもあった番）
  const n = out.length, nT = out.filter((o) => o.takeuchi).length;
  type Cnt = { all: number; tk: number; ex: string[]; recent7: number; ledger: string | null; parts: Record<string, number> };
  const byLayer = new Map<string, { all: number; tk: number; pregen: number }>(), byKey = new Map<string, Cnt>();
  const r7 = Date.now() - 7 * 86_400_000;
  for (const o of out) {
    const seenL = new Set<string>(), seenK = new Set<string>();
    for (const v of o.verdicts) {
      if (!seenL.has(v.layer)) { seenL.add(v.layer); const c = byLayer.get(v.layer) ?? { all: 0, tk: 0, pregen: 0 }; c.all++; if (o.takeuchi) c.tk++; if (v.pregen) c.pregen++; byLayer.set(v.layer, c); }
      const k = `${v.layer}:${safeKey(v.key)}`;
      if (v.pregen || seenK.has(k)) continue;
      seenK.add(k);
      const c = byKey.get(k) ?? { all: 0, tk: 0, ex: [], recent7: 0, ledger: /^[BPXFD][0-9]{2}$/.test(v.key) ? v.key : null, parts: {} };
      c.all++; if (o.takeuchi) c.tk++; if (Date.parse(o.at) >= r7) c.recent7++;
      c.parts[v.part] = (c.parts[v.part] ?? 0) + 1;
      if (c.ex.length < 3) c.ex.push(`${o.conv8}/${o.id8}`);
      byKey.set(k, c);
    }
  }
  const matchBy = new Map<string, { m: number; n: number }>();
  for (const o of out) { if (o.match === null) continue; for (const key of ["all", o.cell ?? "none"]) { const c = matchBy.get(key) ?? { m: 0, n: 0 }; c.n++; if (o.match) c.m++; matchBy.set(key, c); } }

  // 出す
  console.log(`\n■ 層ごと（番の数・分母 ${n}・うち竹内さん ${nT}・DeepSeek ${spent.calls}回 $${spent.usd.toFixed(3)} 失敗 ${spent.fail}・決定論の分け ${out.filter((o) => o.split === "rule").length}）`);
  for (const l of ROOT_LAYERS) { const c = byLayer.get(l); console.log(`  ${l.padEnd(9)} ${String(c?.all ?? 0).padStart(4)}（竹内さん ${c?.tk ?? 0}${c?.pregen ? `・生成の前の型 ${c.pregen}＝D が型ごと` : ""}）`); }
  const ranked = [...byKey.entries()].sort((a, b) => b[1].all - a[1].all);
  const fixedNow = (c: Cnt) => !BACKFILL && isFixedKey(c.recent7, c.all - c.recent7);
  console.log(`\n■ 上位の型（直った型＝直近7日0件は外す）`);
  for (const [k, c] of ranked.filter(([, c]) => !fixedNow(c)).slice(0, 20)) console.log(`  ${String(c.all).padStart(4)}  ${k}${c.ledger ? `（台帳 ${c.ledger}）` : ""}  部分 ${Object.entries(c.parts).map(([p, x]) => `${PART_JA[p as Part]}${x}`).join("・")}  例 ${c.ex.join(" ")}`);
  const fixed = ranked.filter(([, c]) => fixedNow(c));
  if (fixed.length) console.log(`  （直った型 ${fixed.length}: ${fixed.slice(0, 8).map(([k, c]) => `${k}=${c.all}`).join("・")}）`);
  console.log(`\n■ ブレインの読みと送った文の手の一致（答えたか約束したか・内覧・提案）`);
  for (const [k, c] of [...matchBy.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 12)) console.log(`  ${k.padEnd(22)} ${(100 * c.m / c.n).toFixed(0)}%（${c.m}/${c.n}）`);
  console.log(`\n${rulerCompareLines(out, ruler).join("\n")}`);
  console.log(`\n■ 目で読む実例 ${eyes.length}（伏せた文）`);
  for (const e of eyes) {
    console.log(`--- ${e.conv8}/${e.id8}\n お客様: ${e.customer}\n ブレイン: ${e.bdir}\n 方向の先頭: ${e.erdHead}\n rawGen: ${e.raw}\n 下書き: ${e.draft}\n 送った: ${e.sent}`);
    for (const v of e.verdicts) console.log(`   → ${PART_JA[v.part]}（${v.kind}）: ${v.layer} ${v.key}｜${v.why}`);
  }

  // --to の読み直しは窓の終わりの日を名前に（同じ晩に 30日ずつ何本も読むので、晩の名前だと上書きになる）
  writeFileSync(join(CACHE, `${BACKFILL ? "past" : "recent"}-${TO_ARG ? to.slice(0, 10) : day}.json`), JSON.stringify({ day, from, to, n, nT, spent, ruler, aixGreeting: greet, turns: out, eyes }, null, 1));
  if (!BACKFILL) writeFileSync(recentF, JSON.stringify({ day, keys: Object.fromEntries(ranked.map(([k, c]) => [k, c.all])) }));

  if (has("reconnect")) {
    writeFileSync(join(CACHE, `reconnect-${day}.json`), JSON.stringify({ day, from, to, rows: reconnect }, null, 1));
    const rk = new Map<string, number>(); for (const x of reconnect) rk.set(x.key, (rk.get(x.key) ?? 0) + 1);
    console.log(`\n■ つなぎ戻しの下書き reconnect-${day}.json: ${reconnect.length}行（場面が手本の外・お客様の文が空は除く）／ ${[...rk].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・")}`);
  }
  if (!WRITE) { console.log("\n（書かない: --write で quality_daily へ）"); return; }
  const up: Array<{ day: string; metric: string; scope: string; value: number; n: number; source: string; detail: Record<string, unknown> }> = [];
  if (!BACKFILL) {
    // 全期間の件数（遡りで積んだ分＋直近）＝ D の self-improve の detail.total
    const pastKeys = existsSync(pastF) ? (JSON.parse(readFileSync(pastF, "utf8")) as { keys: Record<string, { n: number }> }).keys : {};
    for (const l of ROOT_LAYERS) {
      const c = byLayer.get(l) ?? { all: 0, tk: 0, pregen: 0 };
      up.push({ day, metric: `root_layer:${l}`, scope: "all", value: c.all, n, source: SOURCE, detail: { layer: l, pregen_by_D: c.pregen, days: DAYS, llm_usd: +spent.usd.toFixed(3), ruler: ruler === "next" ? RULER_NEXT_NAME : RULER, excluded_aix_greeting: greet.n } });
      up.push({ day, metric: `root_layer:${l}`, scope: "takeuchi", value: c.tk, n: nT, source: SOURCE, detail: { layer: l } });
    }
    // 2026-12-27 W2（#1665）: 外した AIX【内覧挨拶】の送信の数（分母＝外す前の番の数）。例は頭8字だけ・文なし（物差しの名は同じ日の root_layer:<層> の detail.ruler）
    const greetDetail = { by: greet.by, sub: greet.bySub, examples: greet.ex, days: DAYS };
    up.push({ day, metric: AIX_GREETING_EXCLUDED_METRIC, scope: "all", value: greet.n, n: turns.length, source: SOURCE, detail: greetDetail });
    up.push({ day, metric: AIX_GREETING_EXCLUDED_METRIC, scope: "takeuchi", value: greet.tk, n: nT + greet.tk, source: SOURCE, detail: greetDetail });
    for (const [k, c] of ranked) {
      const [layer] = k.split(":");
      const base = { layer, key: k.slice(layer.length + 1), examples: c.ex, ledger: c.ledger, fix: null, part: Object.entries(c.parts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null, recent7: c.recent7, total: c.all + (pastKeys[k]?.n ?? 0), ruler: ruler === "next" ? RULER_NEXT_NAME : RULER };
      up.push({ day, metric: `${fixedNow(c) ? "root_layer_fixed" : "root_layer"}:${k}`, scope: "all", value: c.all, n, source: SOURCE, detail: base });
      if (c.tk) up.push({ day, metric: `${fixedNow(c) ? "root_layer_fixed" : "root_layer"}:${k}`, scope: "takeuchi", value: c.tk, n: nT, source: SOURCE, detail: base });
    }
    for (const [k, c] of matchBy) up.push({ day, metric: `brain_staff_match:${safeKey(k)}`, scope: "all", value: +(c.m / c.n).toFixed(3), n: c.n, source: SOURCE, detail: { matched: c.m } });
  } else {
    // 遡り: 過去の型を積み（past.json）、今も直近に出る型は root_layer_past・出ない型は root_layer_fixed
    const past = existsSync(pastF) ? JSON.parse(readFileSync(pastF, "utf8")) as { keys: Record<string, { n: number; ex: string[] }>; turns: number } : { keys: {}, turns: 0 };
    past.turns += n;
    for (const [k, c] of ranked) { const p = past.keys[k] ?? { n: 0, ex: [] }; p.n += c.all; p.ex = [...p.ex, ...c.ex].slice(0, 3); past.keys[k] = p; }
    writeFileSync(pastF, JSON.stringify(past));
    const recent = existsSync(recentF) ? (JSON.parse(readFileSync(recentF, "utf8")) as { keys: Record<string, number> }).keys : {};
    for (const [k, p] of Object.entries(past.keys)) {
      const alive = (recent[k] ?? 0) > 0;
      const [layer] = k.split(":");
      up.push({ day, metric: `${alive ? "root_layer_past" : "root_layer_fixed"}:${k}`, scope: "all", value: p.n, n: past.turns, source: SOURCE, detail: { layer, key: k.slice(layer.length + 1), examples: p.ex, recent30: recent[k] ?? 0, past: true } });
    }
    writeFileSync(stateF, JSON.stringify({ oldest: from, updated: new Date().toISOString() }));
  }
  const oldestRead = BACKFILL ? from : (existsSync(stateF) ? (JSON.parse(readFileSync(stateF, "utf8")) as { oldest?: string }).oldest ?? from : from);
  if (!BACKFILL && !existsSync(stateF)) writeFileSync(stateF, JSON.stringify({ oldest: from, updated: new Date().toISOString() }));
  up.push({ day, metric: "root_layer:progress", scope: "all", value: Math.round((Date.now() - Date.parse(oldestRead)) / 86_400_000), n, source: SOURCE,
    detail: { oldest: oldestRead, done: oldestRead <= EARLIEST, mode: BACKFILL ? "backfill" : "recent", window: { from, to }, llm_usd: +spent.usd.toFixed(3) } });
  for (let i = 0; i < up.length; i += 200) {
    const { error } = await sb.from("quality_daily").upsert(up.slice(i, i + 200), { onConflict: "day,metric,scope" });
    if (error) { console.error("書けない:", error.message); process.exit(1); }
  }
  console.log(`\nquality_daily へ ${up.length}行（day ${day}）・遡りの進み: ${oldestRead.slice(0, 10)} まで読んだ`);
}
main().catch((e) => { console.error(e); process.exit(1); });
