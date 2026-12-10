// scripts/audit-meet-start-from-offer.ts — 待ち合わせの開始時刻の読み（meet-start-from-offer.ts）の誤り0の数え（LLM なし・読むだけ）
//
// 2026-12-10 作業員L2代目（統括役の直しの3）:
//   こちらが枠（日＋時間の幅）を出した文 → 次のお客様の番 → その後 12時間以内のこちらの「待ち合わせ」の文の日時（＝正解）と比べる。
//   - 誤り: 読みが ok なのに、待ち合わせの日時と食い違う（0 でなければ段は上げない）
//   - 待ち合わせ無し: 読みが ok なのに、こちらが待ち合わせを送っていない（お客様が問い返した等・誤りではないが中身を目で読む）
//   - 取りこぼし: 読みが決めないのに、待ち合わせが送られた（理由ごとに数える）
// ⚠ 重い読み（期間の枠の文を全部）。9〜22時は --ids= だけ（会話を指定）で回す。
// 実行: npx tsx --env-file=.env.local scripts/audit-meet-start-from-offer.ts --days=60 [--ids=effba46a,...] [--list]
import { createClient } from "@supabase/supabase-js";
import { meetStartFromTurn, meetStartMark, type MeetStartReading } from "../app/lib/meet-start-from-offer";
import { jstParts } from "../app/lib/jst-date";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const DAYS = Number(arg("days") ?? 30);
const IDS = (arg("ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const LIST = process.argv.includes("--list");
const HOUR = 3_600_000;

type Msg = { conversation_id: string; sender: string; text: string | null; created_at: string };
const SLOT_RX = "[0-9]{1,2}:[0-9]{2}[[:space:]]*[〜~～ー-]";
const MEET_RE = /待ち合わせ|待合せ|現地エントランス/;

/** こちらの待ち合わせの文の日時（'MM-DD' と 'HH:MM'）。「12/11 13:00に…待ち合わせ」「明日13:00〜ご案内」 */
function meetTruth(text: string, atMs: number): { md: string; start: string } | null {
  const t = text.normalize("NFKC");
  if (!MEET_RE.test(t)) return null;
  const m = t.match(/(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\([月火水木金土日]\))?\s*(\d{1,2}):(\d{2})/);
  if (m) return { md: `${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`, start: `${m[3].padStart(2, "0")}:${m[4]}` };
  const r = t.match(/(明日|本日|今日)\s*(\d{1,2}):(\d{2})/);
  if (r) {
    const p = jstParts(atMs + (r[1] === "明日" ? 24 * HOUR : 0));
    return { md: `${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`, start: `${r[2].padStart(2, "0")}:${r[3]}` };
  }
  return null;
}

async function pageAll<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

(async () => {
  const hour = jstParts(Date.now()).hour;
  if (!IDS.length && hour >= 9 && hour < 22) {
    console.error("9〜22時は全件の読みをしません（--ids= で会話を指定するか、22時後に）");
    process.exit(2);
  }
  const sinceIso = new Date(Date.now() - DAYS * 24 * HOUR).toISOString();
  let convIds: string[] = [];
  if (IDS.length) {
    for (const id8 of IDS) {
      const { data } = await sb.from("conversations").select("id").gte("id", `${id8}-0000-0000-0000-000000000000`).lte("id", `${id8}-ffff-ffff-ffff-ffffffffffff`).limit(1);
      if (data?.[0]) convIds.push(data[0].id as string);
    }
  } else {
    const offers = await pageAll<{ conversation_id: string }>((f, t) =>
      sb.from("messages").select("conversation_id").eq("sender", "staff").gte("created_at", sinceIso).filter("text", "match", SLOT_RX).order("created_at").range(f, t));
    convIds = [...new Set(offers.map((o) => o.conversation_id))];
  }
  console.log(`会話 ${convIds.length}（${DAYS}日）`);

  const tally = { turns: 0, ok: 0, okRight: 0, okWrong: 0, okNoMeet: 0, missed: 0 };
  const byReason = new Map<string, { n: number; meet: number }>();
  const byHow = new Map<string, { n: number; right: number; wrong: number }>();
  const rows: string[] = [];

  for (const cid of convIds) {
    const msgs = await pageAll<Msg>((f, t) =>
      sb.from("messages").select("conversation_id,sender,text,created_at").eq("conversation_id", cid).gte("created_at", sinceIso).order("created_at").range(f, t));
    const list = msgs.filter((m) => (m.text ?? "").trim());
    for (let i = 0; i < list.length; i++) {
      // こちらの連投（前のお客様の文の後）→ お客様の番
      if (list[i].sender === "customer" || (i > 0 && list[i - 1].sender !== "customer")) continue;
      let j = i;
      while (j < list.length && list[j].sender !== "customer") j++;
      if (j >= list.length) break;
      const staffRun = list.slice(i, j);
      const staffText = staffRun.map((m) => m.text).join("\n");
      if (!new RegExp(SLOT_RX.replace("[[:space:]]", "\\s")).test(staffText.normalize("NFKC"))) continue;
      let k = j;
      while (k < list.length && list[k].sender === "customer") k++;
      const custRun = list.slice(j, k);
      const custAt = Date.parse(custRun[custRun.length - 1].created_at);
      const r: MeetStartReading = meetStartFromTurn({
        staffText, staffAtMs: Date.parse(staffRun[0].created_at),
        customerText: custRun.map((m) => m.text).join("\n"), customerAtMs: custAt,
      });
      // 正解: お客様の番の後 12時間以内・次のお客様の番の前までのこちらの待ち合わせの文
      let truth: { md: string; start: string } | null = null;
      for (let x = k; x < list.length && list[x].sender !== "customer"; x++) {
        const at = Date.parse(list[x].created_at);
        if (at - custAt > 12 * HOUR) break;
        truth = meetTruth(list[x].text ?? "", at);
        if (truth) break;
      }
      tally.turns++;
      const conv8 = cid.slice(0, 8);
      const when = custRun[0].created_at.slice(0, 16);
      if (r.reason === "ok") {
        tally.ok++;
        const how = `${r.timeHow}.${r.dayHow}`;
        const h = byHow.get(how) ?? { n: 0, right: 0, wrong: 0 };
        h.n++;
        if (!truth) { tally.okNoMeet++; if (LIST) rows.push(`待ち合わせ無し ${conv8} ${when} ${meetStartMark(r)}`); }
        else if (truth.md === r.ymd!.slice(5) && truth.start === r.start) { tally.okRight++; h.right++; }
        else { tally.okWrong++; h.wrong++; rows.push(`✕誤り ${conv8} ${when} 読み ${meetStartMark(r)} ／ 実際 ${truth.md}T${truth.start}`); }
        byHow.set(how, h);
      } else {
        const b = byReason.get(r.reason) ?? { n: 0, meet: 0 };
        b.n++;
        if (truth) { b.meet++; tally.missed++; if (LIST) rows.push(`取りこぼし(${r.reason}) ${conv8} ${when} 実際 ${truth.md}T${truth.start}`); }
        byReason.set(r.reason, b);
      }
      i = k - 1;
    }
  }
  console.log(`枠の後のお客様の番 ${tally.turns}`);
  console.log(`読めた ${tally.ok}: 待ち合わせと一致 ${tally.okRight}・✕食い違い ${tally.okWrong}・待ち合わせ無し ${tally.okNoMeet}`);
  for (const [k, v] of byHow) console.log(`  ${k}: ${v.n}（一致 ${v.right}・食い違い ${v.wrong}）`);
  console.log(`決めない ${tally.turns - tally.ok}（そのうち待ち合わせが送られた＝取りこぼし ${tally.missed}）`);
  for (const [k, v] of [...byReason].sort((a, b) => b[1].n - a[1].n)) console.log(`  ${k}: ${v.n}（待ち合わせ送信 ${v.meet}）`);
  for (const r of rows) console.log(r);
})();
