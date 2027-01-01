// 2026-11-21 作業員H（統括役の頼み・昨夜 COMPOSE_ 抜きの名前で3本積んで効いていなかった）: 試験の依頼の env の名前の突き合わせ。
//   積む時に必ず通す。スイッチの名前（試験の道具の EXAM_・LLM_ 等を除く）が、その作業ツリーの app/ のコードで読まれていなければ積まない。
//   近い名前（同じ尾・頭を足した・引いた）を出して、正しい名前で積み直せるようにする。止める: --allow-unread-env（理由を書く時だけ）
import { NON_SWITCH_ENV } from "./exam-bisect";

export type EnvNameCheck = { unread: Array<{ name: string; near: string[] }>; ok: string[] };

/** 近い名前: 尾が同じ（COMPOSE_X と X）・どちらかを含む・1〜2字違い。多くて3つ */
export function nearNames(name: string, known: Iterable<string>): string[] {
  const out: Array<[string, number]> = [];
  for (const k of known) {
    if (k === name) continue;
    let score = 0;
    if (k.endsWith(`_${name}`) || name.endsWith(`_${k}`)) score = 3;
    else if (k.includes(name) || name.includes(k)) score = 2;
    else if (Math.abs(k.length - name.length) <= 2 && editDistance(k, name) <= 2) score = 1;
    if (score) out.push([k, score]);
  }
  return out.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([k]) => k);
}

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/** 依頼の env の名前を、コードが読む名前（appReaders の鍵）と突き合わせる。試験の道具の名前は見ない */
export function checkEnvNames(env: Record<string, string>, readNames: ReadonlySet<string> | ReadonlyMap<string, unknown>): EnvNameCheck {
  const known = [...readNames.keys()];
  const has = (n: string) => readNames.has(n);
  const unread: EnvNameCheck["unread"] = [], ok: string[] = [];
  for (const name of Object.keys(env)) {
    if (NON_SWITCH_ENV.test(name)) continue;
    if (has(name)) ok.push(name);
    else unread.push({ name, near: nearNames(name, known) });
  }
  return { unread, ok };
}

/**
 * 2026-11-21 作業員H（K2 の突き合わせの表 11/21・統括役）: 前提のスイッチ。左が on でも右が無いと何も変わらない（コードの線を読んで K2 が確かめた物）。
 *   足す時は、読む行（ファイル:行）を why に書く
 */
export const SWITCH_PREREQ: Record<string, { needs: Record<string, string>; why: string }> = {
  COMPOSE_LEAD_JUDGE_FIRST: { needs: { BRAIN_SEVEN_FIELDS: "on" }, why: "compose-sentence-plan.ts:485 は leadTo=seven_read の時だけ（seven_read は brainSevenOn の時だけ）" },
  COMPOSE_DROP_DUPLICATES: { needs: { BRAIN_COMPOSE_BLUEPRINT: "on" }, why: "compose-blueprint.ts:339 composeBlueprintOn(env) && …" },
  COMPOSE_REWRITE: { needs: { BRAIN_COMPOSE_BLUEPRINT: "on" }, why: "compose-blueprint-server.ts:94 は両方 on の時だけ" },
  // 2027-01-02 作業員W1（統括役の決め #2267 (a)）: TWO_MESSAGE_SEND_TEMPLATE ← TWO_MESSAGE_AFTER_AIX_T_DRAFT（作業員M 11/21）の行を外した。
  //   親は今は既定 on（two-message-plan.ts afterAixTemplateDraftOn が !== "off" で読む）なのに、missingPrereqs は env・.env.local・本番の組しか見ない＝子だけ on の積みを誤って断っていた。
  //   同じ型が戻らないよう、親が既定 on（switch-mark-coverage.onSwitchesInCode の形か段の既定 all）の行は試験（exam-env-check.test.ts）で止める
  // 2026-12-09 作業員C（統括役の頼み・11/29 の a-rn-ack-setup-not-today-1129／a-rn-greeting-sent-skip-1129 が親を入れずに off 同士で回っていた）:
  APPLY_ROUTE_ACK_SETUP_NOT_TODAY: { needs: { APPLY_ROUTE_NEXT_BY_TURN: "on" }, why: "apply-route-next.ts:135 withRefinedNext は APPLY_ROUTE_NEXT_BY_TURN が off なら何もしない" },
  APPLY_ROUTE_GREETING_SENT_SKIP: { needs: { APPLY_ROUTE_NEXT_BY_TURN: "on" }, why: "apply-route-next.ts:135 withRefinedNext は APPLY_ROUTE_NEXT_BY_TURN が off なら何もしない" },
  CUSTOMER_KARTE_TIERS: { needs: { CUSTOMER_KARTE: "on" }, why: "karteTiersOn を読むのは customer-karte.ts:89 karteOf だけで、本番の道は brain-core.ts:3557 customerKarteOn() の中だけ" },
  TURN_READ_FOCUS: { needs: { TURN_READ: "on" }, why: "turn-read.ts:142 turnReadFocusOn は turnReadMode(env) === \"on\" && …（TURN_READ の既定は log）" },
  TURN_READ_TOPICS: { needs: { TURN_READ: "on" }, why: "turn-read.ts:196 turnReadTopicsOn は turnReadMode(env) === \"on\" && …（TURN_READ の既定は log）" },
  // 2026-12-09 作業員C（統括役の了承・memory/pref_map_consumers_plan_1209.md）: ブレインへの頼みの1行は PREF_MAP_BRAIN も on の時だけ（ブレインの試験で効くのはこの1行だけ）
  PREF_MAP_MOVE_IN: { needs: { PREF_MAP_BRAIN: "on" }, why: "pref-map-move-in-brain.ts:16 prefMapMoveInCallLine は prefMapMoveInOn(env) && prefMapBrainOn(env) の時だけ" },
  PREF_MAP_AREA_UNREAD: { needs: { PREF_MAP_BRAIN: "on" }, why: "pref-map-move-in-brain.ts:27 prefMapAreaUnreadCallLine は prefMapAreaUnreadBrainOn(env) && prefMapBrainOn(env) の時だけ" },
  // 2027-01-02 作業員W1（統括役の頼み・scripts/lib/retired-live.ts）: 親が退役（台帳 dropped・本番 off）で、子だけが全部 on の組に入っていた2組（01/01 の組）。コードの線で確かめた
  TSUNAGI_VIEWING_LINE: { needs: { TSUNAGI_ONE_PLACE: "on" }, why: "tsunagi-one-place.ts:22 noViewingByDecision は TSUNAGI_ONE_PLACE が off なら fallback を返す＝reply-direction-keep.ts:44 の withViewingInviteFact に届かない（親は #235 dropped）" },
  BRAIN_DEEP_RECHECK_MULTI_ASK: { needs: { BRAIN_DEEP_RECHECK: "on" }, why: "brain-depth.ts:108 の1文は読み直しの材料（deepRecheckMaterial）の中だけで、読み直しは brain-core.ts:1979 deepRecheckOn() の時だけ（親は #87 dropped）" },
};

