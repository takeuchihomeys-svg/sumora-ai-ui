// app/lib/material-priority.ts — 読み手（本番のブレイン）の材料に優先順位を付ける（純関数・DB/LLM なし・台帳 #747・MATERIAL_PRIORITY・既定 off）
// 2026-11-26 作業員L（竹内さん 11/25 夜「ちゃんと読み手に優先順位つけたらより質あがるのでは？」「統括ブレインなぜできるようになっていないのか・連携が弱いのかな？」
//   「ここの統括のところ優先度かなり上げる・統括をちゃんとできなければいけない」・統括役の割り振り・作業員A と形を合意）
//   今は材料の行が場面に関係なく足した順に並ぶ。統括の入口（conductor_intake）が読んだ重点（focus_read.focus）と、AIX の番と見たか・地図の駅があるかから
//   「まず見る3つ」を選び、その行だけを材料の先頭の【まず見る】の塊に移す（統括→ブレインの連携）。残りは今の順のまま。行の中身は1文字も変えない。
//   入口が間に合わない番（返す前の待ちの内に答えが無い）と off の時は今の並び。道を引っぱらない置き方（q406・q065 の教訓）: 塊の見出しは「先に目を通す」だけで、
//   「この順で決めよ」とは書かない（ブレインに決め直しはさせない）。
//   単位は material_marks のキー（1行ごと・作業員A と合意）。行は brain-core が足す時に { key, text, from } で登録する（登録の無い行は動かない）。
//   切替: MATERIAL_PRIORITY=off（既定）／shadow（選ぶだけ・並べ替えない・記録 meta.material_priority）／on（並べ替える・入口を最大 4秒待つ）
// テスト: app/lib/__tests__/material-priority.test.ts

import { stagedOnGlobal } from "./staged-global"; // 2026-12-09 作業員F（統括役の頼み）: on の段を段の表で読む
type Env = Record<string, string | undefined>;
export type MaterialPriorityMode = "off" | "shadow" | "on";
export function materialPriorityMode(env: Env = typeof process !== "undefined" ? process.env : {}): MaterialPriorityMode {
  const v = (env.MATERIAL_PRIORITY ?? "").trim().toLowerCase();
  // 2026-11-26 統括役の決め: 既定 shadow（記録だけ・入口の答えを待たない・材料は動かさない・digest.mpr の当たりを数える）。止める MATERIAL_PRIORITY=off
  // 2026-12-09 作業員F（統括役の頼み）: 段の表で読む。3段の物は「on の段」だけを段の表（名前 MATERIAL_PRIORITY・既定 off）で上げ下げし、
  //   on の段に入らない番は今の既定（shadow）・env の =off は off のまま。env の =on は表の all と同じ（stageOf が =on を all と読む）＝表が空なら今と1字も同じ
  if (stagedOnGlobal("MATERIAL_PRIORITY", env)) return "on";
  return v === "off" ? "off" : "shadow";
}
/** 選び方の版（表を変えたら上げる・記録に残る） */
// 2026-11-26 作業員A（統括役の頼み・#744 の分かれ目で見直し）: mp-v2＝AIX の番に探す約束の後のお礼を足し、約束の番の並びを 確認の約束の流れ→探す約束の後のお礼→今果たせる物 に
export const MATERIAL_PRIORITY_VERSION = "mp-v2";

/** from: cs＝お客様の状態の塊・route＝地図の塊・intake＝入口の統括に渡した行（2026-11-26 作業員L・ブレインの材料の文には無い＝控えの行として数えるだけで動かさない） */
export type MaterialBlock = { key: string; text: string; from: "cs" | "route" | "intake" };

/**
 * 重点（入口の focus_read.focus）ごとに、先に見る行のキー（左ほど先）。v1 は作業員A の案（11/25 夜）と check-order の竹内さんの確認の順の型から:
 *   約束を作る・果たす番は確認の約束の流れ／果たせる物を先、答える番は今答えられる材料を先、締め・提案は地図の駅と逆算の計画を先
 */
export const FOCUS_FIRST_KEYS: Readonly<Record<string, readonly string[]>> = {
  answer: ["now_fulfillable", "info_fill", "check_promise_flow"],
  promise_make: ["check_promise_flow", "pickup_promise_flow", "now_fulfillable", "pickup_why"],
  promise_keep: ["check_promise_flow", "pickup_promise_flow", "now_fulfillable", "pickup_why"],
  ease: ["ack_confirm", "topic_state"],
  close: ["station_state", "route_backplan", "now_fulfillable"],
  propose: ["pickup_why", "station_state", "route_backplan"],
  relation: ["ack_confirm", "topic_state"],
};
/** 入口が AIX の番と見た時に先に足す行（確認の約束の流れ＝作業員A の #744 の分かれ目） */
const AIX_FIRST_KEYS = ["check_promise_flow", "pickup_promise_flow", "aix_boundary"] as const; // 2026-11-26 作業員A: AIX と返信の境目（#688）も AIX の番に
/** 地図の駅がある番に足す行 */
const STATION_KEYS = ["station_state", "route_backplan"] as const;

