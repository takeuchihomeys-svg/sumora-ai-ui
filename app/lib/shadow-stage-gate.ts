// app/lib/shadow-stage-gate.ts — 段上げの影の関所（純関数・LLM なし・DB なし・import なし）
//
// 2027-01-01 統括役（台帳 #2183・#2182 の子・KB ef2faeff）: 竹内さん 01/01 0時台「試験はちゃんと質上がるように試験されているのか／
//   土台は整っているのか／質上がる為の仕組はちゃんとできているのか／この点かなり強化する必要がある」。
//   本番の影の比べ（shadow_brain_runs の off_hit／on_hit＝off と on の答えがスタッフの実際の一手と合ったか）は 12/08〜12/29 の 160番・22スイッチで、
//   on で合う番が 増えた 1・減った 29（off 114/160＝71%・on 86/160＝54%）。本番のブレインがスタッフと食い違った 26番（off の下書きに
//   引っ張られていない番）でも 直った 1・壊した 6。それなのに段上げの候補（stage-up-candidates）と試験からの自動の on
//   （audit-night-results --apply）は影の当たりを読んでおらず、影で負けた4本（CHECK_ORDER_GUIDE・UNANSWERED_ASKS_LINE・
//   CONDITION_TIERS_BARE_UNITS が all・PREF_MAP_BRAIN が pct:50）が本番で on になっていた＝試験の「悪化0」を本番の数で確かめずに上げていた。
//   → 段を上げる前に影の当たりを見る。負けている物は上げない。on のまま負けている物は朝の1枚と流れの点検に出す（戻すか測り直すかは人が決める）。
// 決まり:
//   ・数えるのは off_hit と on_hit の両方が付いた行だけ（採点の前の行・off が割れて比べない番は入れない）
//   ・block＝減 ≧ SHADOW_GATE_MIN_LOST かつ 減 > 増 → 上げない（段上げの候補・試験からの自動の on の両方）
//   ・watch＝減 > 増 だが減が SHADOW_GATE_MIN_LOST に届かない → 止めない（1番の揺れで止めすぎない）・on のまま負けの一覧には出す
//   ・ok＝行があり 増 ≧ 減／none＝行が無い（測っていない＝止めない・今まで通り）
//   ・期間: 段上げの判定は直近 SHADOW_GATE_WINDOW_DAYS 日（一部 on の物は off の会話で影が続く＝新しい数で決める・直した後の古い負けで止め続けない）。
//     on のまま負けの一覧は期間を区切らない: 影は「この会話で段が off」の対象だけ回す（brain-shadow.ts shadowCandidates）＝全部 on の物は
//     新しい行が出ない。30日で区切ると負けの証拠が消えて見せかけの0になる（型の帳面 T3）
//   ・⚠ 影は DeepSeek（12/06 竹内さんの決め）・本番は 12/27 から OpenAI＝モデルの違いが混ざる（→ 下の 01/01 10時台の決めで provider を分ける）
//   ・⚠ スタッフは off の下書きを見て送る＝影は off に寄る癖がある。上げない側に倒れる誤りなので関所に使ってよい（上げ過ぎにはならない）
//
// 2027-01-01 10時台 統括役（#2183・流れの点検 shadow_lost_but_on を本番の DB で読んで決めた）:
//   ① provider で分ける: 本番のブレインの送り先（段の表 BRAIN_PROVIDER_OPENAI＝12/27 10:15 から all＝openai）と同じ provider の採点済みの行が
//      SHADOW_GATE_PROD_MIN 番以上あれば、その行だけで判定する。足りなければ今まで通り全部の行で判定し、理由に「本番と違うモデルの行も含めた」と書く
//      （止める側に倒す）。影で負けた4番（PREF_MAP_BRAIN 2・CONDITION_TIERS_BARE_UNITS 2）は4番とも DeepSeek の頃の影だった。
//      OpenAI の影は #2185（BRAIN_SHADOW_OPENAI_STAGE_UP・一部 on の候補を OpenAI の対へ）でたまる。
//   ② 印が広い物は止めない: 影は「対象の印（shadow_targets.target_mark）が下見に出た番」だけブレインまで回すが、CONDITION_TIERS_BARE_UNITS・
//      IMAGE・TURN_AGE_SIZE の3本は印 condition_tiers（条件の段の全体＝条件があればほぼ必ず出る）を共有していた＝材料が変わらない番でも on と off を
//      回していた（BARE_UNITS は 12/26 の作り比べで本番の条件 464人のうち読みが変わる人 0）。その行の差は揺れ＋下書きの偏りで、スイッチの効きと読めない。
//      印を2本以上で共有する物の block は watch に下げる（一覧には出す）。直すのは印を細かくする方（各スイッチが変えた時だけ出す印）。
//   ③ basis（判定の元）を残す: prod＝本番と同じ provider の行で判定／mixed＝本番と違うモデルの行も含めた／all＝provider を分けていない（本番の送り先が分からない）。
//      流れの点検は「prod で負け」か「mixed で負けて段が all（影の新しい行が出ない＝測り直しの道が無い）」だけを赤にし、一部 on の mixed は測り直し中と出す。
//   ④ 見つけた型（測り方の偏り・#2182 の穴）: DeepSeek の影 150番で 減 28・増 1・同じ答え 108。下書きに引っ張られていない 26番でも 壊した 6・直した 1（少ない）。