/** 2026-12-09 作業員C（統括役の頼み）: 親子の表の名前（SWITCH_PREREQ と同じ物・表は1つにまとめる＝ずれて抜けないように） */
export const SWITCH_REQUIRES = SWITCH_PREREQ;
/** 前提の関所だけを通す旗（--parent-off-ok）。--env-off-ok・--allow-unread-env では通さない（--allow-unread-env は読まれていない名前を通す働きだけ残す） */
export const PREREQ_PASS_FLAG = "parent-off-ok";
/** 断る時に出す、足すべき --env（親を先に・依頼の env はそのまま） */
export function prereqFixEnv(env: Record<string, string>, miss: ReadonlyArray<{ need: string }>): string {
  const out = new Map<string, string>();
  for (const m of miss) { const i = m.need.indexOf("="); out.set(m.need.slice(0, i), m.need.slice(i + 1)); }
  for (const [k, v] of Object.entries(env)) if (!out.has(k)) out.set(k, v);
  return `--env=${[...out].map(([k, v]) => `${k}=${v}`).join(",")}`;
}
export function prereqBlockLine(env: Record<string, string>, miss: ReadonlyArray<{ name: string; need: string; why: string }>): string {
  return `積まない: 前提のスイッチが無い: ${miss.map((m) => `${m.name} は ${m.need} が要る（${m.why}）`).join("／")}。足す: ${prereqFixEnv(env, miss)}（親を off のまま、わざと回す時だけ --${PREREQ_PASS_FLAG}）`;
}

/** 前提が欠けている物（env にも本番の既定（dotenv）にも右の値が無い） */
export function missingPrereqs(env: Record<string, string>, dotenv: Record<string, string> = {}, prod: Record<string, string> = {}): Array<{ name: string; need: string; why: string }> {
  const out: Array<{ name: string; need: string; why: string }> = [];
  for (const [name, v] of Object.entries(env)) {
    const p = SWITCH_PREREQ[name];
    if (!p || String(v).trim().toLowerCase() === "off") continue;
    for (const [k, want] of Object.entries(p.needs)) {
      const have = (env[k] ?? dotenv[k] ?? prod[k] ?? "").trim().toLowerCase(); // 2026-12-09 作業員C: 本番の組（試験の下敷き）で on の親も数える
      if (have !== want && !(want === "on" && have === "all")) out.push({ name, need: `${k}=${want}`, why: p.why });
    }
  }
  return out;
}

type BoolReaderLike = { kind: string; lit?: string; dflt?: string; lower?: boolean };
/** 既定（本番の .env.local・無ければコードの既定）と同じ値＝積んでも差が出ない名前（bool の読み方が分かる物だけ） */
export function sameAsDefault(env: Record<string, string>, readers: ReadonlyMap<string, BoolReaderLike>, dotenv: Record<string, string> = {}): string[] {
  const on = (v: string | undefined, r: BoolReaderLike) => { let x = (v ?? r.dflt ?? "").trim(); if (r.lower) x = x.toLowerCase(); return x === r.lit; };
  const out: string[] = [];
  for (const [k, v] of Object.entries(env)) {
    if (NON_SWITCH_ENV.test(k)) continue;
    const r = readers.get(k);
    if (!r || r.kind !== "bool") continue;
    if (on(v, r) === on(dotenv[k], r)) out.push(k);
  }
  return out;
}

export function formatUnread(c: EnvNameCheck, cwd: string): string {
  return `コードが読まない env の名前 ${c.unread.length}個（${cwd} の app/）: ` + c.unread.map((u) => `${u.name}${u.near.length ? `（近い名前: ${u.near.join("・")}）` : "（近い名前なし）"}`).join("／") + "。名前を直して積み直す（どうしても積む時は --allow-unread-env）";
}
