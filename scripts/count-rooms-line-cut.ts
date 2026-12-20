// scripts/count-rooms-line-cut.ts — 読むだけ（作業員D 12/10・IMAGE_READ_ROOMS の試験の②）: 送った物件の1行（sentImageFactsLine・160字で切る）に帖数が入った時に、駅・現況が落ちるかを本番の facts で数える（帖数は間取りごとの典型の値で入れる・LLM なし・DB は読むだけ）
import { createClient } from "@supabase/supabase-js";
import { sentImageFactsLine } from "../app/lib/sent-props-text";
const ROOMS: Record<string, Array<{ name: string; jo: number }>> = {
  "1R": [{ name: "洋室", jo: 7.5 }], "1K": [{ name: "洋室", jo: 7.5 }], "1DK": [{ name: "DK", jo: 7 }, { name: "洋室", jo: 6.5 }],
  "1LDK": [{ name: "LDK", jo: 11.5 }, { name: "洋室", jo: 6.5 }], "2K": [{ name: "洋室", jo: 6 }, { name: "和室", jo: 4.5 }],
  "2DK": [{ name: "DK", jo: 7 }, { name: "洋室", jo: 6 }, { name: "和室", jo: 6 }], "2LDK": [{ name: "LDK", jo: 12.5 }, { name: "洋室", jo: 6.5 }, { name: "洋室", jo: 5.5 }],
  "3LDK": [{ name: "LDK", jo: 14.5 }, { name: "洋室", jo: 6.5 }, { name: "洋室", jo: 6 }, { name: "洋室", jo: 5.5 }],
};
async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const { data, error } = await sb.from("sent_image_properties").select("facts, source").not("facts", "is", null).gte("facts_read_at", new Date(Date.now() - 30 * 86400_000).toISOString()).limit(1000);
  if (error) throw new Error(error.message);
  const rows = (data ?? []).filter((r) => !String(r.source ?? "").startsWith("aix_log:") && !(r.facts as Record<string, unknown>)?.backfill);
  let n = 0, withRooms = 0, over = 0, lostStation = 0, lostStatus = 0, lostAny = 0, lostStationBase = 0, lostStatusBase = 0;
  const lens: number[] = [];
  for (const r of rows) {
    const f = r.facts as Record<string, unknown>;
    const plan = String(f.floor_plan ?? "").toUpperCase().replace(/\s/g, "");
    const rooms = ROOMS[plan]; if (!rooms) continue;
    n++;
    const base = sentImageFactsLine(f) ?? "";
    const on = sentImageFactsLine({ ...f, rooms }) ?? "";
    withRooms++;
    const st = typeof f.station === "string" && f.station ? String(f.station) : null;
    const ss = typeof f.status === "string" && f.status ? `現況:${f.status}` : null;
    if (st && !base.includes(st)) lostStationBase++;
    if (ss && !base.includes(ss)) lostStatusBase++;
    const ls = !!st && base.includes(st) && !on.includes(st);
    const lt = !!ss && base.includes(ss) && !on.includes(ss);
    if (ls) lostStation++; if (lt) lostStatus++; if (ls || lt) lostAny++;
    lens.push(on.length); if (on.length >= 160) over++;
  }
  lens.sort((a, b) => a - b);
  console.log(JSON.stringify({ rows: rows.length, judged: n, on_len_p50: lens[Math.floor(lens.length / 2)], on_len_max: lens[lens.length - 1], on_hit160: over, lost_station: lostStation, lost_status: lostStatus, lost_any: lostAny, base_already_lost_station: lostStationBase, base_already_lost_status: lostStatusBase }));
}
main().catch((e) => { console.error(e); process.exit(1); });
