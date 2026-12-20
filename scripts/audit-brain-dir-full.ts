// scripts/audit-brain-dir-full.ts — W18（ブレインの方向の160字切り）を BRAIN_DIR_FULL で渡し直すと、切られて消えた手が書き手に届くかを数える（読むだけ・LLM なし）
// 2026-12-11 作業員D（統括役 01:11・竹内さん 12/11「ブレイン基準で連携して判断」）。当ては scripts/audit-brain-direction-loss.ts の W18 と同じ形（生成で消えた手・方向の中の位置 160字以降）。
//   数える物: ①方向のある番・160字を超える番・手が160字以降にある番 ②その番で on の渡し方に手が入る数 ③W18 で消えた手（送った文にはある）が on で渡る数
// 実行（夜）: npx tsx --env-file=.env.local scripts/audit-brain-dir-full.ts [--days=30] [--list] [--self-test]
import { createClient } from "@supabase/supabase-js";
import { brainDirForWriter, BRAIN_DIR_OLD_CUT } from "../app/lib/brain-dir-full";
import { lostHands, textHas, handPosInDirection, dirHands, type Hand } from "./lib/brain-direction-weakeners";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const TEST_IDS = new Set(["dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7"]);
type Row = { id: string; created_at: string; conversation_id: string | null; sent_reply: string | null; ai_draft: string | null; snap: Record<string, any> | null }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** 1番の当て（純関数）: 後ろの手・W18 の消えた手・on で渡るか */
export function judge(r: Row): { dirLen: number; lateHands: Hand[]; lateOn: Hand[]; w18: Hand[]; w18On: Hand[] } | null {
  const s = r.snap ?? {};
  const dir = String(s.brainReplyDirection ?? "");
  if (!dir) return null;
  const on = brainDirForWriter(dir, true);
  const late = dirHands(dir).filter((h) => h !== "accept" && handPosInDirection(h, dir) >= BRAIN_DIR_OLD_CUT);
  const inOn = (h: Hand) => handPosInDirection(h, on) >= 0;
  const draft = String(r.ai_draft ?? ""), sent = String(r.sent_reply ?? "");
  const raw = String((Array.isArray(s.postprocess?.rawGen) ? s.postprocess.rawGen[0] : "") ?? "");
  const w18 = draft && sent && raw && draft.length < 295
    ? lostHands(dir, draft, sent).filter((h) => !textHas(h, raw, dir) && handPosInDirection(h, dir) >= BRAIN_DIR_OLD_CUT) : [];
  return { dirLen: dir.length, lateHands: late, lateOn: late.filter(inOn), w18, w18On: w18.filter(inOn) };
}

function selfTest() {
  let bad = 0; const ok = (c: boolean, m: string) => { if (!c) { bad++; console.log(`✗ ${m}`); } };
  const dir = "お客様の1月入居のご希望を受け止め、先ほどお送りした〇〇のお部屋は1月のご入居に間に合う事をお伝えする。お客様が気にされている入居日の調整は管理会社へ確かめ、結果が出次第ご連絡すると伝える。あわせて現在の募集状況はお送りした通りで変わりがない事を一言添え、お客様の不安を残さない。申込の書類の流れは今は書かず、お客様のご返答を待つ形にする。最後にお客様のご都合に合わせて内覧の段取りをご案内する流れにする。";
  const r: Row = { id: "x", created_at: "", conversation_id: "c", ai_draft: "かしこまりました！！\n1月ご入居ですと間に合います😊！！", sent_reply: "かしこまりました！！\n1月ご入居ですと間に合います😊！！\nよろしければ一度お部屋ご内覧如何でしょうか！", snap: { brainReplyDirection: dir, postprocess: { rawGen: ["かしこまりました！！\n1月ご入居ですと間に合います😊！！"] } } };
  const j = judge(r)!;
  ok(j.lateHands.includes("viewing"), `内覧は160字以降（${j.lateHands}）`);
  ok(j.w18.includes("viewing") && j.w18On.includes("viewing"), `W18 の内覧が on で渡る（${j.w18}/${j.w18On}）`);
  ok(judge({ ...r, snap: {} }) === null, "方向なし");
  console.log(bad ? `✗ ${bad}件` : "✓ 全部"); if (bad) process.exit(1);
}

async function main() {
  if (flag("self-test")) return selfTest();
  const days = Math.max(1, Number(arg("days", "30")) || 30);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
  const from = new Date(Date.now() - days * 86400_000).toISOString();
  const rows: Row[] = [];
  for (let off = 0; ; off += 500) {
    const { data, error } = await sb.from("ai_reply_examples").select("id, created_at, conversation_id, sent_reply, ai_draft, snap:reply_context_snapshot")
      .gte("created_at", from).not("reply_context_snapshot", "is", null).order("created_at").range(off, off + 499);
    if (error) { console.log(`読めない: ${error.message}`); return; }
    rows.push(...((data ?? []) as Row[]).filter((r) => !TEST_IDS.has(String(r.conversation_id))));
    if ((data ?? []).length < 500) break;
  }
  let withDir = 0, over160 = 0, over600 = 0, lateN = 0, lateAllOn = 0, w18N = 0, w18OnN = 0;
  const lens: number[] = []; const ex: string[] = [];
  for (const r of rows) {
    const j = judge(r); if (!j) continue;
    withDir++; lens.push(j.dirLen);
    if (j.dirLen > BRAIN_DIR_OLD_CUT) over160++;
    if (j.dirLen > 600) over600++;
    if (j.lateHands.length) { lateN++; if (j.lateOn.length === j.lateHands.length) lateAllOn++; }
    if (j.w18.length) { w18N++; if (j.w18On.length === j.w18.length) w18OnN++; ex.push(`${String(r.conversation_id).slice(0, 8)}/${r.id.slice(0, 8)} ${r.created_at.slice(0, 16)} 手=${j.w18.join(",")} 渡る=${j.w18On.join(",") || "-"} 長さ=${j.dirLen}`); }
  }
  lens.sort((a, b) => a - b);
  const q = (p: number) => lens[Math.min(lens.length - 1, Math.floor(lens.length * p))] ?? 0;
  console.log(`=== BRAIN_DIR_FULL の当て（直近${days}日・送った例 ${rows.length}）===`);
  console.log(`方向のある番 ${withDir}・160字超 ${over160}（${withDir ? Math.round((over160 / withDir) * 100) : 0}%）・600字超 ${over600}・方向の長さ 中央 ${q(0.5)}／9割 ${q(0.9)}／最大 ${lens[lens.length - 1] ?? 0}`);
  console.log(`手が160字以降にある番 ${lateN} → on で全部の手が渡る ${lateAllOn}`);
  console.log(`W18（160字以降の手が生成で消え、送った文にはある）${w18N}番 → on で渡る ${w18OnN}`);
  if (flag("list")) for (const e of ex) console.log(`  ${e}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
