/**
 * count-pickup-equipment-defer.ts — 「探す依頼＋送った物件の設備の問い」が同じ番に来た時、スタッフ（竹内さん）が
 *   両方を約束したか／設備を後に回したかを実送信で数える（作業員C・2026-12-09・統括役の依頼）
 *
 * なぜ: q034（会話 58ae93f3）が 54回とも不合格。正解は竹内さんの実際の一手と一致していて
 *   （物置の答え＋「エアコン設置可能かは私から管理会社に交渉」＋「…1LDKをピックアップしてお送り」を1通で）、
 *   落ちる理由は app/lib/two-stage.ts:295 planPromiseSequence が主の約束が pickup の時に設備の問いを
 *   「【この返信では約束しない】聞かれた条件・設備」へ回して消すため（exam-night の 44行すべて）。
 *   この後回しは 10/13 竹内さん（初回に物件を持ち込んだ番）の決定から来ている。範囲を変える前に、
 *   「おかしな文を1通見つけたら」の③（実送信で線を引く）として、実送信の数で確かめる。
 *
 * 数え方:
 *   - お客様の番（前のスタッフの送信から次のスタッフの送信までのお客様の発言の束）を splitRequests（two-stage と同じ）で分け、
 *     equipment がある番を採る（q034 は other,equipment と読まれる＝探す依頼は topic に出ない。後回しはブレインが pickup を選んだ時に効く）
 *     焦点はスタッフが探す約束をした番（both / pickup_answer / pickup_only）。探す約束が無い番は参考
 *   - 番の後のスタッフの最初の動き（24時間以内・次のお客様の発言まで）を
 *       both（探す約束＋設備の確認・交渉の約束）／pickup_only（設備に触れない＝後回し）／
 *       pickup_answer（探す約束＋設備に答えた・確認の約束なし）／equip_only／aix_first／other に分ける
 *   - 持ち込み（番に URL・画像）がある番は分けて数える（10/13 の決定の範囲）。持ち込み無し＋前に AIX で物件を送った番が今回の焦点
 *   - 申込以降（申込書・審査結果）と YUMA（テスト会話）は外す
 *
 * 実行（22時〜翌8時 JST だけ・営業時間は DB の全件読みをしない）:
 *   npx tsx --env-file=.env.local scripts/count-pickup-equipment-defer.ts --days=150 [--show=20]
 */
import { createClient } from "@supabase/supabase-js";
import { splitRequests } from "../app/lib/request-ledger";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "150"));
const SHOW = Number(arg("show", "20"));
const TEST_CONV = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7";