export type ShadowHitRow = {
  switch_name: string; off_hit: boolean | null; on_hit: boolean | null; created_at?: string | null;
  /** 影のブレインの送り先（deepseek／openai／claude）。無い行は「?」 */
  provider?: string | null;
  /** 影の対象の印（shadow_targets.target_mark）と、その印を持つ対象の本数（読み手 loadShadowHitRows が付ける・無ければ印で分けない） */
  target_mark?: string | null; mark_shared_n?: number | null;
};
export type ShadowTally = { n: number; gained: number; lost: number; offHits: number; onHits: number; firstAt: string | null; lastAt: string | null };
export type ShadowGateState = "block" | "watch" | "ok" | "none";
/** 判定の元: prod＝本番と同じ provider の行だけ／mixed＝本番と違うモデルの行も含めた／all＝provider を分けていない */
export type ShadowGateBasis = "prod" | "mixed" | "all";
export type ShadowGateVerdict = { state: ShadowGateState; tally: ShadowTally; why: string; basis?: ShadowGateBasis; broadMark?: string | null };
export type ShadowOnLost = { name: string; stage: string; state: "block" | "watch"; tally: ShadowTally; why: string; basis?: ShadowGateBasis; broadMark?: string | null };
/** 分け方（無ければ今まで通り＝provider も印も見ない） */
export type ShadowGateOpts = { prodProvider?: string | null };

/** 上げない（block）にする減の下限 */
export const SHADOW_GATE_MIN_LOST = 2;
/** 段上げの判定で見る日数 */
export const SHADOW_GATE_WINDOW_DAYS = 30;
/** 本番と同じ provider の行だけで判定する下限（採点済みの番・#2185 の【線】と同じ 5） */
export const SHADOW_GATE_PROD_MIN = 5;

/** provider の字をそろえる（空・読めない字は「?」） */
export const shadowProviderKey = (p: string | null | undefined): string => String(p ?? "").trim().toLowerCase() || "?";

/** 本番のブレインの送り先（段の表 BRAIN_PROVIDER_OPENAI の段から）。行が無い・読めない時は null（分けない） */
export function prodBrainProviderOf(stage: string | null | undefined): "openai" | "claude" | null {
  if (stage == null) return null;
  const s = String(stage).trim().toLowerCase();
  if (!s) return null;
  if (s === "off") return "claude";
  const m = /^pct:(\d+)/.exec(s);
  if (m) return Number(m[1]) >= 50 ? "openai" : "claude";
  return "openai"; // all・yuma ほか on の段
}

/** 印を2本以上の対象で共有しているスイッチ → その印（行に付いた mark_shared_n で決める） */
export function shadowBroadMarks(rows: ReadonlyArray<ShadowHitRow>): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    const name = String(r.switch_name ?? "").trim();
    const mark = String(r.target_mark ?? "").trim();
    if (name && mark && Number(r.mark_shared_n ?? 0) >= 2 && !out.has(name)) out.set(name, mark);
  }
  return out;
}

const EMPTY: ShadowTally = { n: 0, gained: 0, lost: 0, offHits: 0, onHits: 0, firstAt: null, lastAt: null };