/** 「まず見る3つ」を選ぶ（入口の答えが無ければ空＝今の並び） */
export function pickFirstKeys(o: { focus: string | null | undefined; saysAix: boolean; hasStation: boolean; available: readonly string[]; max?: number }): { keys: string[]; why: string } {
  const max = o.max ?? 3;
  if (!o.focus) return { keys: [], why: "入口の答えが無い" };
  const avail = new Set(o.available);
  const order = [...(o.saysAix ? AIX_FIRST_KEYS : []), ...(FOCUS_FIRST_KEYS[o.focus] ?? []), ...(o.hasStation ? STATION_KEYS : [])];
  const keys: string[] = [];
  for (const k of order) if (avail.has(k) && !keys.includes(k)) { keys.push(k); if (keys.length >= max) break; }
  return { keys, why: `重点 ${o.focus}${o.saysAix ? "・AIX の番" : ""}${o.hasStation ? "・駅あり" : ""}` };
}

/** 選んだ行を材料の先頭の【まず見る】の塊へ移す（行の中身は変えない・見つからない行は動かさない） */
export function applyMaterialPriority(o: { cs: string; route: string; blocks: readonly MaterialBlock[]; keys: readonly string[]; why: string }): { cs: string; route: string; moved: string[] } {
  let cs = o.cs, route = o.route;
  const lead: string[] = [];
  const moved: string[] = [];
  for (const k of o.keys) {
    const b = o.blocks.find((x) => x.key === k && x.text.trim());
    if (!b || b.from === "intake") continue;
    const src = b.from === "route" ? route : cs;
    const i = src.indexOf(b.text);
    if (i < 0) continue;
    const next = (src.slice(0, i) + src.slice(i + b.text.length)).replace(/\n{3,}/g, "\n\n");
    if (b.from === "route") route = next; else cs = next;
    lead.push(b.text.trim());
    moved.push(k);
  }
  if (!lead.length) return { cs: o.cs, route: o.route, moved: [] };
  const head = `【まず見る（統括の入口の読み: ${o.why}）】\n${lead.join("\n")}`;
  return { cs: `${head}\n\n${cs.replace(/^\n+/, "")}`, route, moved };
}

// ── 2026-12-16 作業員W3（台帳 #747 の棚卸し・統括役の頼み）: shadow の後追いの選び（MATERIAL_PRIORITY_SHADOW_LATE・既定 off・記録だけ）──
//   本番を読んだ（12/16 夜）: 30日の mpr のある判断 602 のうち 600 が「mp-v2|s|-||」＝入口の答えが間に合わず「まず見る3つ」を選べていない。
//   shadow は入口を 0 秒だけ待つ（材料を動かさないので待たない）ため、物差し mp:shadow_hit は 11/27〜12/12 ずっと番 0（7日・スタッフ全員にしても 0）＝on の判断の材料が作れない。
//   → shadow の時だけ、入口の答えが後から来たら同じ選び方（pickFirstKeys）で選び直して記録に残す（ready の印は l＝後追い）。材料の文・並び・待ちは変えない。
export function materialPriorityShadowLateOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("MATERIAL_PRIORITY_SHADOW_LATE", env);
}
/** 後から来た入口の答えで、shadow の記録の行に「まず見る3つ」を足す（間に合っていた・選び済み・答えが無い時は何もしない・動かしたキーは空のまま） */
export function fillLatePick(rec: { mode: MaterialPriorityMode; ready: boolean; late?: boolean; keys: string[]; moved: string[]; why: string } | null | undefined, focus: string | null | undefined, o: { saysAix: boolean; hasStation: boolean; available: readonly string[] }): boolean {
  if (!rec || rec.mode !== "shadow" || rec.ready || rec.keys.length || !focus) return false;
  const p = pickFirstKeys({ focus, saysAix: o.saysAix, hasStation: o.hasStation, available: o.available });
  if (!p.keys.length) return false;
  rec.keys = p.keys; rec.late = true; rec.why = `${p.why}・後追い`;
  return true;
}

