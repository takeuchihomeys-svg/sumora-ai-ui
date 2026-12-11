// scripts/exam-aix-text-movein-build.ts — AIX の文の試験に「物件確認した→物件について→入居日について」（about_move_in）の問題を足す（読むだけ・LLM なし）
//
// 2026-12-11 晩 作業員C（統括役: 「AIX の文の試験に入居日についての問題が無い」の続き）。
//   入居日について の押下（aix_usage_logs の check_pattern=about_move_in）は 12/10 からで本番にまだ無い → 押下からは作れない。
//   代わりに、お客様が物件の入居日を聞いてスタッフが答えた実送信（下の SPECS・ピッカーの値は送った文から読んだ値）から作る。
//   正解（gold）は竹内さんの型（送った文の字ではない）:
//     空室（KB b2bcbbe4・12/11 16:20）: 挨拶／はい！！（「〇日に入れますか」の形で間に合う時だけ）／[物件名][号室][時期]でのご入居可能です😊！！／申込の1行
//     空室で希望より遅い（12/11 夜の竹内さんの答え）: 最短の時期だけ伝える「[物件名][号室]は最短で[時期]からのご入居となります！！」＋申込の1行
//     居住中・退去予定（12/10 竹内さんの指示 1cff5e4f・aix-check-about.aboutMoveInTemplate）: 確認させて頂きました／退去予定日／最短で〜からご入居頂ける予定／誘導
//   正解の「はい」「遅い」は人が読んで決めた（コードの判定から作らない＝試験がコードの読み違いを見つけられるように）。
//   会話は送った通の前で切り・申込の書類の手前で切り（申込以降の会話は使わない）・名前は YUMA・maskPII。個人の値の関所を通らない番は落とす。
// 実行: npx tsx --env-file=.env.local scripts/exam-aix-text-movein-build.ts [--qfile=movein-about.json]
//   流す（統括役が積む）: scripts/exam-aix-text.ts --qfile=movein-about.json --switch=AIX_MOVEIN_ABOUT_PICKER=on --label=…（off と on を --vs で比べる）
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { isTestConversation } from "../app/lib/test-conversations";
import { cutBeforeApplicationMaterial, applicationMaterialReason, piiValueSignal } from "../app/lib/test-pii-guard";
import { screeningSensitiveSignal } from "../app/lib/screening-sensitive";
import { maskPII } from "../app/lib/pii-mask";
import { questionHash, goldUnusable, type AixQuestion } from "./lib/exam-aix-text";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const OUT = join(examCacheRoot(), "aix-text-exam", arg("qfile", "movein-about.json"));
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");

const HELLO = "YUMAさん\nお世話になっております！！";
const APPLY_1211 = "お気に召されましたらお部屋お申込みさせていただきます！！";
const APPLY_1210 = "YUMAさん良ければ先にお申込みでお部屋を抑えてからご内覧もできます😊！！\nお申込みはいかがでしょうか！！";

