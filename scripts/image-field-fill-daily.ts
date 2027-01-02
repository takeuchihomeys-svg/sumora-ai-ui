/**
 * 画像の種類ごとの欄の埋まりを quality_daily に書く（2026-11-21 作業員G・台帳 #505 の子・LLM なし）
 *   決まりは app/lib/image-field-fill.ts。前の日（JST）に入った行だけを読む（軽い）。夜の便・N の毎朝の1枚（scripts/self-improve.ts）が読む。
 *
 *   npx tsx --env-file=.env.local scripts/image-field-fill-daily.ts            # 数えて出すだけ
 *   npx tsx --env-file=.env.local scripts/image-field-fill-daily.ts --write    # quality_daily に書く（source=scripts/image-field-fill-daily.ts）
 *   --day=2026-11-20 で日を指定（既定は前の日）
 */
import { supabase } from "../app/lib/supabase-server";
import { customerFillMetrics, sentFillMetrics, counterKitchenAgreement, FILL_MIN_N, type CustomerRow, type SentRow } from "../app/lib/image-field-fill";
import { thinDayRowsFor, THIN_DAY_FAMILIES } from "../app/lib/quality-thin-day"; // 2027-01-02 作業員W2（#2255）: 材料の足りない日は <族>:_thin の1行

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? null;
const write = process.argv.includes("--write");
const jstDay = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);

