// scripts/watch-image-read-rooms.ts — IMAGE_READ_ROOMS を上げた後、画像の読みの他の欄の空き率が前の日と変わっていないかを見る（読むだけ・DB に書かない）
// 2026-12-09 作業員D（統括役の決め 12/09）: Vision の指示に1行足すので「記録だけ」とは扱わない。pct:50 → 次の朝にこれで空き率が変わっていなければ all。
//   使い方: npx tsx --env-file=.env.local scripts/watch-image-read-rooms.ts --since=<上げた時刻 ISO> [--hours=24] [--drop=10] [--min=30] [--force]
//   前の窓 = since の前の hours 時間 ／ 後の窓 = since から hours 時間（今まで）。sent_image_properties.facts_read_at で切る。
//   pct:50 の時は後の窓に off の会話も混ざる＝差は半分に薄まる（下がりの印は半分でも出るよう既定 10pt）。
//   DB を読むのは22時〜8時（JST）だけ（営業時間の重い読みを避ける・--force で外す）。
//   終わりのコード: 0＝変わらない／2＝下がった欄がある（統括役へ・all にしない）／3＝数が足りず判定しない
import { createClient } from "@supabase/supabase-js";
import { fillRates, compareFill, isBackfillRow, type FactsRow } from "./lib/image-read-fill";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const since = arg("since");
const hours = Number(arg("hours") ?? 24), drop = Number(arg("drop") ?? 10), minN = Number(arg("min") ?? 30);
const force = process.argv.includes("--force");

async function main() {
  if (!since || isNaN(Date.parse(since))) { console.error("--since=<ISO> が要る（IMAGE_READ_ROOMS を上げた時刻）"); process.exit(1); }
  const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (!force && jstHour >= 8 && jstHour < 22) { console.error(`今は JST ${jstHour}時＝営業時間。DB は22時〜8時に読む（--force で外す）`); process.exit(1); }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const t0 = Date.parse(since), h = hours * 3600_000;
  const win = async (from: number, to: number): Promise<FactsRow[]> => {
    const out: FactsRow[] = [];
    for (let off = 0; ; off += 1000) {
      const { data, error } = await sb.from("sent_image_properties").select("facts, source").not("facts", "is", null)
        .gte("facts_read_at", new Date(from).toISOString()).lt("facts_read_at", new Date(to).toISOString())
        .order("facts_read_at", { ascending: true }).range(off, off + 999);
      if (error) throw new Error(error.message);
      out.push(...((data ?? []) as FactsRow[]));
      if (!data || data.length < 1000) break;
    }
    return out;
  };
  // 2026-12-10 作業員D（統括役の頼み）: 読み直しの行（source が aix_log:*・facts.backfill）は外す（--with-backfill で外さない）
  const withBf = process.argv.includes("--with-backfill");
  const rawB = await win(t0 - h, t0), rawA = await win(t0, Math.min(t0 + h, Date.now()));
  const keep = (rs: FactsRow[]) => (withBf ? rs : rs.filter((r) => !isBackfillRow(r)));
  console.log(`読み直しの行を${withBf ? "含めた" : "外した"}: 前 ${rawB.length - keep(rawB).length}行・後 ${rawA.length - keep(rawA).length}行`);
  const before = fillRates(keep(rawB));
  const after = fillRates(keep(rawA));
  const r = compareFill(before, after, drop, minN);
  console.log(`前の窓 n=${before.n}（rooms あり ${before.rooms}）／後の窓 n=${after.n}（rooms あり ${after.rooms}）`);
  for (const d of r.diffs) console.log(`${d.flag ? "⚠" : " "} ${d.key.padEnd(18)} ${(d.before * 100).toFixed(1).padStart(5)}% → ${(d.after * 100).toFixed(1).padStart(5)}%  (${d.diffPt >= 0 ? "+" : ""}${d.diffPt}pt)`);
  if (!r.judged) { console.log(`判定しない（どちらかの窓が ${minN} 件未満）`); process.exit(3); }
  if (r.flagged.length) { console.log(`下がった欄: ${r.flagged.join("・")}（${drop}pt 以上）→ all にしない・統括役へ`); process.exit(2); }
  console.log("空き率は変わっていない（下がりが " + drop + "pt 以上の欄なし）");
}
main().catch((e) => { console.error(String(e?.message ?? e)); process.exit(1); });