/** brain-core からの1呼び出し（TS2563 のため brain-core には分岐を置かない）: shadow で入口が間に合わなかった番だけ、答えが届いたら後追いで選ぶ。待たない・投げない */
export function shadowLatePick(rec: { mode: MaterialPriorityMode; ready: boolean; late?: boolean; keys: string[]; moved: string[]; why: string } | null | undefined, intake: Promise<{ answer?: unknown } | null> | null | undefined, blocks: readonly MaterialBlock[], hasStation: boolean, env?: Env): void {
  if (!rec || rec.mode !== "shadow" || rec.ready || rec.keys.length || !intake || !materialPriorityShadowLateOn(env)) return;
  const available = blocks.map((b) => b.key);
  void intake.then(async (r) => {
    const a = (r?.answer ?? null) as { focus_read?: { focus?: string | null } | null } | null;
    if (!a) return;
    const { intakeSaysAix } = await import("./conductor-intake");
    fillLatePick(rec, a.focus_read?.focus ?? null, { saysAix: intakeSaysAix(a as never), hasStation, available });
  }).catch(() => { /* 記録だけ */ });
}

/** 記録の1行（digest.mpr）: 版|mode|入口の答えが間に合ったか（r＝間に合った・l＝後追いで選んだ・-＝選べない）|選んだキー|動かしたキー */
export function materialPriorityDigest(r: { mode: MaterialPriorityMode; ready: boolean; late?: boolean; keys: readonly string[]; moved: readonly string[] } | null | undefined): string | null {
  if (!r || r.mode === "off") return null;
  return `${MATERIAL_PRIORITY_VERSION}|${r.mode[0]}|${r.ready ? "r" : r.late ? "l" : "-"}|${r.keys.join(",")}|${r.moved.join(",")}`;
}

/**
 * 物差し②「選んだ行をブレインの判断が使ったか」の目印（キー → 判断の digest から決める・作業員A と朝に埋める表・v1 は決まった物だけ）。
 *   true＝使った・false＝使わなかった・null＝この番では決められない
 */
export const USED_MARKERS: Readonly<Record<string, (d: Record<string, unknown>) => boolean | null>> = {
  // 2026-11-26 作業員A（L と合わせた形）: 確認の約束の流れは場面（digest.cpf: a=ack_wait・q=question・b=brought・p=ack_plus）で分ける。
  //   ack_wait は AIX【物件確認した】を選んだ＝使った・ほかの場面は返信（aix が空）＝使った。cpf が無い（前の記録）は前の決め（物件確認した なら使った）
  check_promise_flow: (d) => {
    const aix = String(d.aix ?? "").trim();
    const s = String(d.cpf ?? "");
    if (!s) return typeof d.aix === "string" || d.aix == null ? aix === "property_check_result" : null;
    return s === "a" ? aix === "property_check_result" : aix === "";
  },
  // 探す約束の後のお礼（digest.ppf: r=候補が揃っている・n=候補の記録がまだ無い）: どちらも物件の AIX＝使った（2027-01-02 統括役: n も 12/31 の決め 4caa9324 で AIX。前は返信）
  pickup_promise_flow: (d) => {
    const s = String(d.ppf ?? ""); if (!s) return null;
    const aix = String(d.aix ?? "").trim();
    return /^(?:property_send|property_recommendation)/.test(aix);
  },
  // 逆算の計画（digest.bpn＝1手先の駅）: その駅の AIX を今か後（la）に選んだ＝使った・別の AIX＝使わなかった・返信だけ＝決められない
  route_backplan: (d) => {
    const want = ({ estimate: "estimate_sheet", viewing_arrange: "viewing_invite", viewing_scheduled: "meeting_place", apply_prep: "application_push", proposing: "property_send" } as Record<string, string>)[String(d.bpn ?? "")];
    if (!want) return null;
    const got = [String(d.aix ?? "").trim(), String(d.la ?? "").trim()].filter(Boolean);
    if (!got.length) return null;
    return got.some((g) => g.startsWith(want));
  },
  // 駅の今の状態: 判断の記録から決める目印が無い＝いつも決められない
  station_state: () => null,
  // 今果たせる物: ブレインが AIX を選んだか（果たす一手）
  now_fulfillable: (d) => !!String(d.aix ?? "").trim(),
  // 2026-11-26 作業員A（#783・L と合わせた）: AIX と返信の境目（digest.abd＝当たった行の一手・AIX の種類か reply）: 行どおりの一手＝使った・逆＝使わなかった
  aix_boundary: (d) => {
    const w = String(d.abd ?? ""); if (!w) return null;
    const aix = String(d.aix ?? "").trim();
    return w === "reply" ? aix === "" : aix.startsWith(w);
  },
  // AIX の辞書（digest.dct＝候補の AIX・+ でつなぐ）: 候補の AIX を選んだ＝使った・別の AIX＝使わなかった・返信＝決められない（前提がそろわない番は返信が正しい事がある）
  aix_dictionary: (d) => {
    const c = String(d.dct ?? "").split("+").filter(Boolean); if (!c.length) return null;
    const aix = String(d.aix ?? "").trim(); if (!aix) return null;
    return c.some((x) => aix.startsWith(x));
  },
  // 2026-11-26 作業員L（#795・作業員A と決め）: 気持ち×駅の表の1位の一手（digest.msm: a:<AIX>／r:<返信の形>）。a: はその AIX を選んだ＝使った・r: は返信（AIX なし）＝使った
  mindset_station: (d) => {
    const m = String(d.msm ?? ""); if (!m) return null;
    const aix = String(d.aix ?? "").trim();
    return m.startsWith("a:") ? aix.startsWith(m.slice(2)) : aix === "";
  },
  // 2026-11-26 作業員L（連携の一覧の3位）: 入口の見積の1行（入口の統括に渡す物＝ブレインの判断の目印は決められない）
  intake_estimate: () => null,
  // 2026-11-26 作業員L（#728 ③・作業員A と決め・台帳 #783）: 成約データの申込の直前の一手（手打ちの返信が大半）＝返信を選んだ＝使った・申込へ以外の AIX＝使わなかった・
  //   AIX【申込へ】は案内の別の形なので決められない（材料の印のある番だけを数えるのは呼ぶ側）
  deal_flow_pre_apply: (d) => {
    const aix = String(d.aix ?? "").trim();
    if (!aix) return true;
    return aix.startsWith("application_push") ? null : false;
  },
};