type Spec = {
  /** 答えた通（messages.id） */ src: string;
  type: "空室" | "空室・遅い" | "居住中" | "退去予定";
  prop: string; room?: string; status: "空室" | "居住中" | "退去予定"; vacate?: string; timing: string; guidance: "申込" | "内覧";
  /** 人が読んだ: 「〇日に入れますか」の形で間に合う＝はい */ yes?: boolean;
  why: string;
};
const pr = (s: Spec) => `${s.prop}${s.room ? `${s.room}号室` : ""}`;
const SPECS: Spec[] = [
  // 空室（竹内さんの型 12/11）
  { src: "63a0a444-3b60-451e-b641-1d4f3b9274b7", type: "空室", prop: "KSレジデンス上新庄", room: "303", status: "空室", timing: "12月下旬", guidance: "申込", yes: true, why: "竹内さんが型に選んだ実物（12/30 に入れますか→12月下旬で間に合う）" },
  { src: "764bbc1b-873c-4933-a29f-598f16cdd203", type: "空室", prop: "エグゼ大阪 BAY CITY", status: "空室", timing: "即入居可", guidance: "申込", yes: false, why: "「何日入居になりますか」「最短で！」＝日を指す問いではない→はい無し・即入居" },
  { src: "f2b81b33-b40e-41c1-961e-7f45365748e5", type: "空室", prop: "S-RESIDENCE難波大国町domina", room: "207", status: "空室", timing: "即入居可", guidance: "申込", yes: false, why: "「入居可能日いつ頃ですか」＝はい無し・審査通過次第＝即入居" },
  // 空室で希望より遅い（最短の時期だけ）: 本番150日で使える実送信が無い（12/11 晩に探した: M's Ring Grande 2dc3348c は希望が最初の条件の文だけで直前15通に問いが無い・BLANCOSTA 1191b1eb は別の物件の問いへの答えと混ざる）＝作らない（作り事の問題にしない）
  // 退去予定（12/10 の型）
  { src: "4b92c7ca-f64a-4e97-9573-65feeb20ee2c", type: "退去予定", prop: "Luxe難波WEST", room: "403", status: "退去予定", vacate: "10月末", timing: "11月中旬〜下旬", guidance: "申込", why: "10/31 入居可能でしょうか→10月末退去予定で11月中旬〜下旬（竹内さんの実送信）" },
  { src: "3ed16f50-35a6-47df-8b16-72bd5217301e", type: "退去予定", prop: "Park Lane Minami", status: "退去予定", vacate: "9月29日", timing: "10月下旬", guidance: "申込", why: "別の方が契約しない場合いつ入居可能ですか→9月29日退去予定で10月下旬（竹内さんの実送信）" },
  { src: "6a8a3506-3f49-4523-a3f3-1cffc5a29e9e", type: "退去予定", prop: "ボーチェ", status: "退去予定", vacate: "11月末", timing: "12月中旬", guidance: "申込", why: "何日から入居可能かお調べ頂けますか→今月末退去予定で12月中旬（竹内さんの実送信・11ad1dd1 は申込以降で落ちた）" },
];

function goldOf(s: Spec): string {
  if (s.status === "空室") {
    const main = s.type === "空室・遅い" ? `${pr(s)}は最短で${s.timing}からのご入居となります！！`
      : /即|すぐ/.test(s.timing) ? `${pr(s)}すぐにご入居可能です😊！！` : `${pr(s)}${s.timing}でのご入居可能です😊！！`;
    return `${HELLO}\n\n${s.yes ? "はい！！\n" : ""}${main}\n\n${APPLY_1211}`;
  }
  const statusLine = s.vacate ? `現在お住まいの方がいらっしゃり${s.vacate}退去予定となっております！！` : "現在お住まいの方がいらっしゃるお部屋となっております！！";
  return `${HELLO}\n${pr(s)}のご入居日につきまして確認させて頂きました！！\n${statusLine}\n最短で${s.timing}からご入居頂ける予定となります！！\n${APPLY_1210}`;
}

type Msg = { id: string; conversation_id: string; sender: string; text: string | null; image_url: string | null; created_at: string; is_aix_generated: boolean | null };
const ms = (s: string) => Date.parse(s);