/** スイッチごとの数え（off_hit と on_hit の両方が真偽の行だけ・sinceMs より前の行は入れない） */
export function shadowTallies(rows: ReadonlyArray<ShadowHitRow>, opts: { sinceMs?: number } = {}): Map<string, ShadowTally> {
  const out = new Map<string, ShadowTally>();
  for (const r of rows) {
    if (typeof r.off_hit !== "boolean" || typeof r.on_hit !== "boolean") continue;
    const name = String(r.switch_name ?? "").trim();
    if (!name) continue;
    const at = r.created_at ? String(r.created_at) : null;
    if (opts.sinceMs != null) { const t = at ? Date.parse(at) : NaN; if (!Number.isFinite(t) || t < opts.sinceMs) continue; }
    const t0 = out.get(name) ?? { ...EMPTY };
    const t = { ...t0, n: t0.n + 1 };
    if (r.off_hit) t.offHits++;
    if (r.on_hit) t.onHits++;
    if (r.on_hit && !r.off_hit) t.gained++;
    if (r.off_hit && !r.on_hit) t.lost++;
    if (at) {
      if (!t.firstAt || Date.parse(at) < Date.parse(t.firstAt)) t.firstAt = at;
      if (!t.lastAt || Date.parse(at) > Date.parse(t.lastAt)) t.lastAt = at;
    }
    out.set(name, t);
  }
  return out;
}

/** ISO → JST の MM/DD（読めなければ ?） */
const jstDay = (iso: string | null): string => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t + 9 * 3_600_000).toISOString().slice(5, 10).replace("-", "/") : "?";
};

/** 数えの1語（減・増・番・期間） */
export function shadowTallyText(t: ShadowTally): string {
  const span = t.firstAt && t.lastAt ? `・${jstDay(t.firstAt)}〜${jstDay(t.lastAt)}` : "";
  return `減 ${t.lost}・増 ${t.gained}・${t.n}番（off ${t.offHits}・on ${t.onHits}）${span}`;
}

/** 1つのスイッチの判定 */
export function shadowGateVerdictOf(t: ShadowTally | undefined): ShadowGateVerdict {
  const tally = t ?? { ...EMPTY };
  if (tally.n === 0) return { state: "none", tally, why: "本番の影の行なし（測っていない）" };
  if (tally.lost > tally.gained && tally.lost >= SHADOW_GATE_MIN_LOST) return { state: "block", tally, why: `本番の影で負け（${shadowTallyText(tally)}）` };
  if (tally.lost > tally.gained) return { state: "watch", tally, why: `本番の影で負け気味（${shadowTallyText(tally)}・減が ${SHADOW_GATE_MIN_LOST} に届かない＝止めない）` };
  return { state: "ok", tally, why: `本番の影で負けていない（${shadowTallyText(tally)}）` };
}

/**
 * 1つのスイッチの判定（01/01 10時台の決め ①②③）。prodKey が無ければ今まで通り（全部の行・basis all）。
 *   prod: 本番と同じ provider の行の数え（SHADOW_GATE_PROD_MIN 番以上ならその行だけで判定）
 *   broadMark: 印を2本以上で共有する時のその印（block を watch に下げる）
 */
export function shadowGateJudge(all: ShadowTally | undefined, prod: ShadowTally | undefined, prodKey: string | null, broadMark: string | null = null): ShadowGateVerdict {
  let v: ShadowGateVerdict;
  if (prodKey && prod && prod.n >= SHADOW_GATE_PROD_MIN) {
    const p = shadowGateVerdictOf(prod);
    v = { ...p, why: `${p.why}・本番と同じ ${prodKey} の行だけで判定（全部の行 ${all?.n ?? 0}番）`, basis: "prod" };
  } else {
    const a = shadowGateVerdictOf(all);
    v = prodKey && a.state !== "none"
      ? { ...a, why: `${a.why}・本番（${prodKey}）の行は ${prod?.n ?? 0}番で ${SHADOW_GATE_PROD_MIN}番に届かない＝本番と違うモデルの行も含めて判定`, basis: "mixed" }
      : { ...a, basis: "all" };
  }
  if (broadMark) {
    v = { ...v, broadMark };
    if (v.state === "block") v = { ...v, state: "watch", why: `${v.why}・印が広い（影の対象の印 ${broadMark} を2本以上で共有＝材料が変わらない番でも on と off を回した）＝止めない` };
  }
  return v;
}

