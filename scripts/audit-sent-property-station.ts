// scripts/audit-sent-property-station.ts — お客様が送ってきた物件の「駅が ?」の原因を分ける（読むだけ・LLM なし・軽い読み・2026-12-08 作業員A）
//   送ってきた物件（画像の書き起こし・URL の共有文）ごとに、factsFromPropertyText / factsFromShareText が駅を取れたかを見て、取れていない物を分ける:
//     A 資料に駅が無い（書き起こしに「駅」「徒歩N分」も正本の駅名も無い＝室内の写真・間取り図だけ・URL だけの共有）＝読みの欠け
//     B 資料に駅があるのに取れていない（「駅」「徒歩」か正本の駅名がある）＝取り出しの穴。B は駅の周りの一節を出して目で読む
//   名前は出さない（会話は頭8字）。物件の資料の一節だけを出す（個人情報の線 customerImagePropertyGate を通った物だけ）
// 実行: npx tsx --env-file=.env.local scripts/audit-sent-property-station.ts [--days=30] [--max=40]
import { createClient } from "@supabase/supabase-js";
import { customerImagePropertyGate, factsFromPropertyText, factsFromShareText, propertyUrlsIn } from "../app/lib/customer-sent-property";
import { loadStationTokenIndex } from "../app/lib/desired-area-stations-server";
import { stationTokenOf } from "../app/lib/station-token-index";
import { portalSiteOf, readPortalPage } from "../app/lib/portal-page-read";
const arg = (k: string, d: number) => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d);
type Row = { conversation_id: string; text: string | null; image_type: string | null; created_at: string };
(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const idx = await loadStationTokenIndex(sb as never);
  if (!idx) throw new Error("駅の表が読めない");
  const since = new Date(Date.now() - arg("days", 30) * 864e5).toISOString();
  const { data } = await sb.from("messages").select("conversation_id, text, image_type, created_at").eq("sender", "customer").gte("created_at", since)
    .or("text.ilike.%【物件の資料】%,text.ilike.%【物件の画面%,text.ilike.%suumo.jp%,text.ilike.%homes.co.jp%,text.ilike.%athome.co.jp%,text.ilike.%chintai.net%,text.ilike.%nifty.com%")
    .order("created_at", { ascending: false }).limit(arg("max", 40) * 10);
  const rows = (data ?? []) as Row[];
  const changed: string[] = [];
  const count = { changed: 0, items: 0, ok: 0, A_image: 0, A_url: 0, B: 0, gate_out: 0 };
  const bSamples: string[] = [], aSamples: string[] = [];
  const urlSite: Record<string, number> = {}, urlOnly: Array<{ url: string; at: string; cid: string }> = [];
  // 正本の駅名が文の中にあるか（2〜8字の切れ端を表で引く・完全一致だけ）
  const stationWordIn = (t: string) => {
    for (const w of t.normalize("NFKC").split(/[\s、,・/／|｜()（）「」:：【】\[\]]+/)) {
      const x = w.replace(/駅.*$/, "");
      if (x.length >= 2 && x.length <= 8 && stationTokenOf(x, idx)) return x;
    }
    return null;
  };
  for (const r of rows) {
    const text = String(r.text ?? "");
    let body: string | null = null, kind: "image" | "url";
    if (/^\s*\[画像\]/.test(text)) {
      const g = customerImagePropertyGate(text, r.image_type);
      if (!g.ok) { count.gate_out++; continue; }
      body = g.body; kind = "image";
    } else if (propertyUrlsIn(text).length) {
      body = text.split("\n").filter((l) => !/https?:\/\//.test(l) && !/^\s*by\s+SUUMO\s*$/i.test(l)).join("\n"); kind = "url";
    } else continue;
    count.items++;
    const f = kind === "image" ? factsFromPropertyText(body) : factsFromShareText(text);
    // 2026-12-08 案2/案3 の前後: 駅の表を渡した時（SENT_PROPERTY_STATION_READ on）の駅と比べ、変わった物を目で読む
    const f2 = kind === "image" ? factsFromPropertyText(body, { idx }) : factsFromShareText(text, { idx });
    if (f2.station !== f.station) {
      count.changed++;
      const tt = body.normalize("NFKC"); const at2 = f2.station ? tt.indexOf(f2.station) : -1;
      changed.push(`${r.conversation_id.slice(0, 8)} [${kind}] ${f.station ?? "?"} → ${f2.station ?? "?"} 「${(at2 >= 0 ? tt.slice(Math.max(0, at2 - 25), at2 + 25) : tt.slice(0, 50)).replace(/\s+/g, " ")}」`);
    }
    if (f.station) { count.ok++; continue; }
    const t = body.normalize("NFKC");
    const hasEki = /駅|徒歩\s*\d|歩\s*\d{1,2}\s*分/.test(t);
    const sw = stationWordIn(t);
    if (hasEki || sw) {
      count.B++;
      const at = t.search(/駅|徒歩|歩\s*\d/);
      const around = at >= 0 ? t.slice(Math.max(0, at - 30), at + 30) : t.slice(Math.max(0, t.indexOf(sw!) - 20), t.indexOf(sw!) + 30);
      if (bSamples.length < 25) bSamples.push(`${r.conversation_id.slice(0, 8)} [${kind}] 駅名=${sw ?? "-"} 「${around.replace(/\s+/g, " ")}」`);
    } else {
      if (kind === "image") count.A_image++; else {
        count.A_url++;
        for (const u of propertyUrlsIn(text)) { const st = portalSiteOf(u) ?? "other"; urlSite[st] = (urlSite[st] ?? 0) + 1; urlOnly.push({ url: u, at: r.created_at, cid: r.conversation_id }); }
      }
      if (aSamples.length < 12) aSamples.push(`${r.conversation_id.slice(0, 8)} [${kind}] 「${t.replace(/\s+/g, " ").slice(0, 70)}」`);
    }
  }
  console.log(JSON.stringify(count));
  console.log("\n── 案2/案3 で駅が変わった物（前 → 後） ──"); for (const c of changed) console.log(c);
  console.log("URL だけの共有の内訳（サイト別）", JSON.stringify(urlSite));
  // 本番は会話ごとに新しい SUUMO の URL 2件だけページを読む（customer-sent-property-server の PAGE_MAX）。それより古い URL は駅が ? のまま
  const perConv = new Map<string, Set<string>>();
  for (const x of urlOnly.filter((x) => portalSiteOf(x.url) === "suumo")) { const s0 = perConv.get(x.cid) ?? new Set<string>(); s0.add(x.url); perConv.set(x.cid, s0); }
  let inWin = 0, outWin = 0; for (const v of perConv.values()) { inWin += Math.min(2, v.size); outWin += Math.max(0, v.size - 2); }
  console.log(`SUUMO の URL（重ねない）: 会話 ${perConv.size}・本番で読む2件の枠の中 ${inWin}・枠の外 ${outWin}`);
  // --pages=N: URL だけの共有のうち SUUMO を N 件まで本番と同じ readPortalPage で読み、駅が取れるか（公開のページだけ・既定 0）
  const nPages = arg("pages", 0);
  if (nPages > 0) {
    const pr: Record<string, number> = {};
    for (const { url } of urlOnly.filter((x) => portalSiteOf(x.url) === "suumo").slice(0, nPages)) {
      const pg = await readPortalPage(url, { timeoutMs: 5000 });
      const k = `${pg.status}:${pg.station ? "駅あり" : "駅なし"}`; pr[k] = (pr[k] ?? 0) + 1;
    }
    console.log("SUUMO のページを読んだ結果", JSON.stringify(pr));
  }
  console.log("\n── B 資料に駅があるのに取れていない ──"); for (const s of bSamples) console.log(s);
  console.log("\n── A 資料に駅が無い（例） ──"); for (const s of aSamples) console.log(s);
})().catch((e) => { console.error(e); process.exit(1); });