(async () => {
  mkdirSync(join(examCacheRoot(), "aix-text-exam"), { recursive: true });
  const questions: AixQuestion[] = [];
  const drops: string[] = [];
  for (const s of SPECS) {
    const { data: m0 } = await sb.from("messages").select("id, conversation_id, sender, text, created_at, staff_writer").eq("id", s.src).maybeSingle();
    const m = m0 as (Msg & { staff_writer: string | null }) | null;
    if (!m) { drops.push(`${s.src.slice(0, 8)} 送った通が無い`); continue; }
    if (isTestConversation(m.conversation_id)) { drops.push(`${s.src.slice(0, 8)} 試験の会話`); continue; }
    // 申込を始めた会話（申込フォーマット・申込の確認を押した後）は対象外
    const { data: ap } = await sb.from("aix_usage_logs").select("created_at").eq("conversation_id", m.conversation_id).eq("aix_type", "application_push").in("app_sub_mode", ["format", "confirm"]).lte("created_at", m.created_at).limit(1);
    if ((ap ?? []).length) { drops.push(`${s.src.slice(0, 8)} 申込以降`); continue; }
    const { data: conv } = await sb.from("conversations").select("customer_name").eq("id", m.conversation_id).maybeSingle();
    const { data: rows } = await sb.from("messages").select("id, conversation_id, sender, text, image_url, created_at, is_aix_generated").eq("conversation_id", m.conversation_id).lt("created_at", m.created_at).order("created_at", { ascending: false }).limit(40);
    const all = ((rows ?? []) as Msg[]).reverse().filter((x) => ms(x.created_at) < ms(m.created_at) - 1000);
    const cut = cutBeforeApplicationMaterial(all);
    if (cut.cutAt !== null) { drops.push(`${s.src.slice(0, 8)} 書類が前にある`); continue; }
    const callNames = new Set<string>();
    for (const x of all) if (x.sender !== "customer") { const mm = (x.text ?? "").match(/^([^\s\n、。！!]{1,8})さん/); if (mm) callNames.add(mm[1]); }
    const names = [...new Set([String((conv as { customer_name?: string } | null)?.customer_name ?? ""), ...callNames].map((n) => n.trim()).filter((n) => n.length >= 2 && n !== "YUMA"))].sort((a, b) => b.length - a.length);
    const mask = (t: string) => { let r = String(t ?? ""); for (const n of names) r = r.split(n).join("YUMA"); r = maskPII(r).replace(/お客様さん/g, "YUMAさん"); return r.replace(/https?:\/\/\S+/g, "〈URL〉").replace(/0\d{1,3}-?\d{2,4}-?\d{3,4}/g, "〈電話〉"); };
    const recent = cut.kept.slice(-15).map((x) => ({ sender: x.sender === "customer" ? "customer" : "staff", text: x.image_url && !(x.text ?? "").trim() ? "[画像]" : mask(x.text ?? ""), createdAt: x.created_at, rawCreatedAt: x.created_at, isAix: !!x.is_aix_generated }));
    const texts = recent.map((r) => r.text);
    const bad = texts.map((t) => applicationMaterialReason(t) ?? piiValueSignal(t) ?? (screeningSensitiveSignal(t)?.category ?? null)).find(Boolean);
    if (bad) { drops.push(`${s.src.slice(0, 8)} 個人の値・書類・審査の事情（${bad}）`); continue; }
    if (!recent.some((r) => r.sender === "customer")) { drops.push(`${s.src.slice(0, 8)} お客様の発言が無い`); continue; }
    const body: Record<string, unknown> = {
      action: "property_check_result", account: "sumora", conversation_id: "YUMA", customer_name: "YUMA", recent_messages: recent,
      conversation_match: false, check_pattern: "about_move_in",
      about_move_in_prop_name: s.prop, ...(s.room ? { about_move_in_room_no: s.room } : {}), about_move_in_status: s.status,
      ...(s.vacate ? { about_move_in_vacate_date: s.vacate } : {}), about_move_in_timing: s.timing, about_move_in_guidance: s.guidance,
    };
    const gold = goldOf(s);
    const gu = goldUnusable(gold);
    if (gu) { drops.push(`${s.src.slice(0, 8)} 正解が使えない（${gu}）`); continue; }
    const q0 = {
      id: `property_check_result:aix:movein-${s.src.slice(0, 8)}`, aixType: "property_check_result", button: "物件確認した", picker: `about_move_in・${s.type}`, kind: "aix" as const, route: "aix/action" as const,
      body, gold, inputText: [...texts, JSON.stringify({ ...body, recent_messages: undefined })].join("\n"), at: m.created_at, src: s.src,
    };
    // 参考: 実際に送った文（伏せ済み・採点には使わない）と、人が読んだ型の理由
    questions.push({ ...q0, hash: questionHash(q0), goldSent: mask(m.text ?? ""), goldWhy: s.why, writer: m.staff_writer } as AixQuestion);
  }
  writeFileSync(OUT, JSON.stringify({ made: new Date().toISOString(), since: "movein-about-specs", quota: {}, questions }, null, 1));
  const by: Record<string, number> = {};
  for (const q of questions) by[q.picker ?? "-"] = (by[q.picker ?? "-"] ?? 0) + 1;
  console.log(`問題 ${questions.length}（型 ${SPECS.length}）→ ${OUT}`);
  for (const [k, v] of Object.entries(by)) console.log(`  ${k}: ${v}`);
  console.log(`落とした: ${drops.join("・") || "なし"}`);
})().catch((e) => { console.error(e); process.exit(1); });