const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
if (jstHour >= 9 && jstHour < 22 && !process.argv.includes("--night-check-off-for-test")) {
  console.error(`今は JST ${jstHour}時。DB の全件読みは 22時〜翌8時だけ（営業時間は重い読みをしない）`);
  process.exit(2);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が無い"); process.exit(2); }
const sb = createClient(url, key);

type Msg = { id: string; conversation_id: string; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null };
const EQUIP_WORD = /エアコン|冷暖房|設備|洗濯機|独立洗面|洗面台|バストイレ|追い焚き|追焚|浴室乾燥|コンロ|ガス|IH|オートロック|宅配|インターネット|ネット|Wi-?Fi|wifi|駐輪|駐車|収納|クローゼット|網戸|カーテン|照明|床暖/i;
const PICKUP_PROMISE = /ピックアップ|お探しさせて|お探し致し|探させて|お探しします|ご紹介させて/;
const CHECK_PROMISE = /確認させて|確認致し|確認いたし|交渉|問い合わせ|お問合せ|聞いてみ|確かめ/;
const POST_APPLY = /申込書|審査結果|審査通過|ご契約日|契約書/;
const mask = (s: string) => s.replace(/[^\s！!、。「」()（）]{1,10}(さん|様)/g, "〇〇$1").replace(/https?:\/\/\S+/g, "<URL>").replace(/\n+/g, " / ");

async function main(): Promise<void> {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  // ① お客様の発言を薄く読む（設備か探すの語を含む物だけ候補）
  const cands: Msg[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("messages").select("id, conversation_id, sender, text, created_at, is_aix_generated")
      .eq("sender", "customer").gte("created_at", since).order("created_at").range(from, from + 999);
    if (error) throw error;
    for (const m of (data ?? []) as Msg[]) if (m.conversation_id !== TEST_CONV && EQUIP_WORD.test(m.text ?? "")) cands.push(m);
    if (!data || data.length < 1000) break;
  }
  console.log(`候補（設備の語を含むお客様の発言）: ${cands.length}（${DAYS}日）`);

  const seenTurn = new Set<string>();
  const rows: Array<{ conv: string; at: string; brought: boolean; sentBefore: boolean; kind: string; cust: string; staff: string }> = [];
  for (const c of cands) {
    // ② 番の束: 前のスタッフの送信の後〜次のスタッフの送信の前のお客様の発言
    const { data: near } = await sb.from("messages").select("id, conversation_id, sender, text, created_at, is_aix_generated")
      .eq("conversation_id", c.conversation_id)
      .gte("created_at", new Date(Date.parse(c.created_at) - 6 * 3600_000).toISOString())
      .lte("created_at", new Date(Date.parse(c.created_at) + 24 * 3600_000).toISOString())
      .order("created_at").limit(60);
    const ms = (near ?? []) as Msg[];
    const i = ms.findIndex((m) => m.id === c.id); if (i < 0) continue;
    let s = i; while (s > 0 && ms[s - 1].sender === "customer") s--;
    let e = i; while (e + 1 < ms.length && ms[e + 1].sender === "customer") e++;
    const turnKey = `${c.conversation_id}:${ms[s].id}`; if (seenTurn.has(turnKey)) continue; seenTurn.add(turnKey);
    const bundle = ms.slice(s, e + 1).map((m) => m.text ?? "");
    const topics = new Set(splitRequests(bundle, ms[e].created_at).filter((x) => !x.deferred).map((x) => x.topic));
    // splitRequests は q034 を other,equipment と読む（探す依頼の「〜あったりしますか」は pickup にならない）。
    // two-stage の後回しは「ブレインが pickup を選んだ時」に効くので、番は equipment だけで採り、スタッフの実際の一手で分ける
    if (!topics.has("equipment")) continue;
    const staff: Msg[] = []; for (let k = e + 1; k < ms.length && ms[k].sender !== "customer" && staff.length < 4; k++) staff.push(ms[k]);
    if (!staff.length) continue;
    const custText = bundle.join("\n"), human = staff.filter((m) => !m.is_aix_generated).map((m) => m.text ?? "").join("\n");
    if (POST_APPLY.test(custText) || POST_APPLY.test(human)) continue;
    const brought = bundle.some((t) => /https?:\/\/|\[画像\]/.test(t));
    const { count: aixBefore } = await sb.from("messages").select("id", { count: "exact", head: true })
      .eq("conversation_id", c.conversation_id).neq("sender", "customer").eq("is_aix_generated", true).lt("created_at", ms[s].created_at);
    const pick = PICKUP_PROMISE.test(human), equipTalk = EQUIP_WORD.test(human), check = equipTalk && CHECK_PROMISE.test(human);
    const kind = staff[0].is_aix_generated ? "aix_first"
      : pick && check ? "both" : pick && equipTalk ? "pickup_answer" : pick ? "pickup_only" : check ? "equip_check_only" : equipTalk ? "equip_answer_only" : "other";
    rows.push({ conv: c.conversation_id.slice(0, 8), at: ms[s].created_at.slice(0, 16), brought, sentBefore: (aixBefore ?? 0) > 0, kind, cust: mask(custText).slice(0, 140), staff: mask(human).slice(0, 200) });
  }

  const tally = (f: (r: (typeof rows)[number]) => boolean) => {
    const t: Record<string, number> = {}; for (const r of rows.filter(f)) t[r.kind] = (t[r.kind] ?? 0) + 1; return t;
  };
  console.log(`\n設備の問いの番: ${rows.length}（うちスタッフが探す約束をした番 ${rows.filter((r) => /^(both|pickup_)/.test(r.kind)).length}）`);
  console.log(`  焦点（持ち込み無し・前に AIX で物件を送った）:`, tally((r) => !r.brought && r.sentBefore));
  console.log(`  持ち込み無し・前に AIX 無し:`, tally((r) => !r.brought && !r.sentBefore));
  console.log(`  持ち込みあり（10/13 の決定の範囲）:`, tally((r) => r.brought));
  console.log(`\n読み方: both＝両方を約束（q034 の竹内さんの形）／pickup_only＝設備に触れない（今の two-stage の後回しと同じ）／pickup_answer＝設備に答えて探す約束`);
  console.log(`  焦点で both＋pickup_answer が過半数なら、295行の後回しを「持ち込み無し」で外す案（既定 off のスイッチ）を竹内さんへ。件数だけで決めず下の本文を目で読む`);
  for (const r of rows.filter((r) => !r.brought && /^(both|pickup_)/.test(r.kind)).slice(0, SHOW)) {
    console.log(`\n[${r.kind}] ${r.conv} ${r.at} 前にAIX=${r.sentBefore ? "あり" : "なし"}\n  客: ${r.cust}\n  スタッフ: ${r.staff}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