(async () => {
  const day = arg("day") ?? jstDay(Date.now() - 864e5);
  const from = new Date(Date.parse(`${day}T00:00:00+09:00`)).toISOString();
  const to = new Date(Date.parse(`${day}T00:00:00+09:00`) + 864e5).toISOString();
  const [{ data: cust, error: e1 }, { data: sent0, error: e2 }] = await Promise.all([
    supabase.from("customer_image_records").select("kind, property_name, room_no, rent_yen, madori, area_sqm, station, walk_min, age_years").gte("created_at", from).lt("created_at", to).limit(2000),
    supabase.from("sent_image_properties").select("image_url, channel, source, property_name, room_no, facts").gte("created_at", from).lt("created_at", to).limit(5000),
  ]);
  if (e1 || e2) throw new Error((e1 ?? e2)!.message);
  let sent = sent0;
  // 2026-11-22 作業員G（#509）: 見積書の画像（image_details.kind=estimate）はこちらの画像の欄の埋まりから除く（間取り・築年が無いのが正しい）
  {
    const urls = ((sent ?? []) as Array<{ image_url?: string }>).map((r) => r.image_url).filter((u): u is string => !!u);
    const est = new Set<string>(), prop = new Set<string>();
    for (let i = 0; i < urls.length; i += 100) {
      const { data: d } = await supabase.from("image_details").select("image_url, kind").in("kind", ["estimate", "property"]).in("image_url", urls.slice(i, i + 100));
      for (const r of (d ?? []) as Array<{ image_url: string; kind: string }>) (r.kind === "estimate" ? est : prop).add(r.image_url);
    }
    // 2026-11-23 作業員G（統括役 案1）: 写真など＝書き写しの読みが物件の資料として無く、値（facts）も1つも無い画像も「元が無い」として除く
    const rows = (sent ?? []) as Array<{ image_url?: string; facts?: unknown }>;
    const isPhoto = (r: { image_url?: string; facts?: unknown }) => !prop.has(r.image_url ?? "") && (r.facts == null || (typeof r.facts === "object" && Object.keys(r.facts as object).filter((k) => !["src", "model"].includes(k)).length === 0));
    const photoN = rows.filter((r) => !est.has(r.image_url ?? "") && isPhoto(r)).length;
    sent = rows.filter((r) => !est.has(r.image_url ?? "") && !isPhoto(r)) as typeof sent;
    if (est.size || photoN) console.log(`見積書の画像 ${est.size}枚・写真など（読みも値も無い）${photoN}枚を除いた`);
  }
  // 2026-11-22 作業員G（#587）: カウンターキッチンの文字の札と画像の読みの食い違い（画像で読んだ行だけ）
  const { data: pk, error: e3 } = await supabase.from("property_pickups").select("id, ck_text:equipment->facts->counter_kitchen->>s, ck_image:image_facts->counter_kitchen")
    .gte("created_at", from).lt("created_at", to).not("image_facts->counter_kitchen", "is", null).limit(2000);
  if (e3) throw new Error(e3.message);
  const ck = counterKitchenAgreement(((pk ?? []) as Array<{ id: number; ck_text: string | null; ck_image: unknown }>)
    .map((r) => ({ id: r.id, text: r.ck_text, image: r.ck_image === true ? true : r.ck_image === false ? false : null })));
  if (ck.mismatchIds.length || ck.imageOnlyIds.length) console.log(`カウンターキッチン: 食い違い ${ck.mismatchIds.join(",") || "—"}・図だけで有る ${ck.imageOnlyIds.join(",") || "—"}（目の監査へ: scripts/counter-kitchen-image-audit.ts --topic=counter_kitchen_v2 --ids=…）`);
  // 2026-11-23 作業員G（台帳 #477・届きの数）: カウンターキッチンを希望して文字の札では分からない（unlisted）行のうち、画像の読みが付いた割合
  //   image_reach:counter_kitchen … value＝読みが付いた割合・n＝希望して unlisted の行（希望が無い日は書かない）
  const { data: want, error: e4 } = await supabase.from("property_pickups").select("id, ck_image:image_facts->counter_kitchen")
    .gte("created_at", from).lt("created_at", to).contains("equipment", { match: [{ key: "counter_kitchen", result: "unlisted" }] }).limit(2000);
  if (e4) throw new Error(e4.message);
  const wantRows = (want ?? []) as Array<{ id: number; ck_image: unknown }>;
  const reach = wantRows.length ? [{ metric: "image_reach:counter_kitchen", value: Math.round((wantRows.filter((r) => r.ck_image === true || r.ck_image === false).length / wantRows.length) * 1000) / 1000, n: wantRows.length }] : [];
  const metrics = [...customerFillMetrics((cust ?? []) as CustomerRow[]), ...sentFillMetrics((sent ?? []) as SentRow[]), ...ck.metrics, ...reach];
  console.log(`${day}（JST）: お客様の画像 ${(cust ?? []).length}枚・こちらの画像 ${(sent ?? []).length}枚 → 物差し ${metrics.length}行`);
  for (const m of metrics) console.log(`  ${m.metric}  ${(m.value * 100).toFixed(0)}%  n=${m.n}`);
  // 2027-01-02 作業員W2（#2255・統括役の頼み B）: 12/30〜01/01 は画像が種類ごとに5枚未満で1行も書かず、流れの点検が「image_fill は 12-29 から止まった」と赤にした（書き手は毎朝動いていた）。
  //   書く行の無い族に「材料の足りない日」の1行（<族>:_thin・value は null・n＝材料の数）を残し、止まった書き手と見分ける（app/lib/quality-thin-day.ts）。
  //   本物の行の書き方は前のまま（別の upsert）。同じ日に後から本物の行が書かれても、族の止まりと読み手は本物の行を先に見る（_thin は消さなくてよい）
  const SRC = "scripts/image-field-fill-daily.ts";
  const thin = [
    ...thinDayRowsFor({ families: ["image_fill"], rows: metrics, day, source: SRC, inputN: (cust ?? []).length + (sent ?? []).length, min: FILL_MIN_N, why: THIN_DAY_FAMILIES.image_fill.why }),
    ...thinDayRowsFor({ families: ["image_mismatch"], rows: metrics, day, source: SRC, inputN: (pk ?? []).length, min: 1, why: THIN_DAY_FAMILIES.image_mismatch.why }),
    ...thinDayRowsFor({ families: ["image_reach"], rows: metrics, day, source: SRC, inputN: wantRows.length, min: 1, why: THIN_DAY_FAMILIES.image_reach.why }),
  ];
  if (thin.length) console.log(`材料の足りない日: ${thin.map((r) => `${r.metric}（材料 ${r.n}）`).join("・")}`);
  if (write && (metrics.length || thin.length)) {
    const rows = metrics.map((m) => ({ day, metric: m.metric, scope: "all", value: m.value, n: m.n, source: SRC }));
    if (rows.length) {
      const { error } = await supabase.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
      if (error) throw new Error(`quality_daily: ${error.message}`);
    }
    if (thin.length) {
      const { error } = await supabase.from("quality_daily").upsert(thin, { onConflict: "day,metric,scope" });
      if (error) throw new Error(`quality_daily（材料の足りない日）: ${error.message}`);
    }
    console.log(`quality_daily に ${rows.length}行${thin.length ? `・材料の足りない日 ${thin.length}行` : ""}`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