/**
 * 2026-11-26 作業員L（竹内さん「統括の連携と優先度・かなり重要」・統括役の頼み）: shadow の当たり＝入口が選んだ「まず見る3つ」（digest.mpr のキー）が、
 *   その番の竹内さん本人の一手（takeuchiAix: AIX の種類・返信は ""・竹内さんの番でなければ null）で目印（USED_MARKERS）どおりだったか（純関数）。
 *   番の当たり＝選んだキーのどれかの目印が竹内さんの一手で true／外れ＝決められたキーが1つ以上あり全部 false／決められない＝それ以外。
 *   当たった番は 11/30 の MATERIAL_PRIORITY の組の効く問題の候補（会話と時刻を返す）
 */
export type PriorityHitRow = { conv: string; at: string; digest: Record<string, unknown>; takeuchiAix: string | null };
export function priorityHitsOf(rows: readonly PriorityHitRow[]): { turns: number; hit: number; miss: number; undecided: number; rate: number | null; byKey: Record<string, { hit: number; of: number }>; hits: Array<{ conv: string; at: string; keys: string[] }> } {
  let turns = 0, hit = 0, miss = 0, undecided = 0;
  const byKey: Record<string, { hit: number; of: number }> = {};
  const hits: Array<{ conv: string; at: string; keys: string[] }> = [];
  for (const r of rows) {
    const m = String(r.digest.mpr ?? "").split("|");
    if (m.length < 5 || r.takeuchiAix == null) continue;
    const keys = m[3] ? m[3].split(",").filter(Boolean) : [];
    if (!keys.length) continue;
    turns++;
    const d = { ...r.digest, aix: r.takeuchiAix, la: "" };
    let anyTrue = false, anyDecided = false; const hk: string[] = [];
    for (const k of keys) {
      const f = USED_MARKERS[k]; const u = f ? f(d) : null;
      if (u == null) continue;
      anyDecided = true; const o = (byKey[k] ??= { hit: 0, of: 0 }); o.of++;
      if (u) { anyTrue = true; o.hit++; hk.push(k); }
    }
    if (anyTrue) { hit++; hits.push({ conv: r.conv, at: r.at, keys: hk }); } else if (anyDecided) miss++; else undecided++;
  }
  return { turns, hit, miss, undecided, rate: hit + miss ? Math.round((hit / (hit + miss)) * 1000) / 10 : null, byKey, hits };
}

/** 物差し①②を記録の行から数える（毎朝の1枚） */
export function materialPriorityMeasures(digests: ReadonlyArray<Record<string, unknown>>): { picked: number; ready: number; headShare: number | null; used: number; usedOf: number } {
  let picked = 0, ready = 0, keysN = 0, movedN = 0, used = 0, usedOf = 0;
  for (const d of digests) {
    const m = String(d.mpr ?? "").split("|");
    if (m.length < 5) continue;
    picked++;
    if (m[2] === "r") ready++;
    const keys = m[3] ? m[3].split(",") : [], moved = m[4] ? m[4].split(",") : [];
    keysN += keys.length; movedN += moved.length;
    for (const k of keys) { const f = USED_MARKERS[k]; const u = f ? f(d) : null; if (u != null) { usedOf++; if (u) used++; } }
  }
  return { picked, ready, headShare: keysN ? Math.round((movedN / keysN) * 1000) / 10 : null, used, usedOf };
}
