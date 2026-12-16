// scripts/yuma-simple-rec-gen.ts — YUMA で物件オススメ【シンプル】の文を**送らずに**作り、竹内さんの形の物差し（simpleFormShape）で測る
//
// 2026-12-16 W2（KB 2b64e02e・SIMPLE_REC_TAKEUCHI_FORM の off/on の比べ）。手順書 memory/test_protocol_brain.md の通り:
//   開発サーバを LLM_TEST_MODE=deepseek-all（＋SIMPLE_REC_TAKEUCHI_FORM=off か on）で起動して回す。最終だけ LLM_TEST_FINAL_CLAUDE=1。
//   送信はしない（/api/aix/action は文を返すだけ）。会話は YUMA だけ。資料の画像は竹内さんがシンプルで送った物件の資料（お客様の情報は無い）。
//
// 実行: SIM_BASE=http://localhost:3310 npx tsx --env-file=.env.local scripts/yuma-simple-rec-gen.ts --label=off --n=2 --out=<json>
import { requireTestServer } from "./lib/dev-server-test-guard";
import { createClient } from "@supabase/supabase-js";
import * as fs from "fs";
import { simpleFormShape } from "../app/lib/simple-rec-form";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const Y = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7";
const BASE = process.env.SIM_BASE ?? "http://localhost:3310";
const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const N = Number(arg("n", "2"));
const LABEL = arg("label", "run");
const OUT = arg("out", "");
const ONLY = arg("only", "");
const IMG = "https://wfwsmwxakhyxobytszoq.supabase.co/storage/v1/object/public/property-images/aix/";

// 竹内さんの実送信（物件の資料と送った文・物件名は募集の名前）
type Scene = { key: string; image: string; hasEstimate: boolean; sent: string };
const SCENES: Scene[] = [
  { key: "eb72", image: IMG + "eb72d9fe-6ec1-43fe-9c43-01b626ffb9a7/1797398661175_0_bth3c.jpg", hasEstimate: false,
    sent: "🌟堀江サン・ユー 502号室\n\n（オススメポイント）\n・家賃90,000円・管理費10,000円（家賃管理費込100,000円）\n・リノベーション物件(室内綺麗です）\n・長堀鶴見緑地線「ドーム前千代崎」駅徒歩4分・「西長堀」駅徒歩9分\n・2DK・専有面積45.53㎡（リビング・洋室）\n・3口ガスコンロ・シーリングライト・TVモニター付インターホン完備\n・オートロック・防犯カメラ付きで安心" },
  { key: "2cb0", image: IMG + "2cb0feb7-b1c2-4af4-8731-6fee0d8d4119/1794120412496_w617t.jpg", hasEstimate: true,
    sent: "🌟セレニテ難波西アリエ 0204\n\n（オススメポイント）\n・家賃97,000円・管理費10,200円（合計107,200円）\n・敷金礼金なし、初期費用をかなり抑えることが出来ます！！\n・1LDK（リビング8.1帖・洋室2.3帖）・専有面積28.60㎡\n・2026年9月築の新築\n・オートロック・宅配ボックス完備\n・浴室乾燥機付き\n・千日前線「桜川」徒歩8分\n・インターネット使用料不要\n\n🌟最大限割引しました初期費用の御見積書同封させて頂きました！" },
  { key: "fd24", image: IMG + "fd241181-e946-47f3-85e8-5044a21c80e6/1792578975561_k7eie.jpg", hasEstimate: false,
    sent: "🌟ロンド・エーデルワイス 105号室\n\n（オススメポイント）\n・家賃100,000円・管理費10,000円（合計110,000円）\n・間取り：2LDK（リビング10.4帖、洋室6.0帖・洋室4.5帖）\n・専有面積47.23㎡\n・千日前線「南巽」徒歩11分\n・角部屋のお部屋です\n・浴室乾燥機・追い焚き・独立洗面台など水回り設備充実\n・敷地内駐車場あり（15,000円）\n・インターネット無料" },
];

async function main() {
  await requireTestServer(BASE, "yuma-simple-rec-gen");
  const { data: c } = await sb.from("conversations").select("account, customer_name, status").eq("id", Y).single();
  const cc = c as { account: string; customer_name: string; status: string };
  if (cc.customer_name !== "YUMA") throw new Error("not YUMA");
  const { data: ms } = await sb.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", Y).order("created_at", { ascending: false }).limit(15);
  const recent = ((ms ?? []) as Array<Record<string, unknown>>).reverse().map((m) => ({ sender: String(m.sender), text: String(m.text ?? ""), createdAt: String(m.created_at), rawCreatedAt: String(m.created_at), isAix: !!m.is_aix_generated }));
  const rows: Array<Record<string, unknown>> = [];
  for (const sc of SCENES.filter((s) => !ONLY || ONLY.split(",").includes(s.key))) {
    for (const isNew of [false, true]) {
      for (let i = 0; i < N; i++) {
        const t0 = Date.now();
        const r = await fetch(`${BASE}/api/aix/action`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
          action: "property_recommendation", account: cc.account ?? "sumora", conversation_id: Y, customer_name: "YUMA", recent_messages: recent, conversation_status: cc.status,
          image_url: sc.image, simple_mode: true, is_new_arrival: isNew, has_estimate: sc.hasEstimate, skip_confirmation: true,
        }), signal: AbortSignal.timeout(240_000) });
        const j = await r.json().catch(() => ({})) as Record<string, unknown>;
        const text = String(j.message_text ?? "");
        const shape = simpleFormShape(text);
        rows.push({ label: LABEL, scene: sc.key, isNew, i, status: r.status, sec: (Date.now() - t0) / 1000, text, shape, sentShape: simpleFormShape(sc.sent) });
        console.log(`\n[${LABEL} ${sc.key} new=${isNew} #${i + 1}] ${r.status} ${text.length}字 ${JSON.stringify({ ...shape, openingLines: shape.openingLines.length, closingAfter: shape.closingAfter.length })}\n${text}`);
      }
    }
  }
  const keys = ["starFirst", "heading", "allBullets", "rentFirst", "rentTotal", "layoutLabel", "stationKagi", "emoji"] as const;
  const sum: Record<string, number> = { n: rows.length };
  for (const row of rows) { const s = row.shape as Record<string, unknown>; for (const k of keys) if (s[k]) sum[k] = (sum[k] ?? 0) + 1; if ((s.closingAfter as string[]).length) sum.closing = (sum.closing ?? 0) + 1;
    const op = s.openingLines as string[]; if (op.length) sum[row.isNew ? "opening_new" : "opening_notnew"] = (sum[row.isNew ? "opening_new" : "opening_notnew"] ?? 0) + 1; }
  console.log(`\n=== ${LABEL} 集計`, JSON.stringify(sum));
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ label: LABEL, sum, rows }, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
