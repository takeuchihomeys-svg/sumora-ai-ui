// 2026-12-10 作業員C（統括役・竹内さん 12/10 夕「読み取りの改善は他でもちゃんと応用して出来るのか このようなことコツコツとなくしていけば」）
//   お客様の意図を語で読む網の言い換え漏れを数える（今日の外れ4つ: 見積もりいただきたい／初期費用ゼロ／トイレ風呂別／最短の入居はいつ）。
//   1 網の一覧: .claude/exam-cache/intent-nets/inventory-customer.json（inventory.js が app/ から自動で抜いた・お客様の文を読む網）
//   2 60日のお客様の発言に DeepSeek で意図の札（個人情報は伏せる・申込以降の番は外す・テスト会話は外す）
//   3 網ごとに「札あり×網なし（取りこぼし）」「札なし×網あり（誤って当たり）」、意図ごとに「どの網も当たらない札あり」を数え、言い方の例を出す
//   夜だけ（全件読み）・費用の上限 --cap-usd（既定 1）。使い方:
//   npx tsx --env-file=.env.local scripts/audit-intent-nets.ts --days=60 --out=.claude/exam-cache/intent-nets/label-1210.json [--limit=N] [--cap-usd=1]
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { deepseekJson, cost, maskForLlm } from "./lib/aix-eval-common";
import { isTestConversation } from "../app/lib/test-conversations";
import { loadTurnApplicationRecords } from "../app/lib/turn-application-gate-server";
import { turnApplicationReason } from "../app/lib/turn-application-gate";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const days = Number(arg("days") ?? 60), cap = Number(arg("cap-usd") ?? 1), limit = Number(arg("limit") ?? 0);
const out = arg("out") ?? ".claude/exam-cache/intent-nets/label.json";
const INV = arg("inventory") ?? ".claude/exam-cache/intent-nets/inventory-customer.json";
const BATCH = 25;

export const LABELS: Record<string, string> = {
  estimate_request: "見積書・初期費用の見積を頼む（〜の見積もりほしい・いただきたい・出せますか）",
  cost_question: "費用・家賃・初期費用・いくらかを聞く／費用の希望を言う（初期費用ゼロ・抑えたい）",
  move_in: "入居の時期・日・最短いつ入れるかを言う／聞く",
  viewing: "内覧・内見をしたい／日程を聞く・決める・変える",
  apply_intent: "申し込みたい・この部屋に決めたい・押さえたい",
  ack: "了承・分かりました・お願いします（中身の無い受け）",
  thanks: "お礼（ありがとうございます）",
  cancel_decline: "やめる・見送る・キャンセル・他で決めた・今回はいい",
  condition_change: "探す条件を言う・足す・変える（エリア・家賃・間取り・設備・トイレ風呂別 等）",
  wait_hold: "待って・考えます・後で連絡します・保留",
  positive: "気に入った・良い・興味がある（物件への前向き）",
  property_ref: "特定の物件を送る・指す（URL・画像・物件名・号室・こちらの物件）",
  question: "何かを聞いている（話題を問わず・？や〜ですか・〜でしょうか・ありますか 等。他の札と重ねてよい）",
  phone: "電話がほしい・電話できる時間・電話に出られない",
  screening: "審査・保証人・保証会社・収入・職業の話",
};
const CAT_TO_LABEL: Record<string, string> = {
  "見積の依頼": "estimate_request", "費用の質問": "cost_question", "入居日": "move_in", "内覧": "viewing", "申込の意思": "apply_intent",
  "了承": "ack", "お礼": "thanks", "キャンセル・見送り": "cancel_decline", "条件・条件の変更": "condition_change", "待って・保留": "wait_hold",
  "前向き・気に入り": "positive", "物件の指し": "property_ref", "質問": "question", "連絡・電話": "phone", "審査・保証": "screening",
};

/** 源の文から正規表現の字面を1つ読む（/…/flags）。読めない物（new RegExp・式）は null */
export function readRegexLiteral(src: string): RegExp | null {
  const s = src.trimStart();
  if (s[0] !== "/") return null;
  let i = 1, inClass = false;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") { i++; continue; }
    if (c === "\n") return null;
    if (inClass) { if (c === "]") inClass = false; continue; }
    if (c === "[") { inClass = true; continue; }
    if (c === "/") break;
  }
  if (i >= s.length) return null;
  const body = s.slice(1, i);
  const flags = (s.slice(i + 1).match(/^[a-z]*/) ?? [""])[0].replace(/g|y/g, "");
  try { return new RegExp(body, flags); } catch { return null; }
}

type Net = { name: string; file: string; line: number; cat: string; label: string; re: RegExp };
function loadNets(repo: string): { nets: Net[]; unread: string[] } {
  const inv = JSON.parse(readFileSync(INV, "utf8")) as Array<{ name: string; file: string; line: number; cat: string }>;
  const nets: Net[] = [], unread: string[] = [];
  const cache = new Map<string, string>();
  for (const r of inv) {
    const label = CAT_TO_LABEL[r.cat];
    if (!label) continue;
    const fp = path.join(repo, r.file);
    if (!cache.has(fp)) cache.set(fp, existsSync(fp) ? readFileSync(fp, "utf8") : "");
    const src = cache.get(fp)!;
    const m = new RegExp(`const\\s+${r.name}\\s*(?::\\s*RegExp\\s*)?=\\s*`).exec(src);
    const re = m ? readRegexLiteral(src.slice(m.index + m[0].length)) : null;
    if (!re) { unread.push(`${r.name}（${r.file}:${r.line}）`); continue; }
    nets.push({ name: r.name, file: r.file, line: r.line, cat: r.cat, label, re });
  }
  return { nets, unread };
}