/** スイッチごとの判定（sinceMs より前の行は入れない・opts が無ければ今まで通り） */
export function shadowGateVerdicts(rows: ReadonlyArray<ShadowHitRow>, opts: ShadowGateOpts & { sinceMs?: number } = {}): Map<string, ShadowGateVerdict> {
  const prodKey = opts.prodProvider ? shadowProviderKey(opts.prodProvider) : null;
  const all = shadowTallies(rows, { sinceMs: opts.sinceMs });
  const prod = prodKey ? shadowTallies(rows.filter((r) => shadowProviderKey(r.provider) === prodKey), { sinceMs: opts.sinceMs }) : new Map<string, ShadowTally>();
  const broad = shadowBroadMarks(rows);
  const out = new Map<string, ShadowGateVerdict>();
  for (const [name, t] of all) out.set(name, shadowGateJudge(t, prod.get(name), prodKey, broad.get(name) ?? null));
  return out;
}

/** 段上げ・自動の on で上げない名前と理由（直近 windowDays 日の block だけ） */
export function shadowGateBlocks(rows: ReadonlyArray<ShadowHitRow>, nowMs: number, windowDays: number = SHADOW_GATE_WINDOW_DAYS, opts: ShadowGateOpts = {}): Map<string, string> {
  const out = new Map<string, string>();
  for (const [name, v] of shadowGateVerdicts(rows, { ...opts, sinceMs: nowMs - windowDays * 864e5 })) {
    if (v.state === "block") out.set(name, v.why);
  }
  return out;
}

/** off 以外の段か（空・読めない字は off 扱い＝一覧に出さない） */
export function stageIsOn(stage: string | null | undefined): boolean {
  const s = String(stage ?? "").trim().toLowerCase();
  return !!s && s !== "off";
}

/**
 * on のまま本番の影で負けている物（期間を区切らない・block と watch）。stageOf＝名前→本番の段（rollout_overrides の行・無ければコードの既定）。
 * 並び: block が先・減の多い順・名前順
 */
export function shadowOnLost(rows: ReadonlyArray<ShadowHitRow>, stageOf: ReadonlyMap<string, string>, opts: ShadowGateOpts = {}): ShadowOnLost[] {
  const out: ShadowOnLost[] = [];
  const all = shadowTallies(rows);
  for (const [name, v] of shadowGateVerdicts(rows, opts)) {
    const stage = stageOf.get(name);
    if (!stageIsOn(stage)) continue;
    const t = all.get(name) ?? v.tally;
    if (v.state === "block" || v.state === "watch") out.push({ name, stage: String(stage).trim(), state: v.state, tally: t, why: v.why, basis: v.basis, broadMark: v.broadMark ?? null });
  }
  out.sort((a, b) => (a.state === b.state ? 0 : a.state === "block" ? -1 : 1) || b.tally.lost - a.tally.lost || a.name.localeCompare(b.name));
  return out;
}

/**
 * 手が要る物か（01/01 10時台の決め ③）: block のうち、本番と同じ provider の行で負け（prod）・provider を分けていない（all＝今まで通り）・
 *   本番と違うモデルの行も含めて負けで段が all（影は段が off の会話だけ回る＝新しい行が出ない＝測り直しの道が無い）。
 *   一部 on（pct・yuma）の mixed は測り直し中（#2185 の OpenAI の対で本番の provider の行がたまる）＝手は要らない
 */
export function shadowOnLostNeedsAction(x: Pick<ShadowOnLost, "state" | "basis" | "stage">): boolean {
  if (x.state !== "block") return false;
  if (x.basis !== "mixed") return true;
  return String(x.stage ?? "").trim().toLowerCase() === "all";
}

/** 朝の1枚の行（on のまま負け）。無ければ空 */
export function shadowOnLostLines(xs: ReadonlyArray<ShadowOnLost>): string[] {
  if (!xs.length) return [];
  const block = xs.filter((x) => x.state === "block");
  const act = block.filter((x) => shadowOnLostNeedsAction(x));
  const measuring = block.length - act.length;
  const lines = [`  - ${act.length ? "🔴" : "🟡"} on のまま本番の影で負け: ${block.length}本（ほか負け気味 ${xs.length - block.length}本）${measuring ? `・うち測り直し中 ${measuring}本` : ""}｜戻す（off に戻すと影が回り直す）か、測り直すかを決めて台帳 #2183 に書く`];
  for (const x of xs) {
    const note = x.state === "block" && !shadowOnLostNeedsAction(x) ? "（測り直し中: 一部 on＝本番の provider の影の行がたまるまで上げない）" : "";
    lines.push(`    - ${x.state === "block" ? "負け" : "負け気味"} ${x.name}（今 ${x.stage}）${note}｜${x.why}`);
  }
  return lines;
}