/** お客様が書いた言葉だけ（画像の読み・こちらのフォームの貼り返しは外す） */
export function ownWords(text: string): string {
  return String(text ?? "").replace(/\[(?:画像|動画|ファイル)\][\s\S]*$/u, "").replace(/_{5,}[\s\S]*$/u, "").trim();
}

const SYS = `あなたは賃貸の仲介会社に届いたお客様の LINE の発言に、意図の札を付ける係です。
札（複数可・無ければ空）:
${Object.entries(LABELS).map(([k, v]) => `- ${k}: ${v}`).join("\n")}
各発言について、当てはまる札と、その札の根拠になったお客様の言い方（原文のまま・短く）を返す。推測で札を足さない。
出力は JSON: {"items":[{"i":番号,"labels":["…"],"spans":{"札":"言い方"}}]}`;

(async () => {
  const repo = process.cwd();
  const { nets, unread } = loadNets(repo);
  console.log(`網 ${nets.length}（読めない ${unread.length}）`);
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const rows: Array<{ conversation_id: string; text: string; created_at: string }> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("messages").select("conversation_id,text,created_at").eq("sender", "customer").gte("created_at", since).order("created_at").range(from, from + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as typeof rows));
    if (!data || data.length < 1000) break;
  }
  // 申込以降・テスト・言葉の無い通を外す
  const recCache = new Map<string, Awaited<ReturnType<typeof loadTurnApplicationRecords>>>();
  const items: Array<{ conv: string; at: string; own: string }> = [];
  let gated = 0;
  for (const r of rows) {
    if (isTestConversation(r.conversation_id)) continue;
    const own = ownWords(r.text);
    if (own.replace(/\s/g, "").length < 2) continue;
    if (!recCache.has(r.conversation_id)) recCache.set(r.conversation_id, await loadTurnApplicationRecords(sb as never, r.conversation_id));
    if (turnApplicationReason(recCache.get(r.conversation_id), r.created_at, { allowAfterReject: true })) { gated++; continue; }
    items.push({ conv: r.conversation_id, at: r.created_at, own: own.slice(0, 400) });
    if (limit && items.length >= limit) break;
  }
  console.log(`お客様の通 ${rows.length}・申込以降で外した ${gated}・札を付ける ${items.length}`);

  const labeled: Array<{ conv: string; at: string; own: string; labels: string[]; spans: Record<string, string> }> = [];
  for (let b = 0; b < items.length; b += BATCH) {
    if (cost.usd >= cap) { console.log(`費用の上限 $${cap} で止めた（${b}/${items.length}）`); break; }
    const chunk = items.slice(b, b + BATCH);
    const user = chunk.map((x, k) => `${k + 1}. ${maskForLlm(x.own, []).replace(/\n+/g, " ／ ")}`).join("\n");
    const j = await deepseekJson(SYS, user, 2500);
    const got = Array.isArray(j?.items) ? (j!.items as Array<{ i: number; labels?: string[]; spans?: Record<string, string> }>) : [];
    for (const g of got) {
      const x = chunk[(g.i ?? 0) - 1];
      if (!x) continue;
      labeled.push({ ...x, labels: (g.labels ?? []).filter((l) => l in LABELS), spans: g.spans ?? {} });
    }
    if ((b / BATCH) % 20 === 0) console.log(`  ${b + chunk.length}/${items.length} $${cost.usd.toFixed(3)}`);
  }

  // 数える
  const perNet = nets.map((n) => {
    let hit = 0, miss = 0, fp = 0, pos = 0;
    const missEx: string[] = [], fpEx: string[] = [];
    for (const x of labeled) {
      const on = n.re.test(x.own), lab = x.labels.includes(n.label);
      if (lab) pos++;
      if (on && lab) hit++;
      else if (lab && !on) { miss++; }
      else if (on && !lab) { fp++; if (fpEx.length < 6) fpEx.push(x.own.replace(/\s+/g, " ").slice(0, 70)); }
    }
    return { name: n.name, file: `${n.file}:${n.line}`, label: n.label, hit, miss, fp, pos, fpEx, missEx };
  });
  const perLabel = Object.keys(LABELS).map((l) => {
    const ns = nets.filter((n) => n.label === l);
    const pos = labeled.filter((x) => x.labels.includes(l));
    const none = pos.filter((x) => !ns.some((n) => n.re.test(x.own)));
    return { label: l, nets: ns.length, pos: pos.length, noneHit: none.length, ex: none.slice(0, 15).map((x) => x.spans[l] ?? x.own.replace(/\s+/g, " ").slice(0, 60)) };
  });
  writeFileSync(out, JSON.stringify({ days, labeled: labeled.length, cost: cost.usd, perLabel, perNet, unread, sample: labeled.slice(0, 50).map((x) => ({ at: x.at, labels: x.labels, spans: x.spans })) }, null, 1));
  console.log(`\n札 ${labeled.length}通・$${cost.usd.toFixed(3)}（${cost.calls}回）`);
  console.log("\n意図ごと: どの網も当たらない札あり（言い換え漏れの候補）");
  for (const p of perLabel.sort((a, b) => b.noneHit - a.noneHit)) console.log(`  ${p.label}: 札 ${p.pos}・網 ${p.nets}本・どれも当たらない ${p.noneHit}  例: ${p.ex.slice(0, 5).join(" ／ ")}`);
  console.log("\n網ごと（誤って当たりの多い順・上位20）");
  for (const n of [...perNet].sort((a, b) => b.fp - a.fp).slice(0, 20)) console.log(`  ${n.name}（${n.label}）当たり ${n.hit}・取りこぼし ${n.miss}/${n.pos}・誤り ${n.fp}  例: ${n.fpEx.slice(0, 3).join(" ／ ")}`);
})().catch((e) => { console.error(e); process.exit(1); });
