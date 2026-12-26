// scripts/lib/instruction-conflict.ts — 同じ番で書き手への指示どうしが句について逆を言う番と、指示と出口（後処理）が逆を言う番を数える（純関数・DB/LLM なし）
//
// 2026-12-26 作業員W1（台帳 #1833・統括役「「🔚 の行（付けない）と 🙏 の注記（初回は付ける）が同じ番で逆を言う」は、竹内さんの言う
//   「昔の決まりが変に残っている」の型そのもの。同じ型（同じ番の指示どうしが逆を言う）を、何卒以外の句（開口語・締め・絵文字）でも全部の番で数える」）:
//   ① 形: 番ごとに「指示の言い分」（claim＝句・出所・値）を並べ、同じ句で逆の値を言う2つの出所の組を数える（分かれ道ではなく突き合わせ）。
//      指示の出所は5つ: greet＝⏰ 挨拶の決め（開口語と許す開口語）／closer＝🔚 締めの決め（種類と何卒）／note＝🙏 何卒の注記（付ける側・付けない側）／
//      ack＝🤝 了承だけの注記（はい）／example＝🔁 セルの型（成約実例の文・「文体・テンポ・構成を踏襲」と渡す）。出口は exit.<名>（足した／外した句）。
//   ② 前提: 決め（挨拶・締め）は控えのその番の値。注記とセルの型は今のコードの文を、その番の場面（初回・了承だけ・場面・送った件数）に当てて呼ぶ側が渡す。
//      言い分は書いてある事だけ（無い事は言い分にしない）。ただし🔚が空（種類 none・何卒なし）の時は「全力でサポート」「何卒よろしく」を足さないと書くので false。
//      🔚の種類があって何卒が無い時は「最終行に置く」締めの文に何卒が無い＝何卒 false。型の全力サポートは CLOSER_COMMIT_RULE_FIRST_ONLY で外れた
//      かもしれない番（条件の言い直し・初回でない）は言い分にせず unknown に数える。開口語は「⏰ が許す開口語に無い値を他の出所が言う」か「⏰ 以外の2つが違う値を言う」。
//      出口は控えの exitEdits の外した・足した断片の句（作り直し final_check_regen は全文の置き換えなので除く・開口語は⏰の出口そのものなので数えない）。
//   ③ 入れ物: 番の報告は ASCII の鍵（句.出所_値~出所_値）と a/b（竹内さん・下書きがどちらの側か）だけ・束ねは数だけ・quality_daily の phrase_conflict:*（列は足さない）。
//   ④ 言い直し: 「同じ番で、書き手に渡した指示どうし（または指示と後処理）が同じ句について逆を言っている番を句ごとに数え、竹内さんと下書きがどちらに付いたかを見る」。
// テスト: scripts/lib/__tests__/instruction-conflict.test.ts
import { PHRASES, REGEN_EXIT, bodyOf, openerOf } from "./phrase-source";

export const CONFLICT_FAMILIES = ["opener", "nanisotsu", "zenryoku", "gosashu", "okigaru", "goyukkuri", "omachi", "emoji"] as const;
export type ConflictFamily = typeof CONFLICT_FAMILIES[number];
/** 報告の「締め」にまとめる句 */
export const CLOSER_FAMILIES: readonly ConflictFamily[] = ["zenryoku", "gosashu", "okigaru", "goyukkuri", "omachi"];
export const INSTRUCTION_SOURCES = ["greet", "closer", "note", "ack", "example"] as const;
export type InstructionSource = typeof INSTRUCTION_SOURCES[number];
export const OPENER_VALUES = ["kashikomari", "hai", "none"] as const;

/** 締めの種類が🔚の文で入れる句（reply-context CLOSER_TEXT・phrase-source CLOSER_PHRASE_KINDS と同じ） */
const FAMILY_KINDS: Partial<Record<ConflictFamily, readonly string[]>> = {
  zenryoku: ["commit_until_found"], gosashu: ["receive_check"], okigaru: ["open_door", "wait_softly"], goyukkuri: ["wait_softly"], omachi: ["await_contact"],
};
/** 🔚の文に絵文字がある種類（CLOSER_TEXT は none 以外どれも 😌／😊 で終わる） */
const CLOSER_KINDS_WITH_EMOJI: readonly string[] = ["commit_until_found", "receive_check", "open_door", "wait_softly", "await_contact"];

const PHRASE_BY_ID = new Map<string, (t: string) => boolean>(PHRASES.map((p): [string, (t: string) => boolean] => [p.id, p.text]));
/** 文（本文）に句があるか（挨拶と名前の行を剥がしてから・句の数えと同じ物差し） */
export function familyIn(family: Exclude<ConflictFamily, "opener">, text: string): boolean {
  const f = PHRASE_BY_ID.get(family);
  return !!f && f(bodyOf(text));
}
/** 断片（出口の外した・足した文）に句があるか */
function familyInFragment(family: Exclude<ConflictFamily, "opener">, frag: string): boolean {
  const f = PHRASE_BY_ID.get(family);
  return !!f && !!frag && f(frag);
}

/** 🙏 何卒の注記の文（takeuchi-reply-form-r13.nanisotsuNote の出力）から、その番で書き手が読む向き（付ける true／付けない false／どちらでもよい・注記なし null）。
 *  🔚 が「全力でサポート」で締める番（commit_until_found）は、注記の全力の一文（初回は続ける／それ以外は続けない）が一般の向きより先（細かい方が上） */
export function nanisotsuNoteLean(note: unknown, closerKind: unknown): boolean | null {
  if (typeof note !== "string" || !note.trim()) return null;
  if (closerKind === "commit_until_found") {
    if (/初回は「何卒よろしくお願い致します！！」を続ける/.test(note)) return true;
    if (/何卒を続けない/.test(note)) return false;
  }
  if (/それ以外は 付ける側/.test(note)) return true;
  if (/それ以外は 付けない側/.test(note)) return false;
  return null;
}

/** セルの型の形（reply-context PairRule の型の欄だけ） */
export type CellExampleRule = { example?: unknown; exampleBySent?: { none?: unknown; sent?: unknown } | null; exampleRequires?: RegExp | null; exampleFallback?: unknown };
/** その番に書き手へ見せたセルの型の文（reply-context buildTurnPairNote＋selectPairExample と同じ選び）。
 *  送った件数で分ける型は件数で・前提の語がある型は前提が無ければ代わりの型（無ければ元の型を「骨格だけ」の注記つきで見せる＝文は元の型） */
export function shownCellExample(rule: CellExampleRule | null | undefined, o: { propertiesSentCount: unknown; customerNorm: string }): string | null {
  if (!rule) return null;
  const s = (x: unknown) => (typeof x === "string" && x.trim() ? x : null);
  if (rule.exampleBySent) {
    const n = typeof o.propertiesSentCount === "number" && Number.isFinite(o.propertiesSentCount) ? o.propertiesSentCount : 0;
    return s(n > 0 ? rule.exampleBySent.sent : rule.exampleBySent.none);
  }
  const premiseOk = !rule.exampleRequires || rule.exampleRequires.test(o.customerNorm);
  return premiseOk ? s(rule.example) : (s(rule.exampleFallback) ?? s(rule.example));
}

export type ConflictTurnIn = {
  draft: unknown; sent: unknown;
  /** 初回（その番より前にこちらの送信が無い） */
  isFirstContact?: unknown;
  /** 🙏 何卒の注記の向き（true＝付ける側／false＝付けない側／null＝どちらでもよい・注記なし）。呼ぶ側が nanisotsuNote の文から決める */
  noteLean?: unknown;
  /** 🤝 了承だけの注記が出る番（はい） */
  ackNote?: unknown;
  greeting?: { opener?: unknown; openerAllowed?: unknown } | null;
  closer?: { kind?: unknown; nanisotsu?: unknown } | null;
  /** 🔁 その番に見せたセルの型の文（無い番は null） */
  example?: unknown;
  /** 型の全力サポートの1文が外れたかもしれない番（言い分にしない） */
  exampleCommitMaybeStripped?: unknown;
  exitEdits?: unknown;
};
export type Claim = { family: ConflictFamily; src: string; val: string };
export type ConflictHit = { key: string; family: ConflictFamily; kind: "inst" | "exit"; tk: "a" | "b" | "none"; draft: "a" | "b" | "none" };
export type ConflictTurn = { ok: boolean; problems: string[]; unknown: string[]; claims: Claim[]; hits: ConflictHit[] };

const NAME_RE = /^[A-Za-z0-9_]{1,40}$/;
const isOpenerValue = (s: unknown): s is typeof OPENER_VALUES[number] => typeof s === "string" && (OPENER_VALUES as readonly string[]).includes(s);

/** 1つの番の言い分と食い違い（本文は返さない） */
export function instructionConflictOf(t: ConflictTurnIn): ConflictTurn {
  const problems: string[] = [];
  const unknown: string[] = [];
  const draft = typeof t.draft === "string" ? t.draft : "";
  const sent = typeof t.sent === "string" ? t.sent : "";
  if (typeof t.draft !== "string") problems.push("draft_not_string");
  if (typeof t.sent !== "string") problems.push("sent_not_string");
  if (!draft.trim() || !sent.trim()) {
    if (typeof t.draft === "string" && !draft.trim()) problems.push("draft_empty");
    if (typeof t.sent === "string" && !sent.trim()) problems.push("sent_empty");
    return { ok: false, problems, unknown, claims: [], hits: [] };
  }
  const claims: Claim[] = [];
  const put = (family: ConflictFamily, src: string, val: string) => {
    if (!claims.some((c) => c.family === family && c.src === src && c.val === val)) claims.push({ family, src, val });
  };

  // ⏰ 挨拶の決め（開口語と許す開口語）
  let allowed: string[] | null = null;
  const g = t.greeting && typeof t.greeting === "object" ? t.greeting : null;
  if (g) {
    if (isOpenerValue(g.opener)) put("opener", "greet", g.opener);
    else if (g.opener !== undefined && g.opener !== null) problems.push("greeting_opener_unknown");
    const al = Array.isArray(g.openerAllowed) ? (g.openerAllowed as unknown[]).filter(isOpenerValue) : [];
    allowed = al.length ? [...new Set(al)] : [...OPENER_VALUES]; // greeting.ts と同じ: 無い・空は全部許す
  }

  // 🔚 締めの決め
  const c = t.closer && typeof t.closer === "object" ? t.closer : null;
  if (c) {
    const kind = typeof c.kind === "string" ? c.kind : null;
    const n = typeof c.nanisotsu === "boolean" ? c.nanisotsu : null;
    if (c.nanisotsu !== undefined && c.nanisotsu !== null && n === null) problems.push("closer_nanisotsu_not_boolean");
    if (kind !== null && !NAME_RE.test(kind)) problems.push("closer_kind_not_ascii");
    if (n !== null) put("nanisotsu", "closer", String(n));
    const emptyLine = kind === "none" && n === false; // 「追加の締め文なし。「全力でサポート」「何卒よろしく」を足さない」
    for (const f of CLOSER_FAMILIES) {
      if (kind && FAMILY_KINDS[f]?.includes(kind)) put(f, "closer", "true");
      else if (f === "zenryoku" && emptyLine) put(f, "closer", "false");
    }
    if (kind && CLOSER_KINDS_WITH_EMOJI.includes(kind)) put("emoji", "closer", "true");
  }

  // 🙏 何卒の注記・🤝 了承だけの注記
  if (typeof t.noteLean === "boolean") put("nanisotsu", "note", String(t.noteLean));
  else if (t.noteLean !== undefined && t.noteLean !== null) problems.push("note_lean_not_boolean");
  if (t.ackNote === true) put("opener", "ack", "hai");
  else if (t.ackNote !== undefined && t.ackNote !== null && t.ackNote !== false) problems.push("ack_note_not_boolean");

  // 🔁 セルの型（書いてある句だけ言い分にする）
  if (typeof t.example === "string" && t.example.trim()) {
    // {name} は「〇〇様」（敬称込み・PAIR_MATRIX の型は「{name}お世話になっております」「{name}にオススメ」）→ 名前の行・挨拶の頭として外れるよう敬称付きの名に置く。ほかの {..} は中身の差し込みなので空に
    const ex = t.example.replace(/\{name\}/g, "お客様").replace(/\{[A-Za-z]+\}/g, "");
    const op = openerOf(ex).key;
    if (op === "kashikomari" || op === "hai") put("opener", "example", op);
    for (const f of CONFLICT_FAMILIES) {
      if (f === "opener" || !familyIn(f, ex)) continue;
      if (f === "zenryoku" && t.exampleCommitMaybeStripped === true) { unknown.push("example_zenryoku_maybe_stripped"); continue; }
      put(f, "example", "true");
    }
  } else if (t.example !== undefined && t.example !== null && typeof t.example !== "string") problems.push("example_not_string");

  // 出口（外した・足した句）
  if (t.exitEdits !== undefined && t.exitEdits !== null && !Array.isArray(t.exitEdits)) problems.push("exitEdits_not_array");
  for (const e of Array.isArray(t.exitEdits) ? (t.exitEdits as unknown[]) : []) {
    if (!e || typeof e !== "object") { problems.push("exitEdit_bad_row"); continue; }
    const row = e as { exit?: unknown; removed?: unknown; added?: unknown };
    const name = typeof row.exit === "string" ? row.exit : "";
    if (!NAME_RE.test(name)) { problems.push("exit_name_not_ascii"); continue; }
    if (name === REGEN_EXIT) continue;
    const join = (x: unknown) => (Array.isArray(x) ? (x as unknown[]).filter((s): s is string => typeof s === "string").join("\n") : "");
    const rem = join(row.removed), add = join(row.added);
    for (const f of CONFLICT_FAMILIES) {
      if (f === "opener") continue;
      const r = familyInFragment(f, rem), a = familyInFragment(f, add);
      if (r && !a) put(f, `exit.${name}`, "false");
      else if (a && !r) put(f, `exit.${name}`, "true");
    }
  }

  // 突き合わせ
  const hits: ConflictHit[] = [];
  const seen = new Set<string>();
  const tkOp = openerOf(sent).key, drOp = openerOf(draft).key;
  const addHit = (family: ConflictFamily, kind: "inst" | "exit", a: Claim, b: Claim) => {
    const key = `${family}.${a.src}_${a.val}~${b.src}_${b.val}`;
    if (seen.has(key)) return;
    seen.add(key);
    let tk: ConflictHit["tk"], dr: ConflictHit["draft"];
    if (family === "opener") {
      const side = (k: string): "a" | "b" | "none" => {
        const okA = a.src === "greet" ? !!allowed && allowed.includes(k) : a.val === k;
        const okB = b.val === k;
        return okA && !okB ? "a" : okB && !okA ? "b" : "none";
      };
      tk = side(tkOp); dr = side(drOp);
    } else {
      const f = family as Exclude<ConflictFamily, "opener">;
      const hasTk = familyIn(f, sent), hasDr = familyIn(f, draft);
      tk = (a.val === "true") === hasTk ? "a" : "b";
      dr = (a.val === "true") === hasDr ? "a" : "b";
    }
    hits.push({ key, family, kind, tk, draft: dr });
  };
  for (const family of CONFLICT_FAMILIES) {
    const ins = claims.filter((x) => x.family === family && !x.src.startsWith("exit."));
    if (family === "opener") {
      const greet = ins.find((x) => x.src === "greet");
      const others = ins.filter((x) => x.src !== "greet");
      if (greet && allowed) for (const o of others) if (!allowed.includes(o.val)) addHit(family, "inst", greet, o);
      for (let i = 0; i < others.length; i++) for (let j = i + 1; j < others.length; j++) {
        const x = others[i], y = others[j];
        if (x.val !== y.val) { const [a, b] = x.src < y.src ? [x, y] : [y, x]; addHit(family, "inst", a, b); }
      }
      continue;
    }
    const yes = ins.filter((x) => x.val === "true"), no = ins.filter((x) => x.val === "false");
    for (const a of yes) for (const b of no) if (a.src !== b.src) addHit(family, "inst", a, b);
    const ex = claims.filter((x) => x.family === family && x.src.startsWith("exit."));
    for (const i of ins) for (const e of ex) if (i.val !== e.val) addHit(family, "exit", i, e);
  }
  hits.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  return { ok: true, problems, unknown, claims, hits };
}

export type ConflictKeyStat = { family: ConflictFamily; kind: "inst" | "exit"; n: number; tkA: number; tkB: number; tkNone: number; draftA: number; draftB: number; draftNone: number };
export type ConflictAggregate = {
  turns: number; bad: number;
  /** 句ごとに、指示どうしが逆を言う番の数／指示と出口が逆を言う番の数 */
  inst: Record<ConflictFamily, number>; exit: Record<ConflictFamily, number>;
  /** 締めの句のどれか・どれかの句 */
  closerInst: number; closerExit: number; anyInst: number; anyExit: number;
  keys: Record<string, ConflictKeyStat>;
  unknown: Record<string, number>;
  problems: Record<string, number>;
};
const famZero = (): Record<ConflictFamily, number> => Object.fromEntries(CONFLICT_FAMILIES.map((f) => [f, 0])) as Record<ConflictFamily, number>;

/** 番の報告を束ねる（数だけ） */
export function aggregateConflicts(turns: ReadonlyArray<ConflictTurn>): ConflictAggregate {
  const a: ConflictAggregate = { turns: 0, bad: 0, inst: famZero(), exit: famZero(), closerInst: 0, closerExit: 0, anyInst: 0, anyExit: 0, keys: {}, unknown: {}, problems: {} };
  for (const t of turns) {
    for (const p of t.problems) a.problems[p] = (a.problems[p] ?? 0) + 1;
    for (const u of t.unknown) a.unknown[u] = (a.unknown[u] ?? 0) + 1;
    if (!t.ok) { a.bad++; continue; }
    a.turns++;
    const famInst = new Set<ConflictFamily>(), famExit = new Set<ConflictFamily>();
    for (const h of t.hits) {
      (h.kind === "inst" ? famInst : famExit).add(h.family);
      const s = a.keys[h.key] ?? (a.keys[h.key] = { family: h.family, kind: h.kind, n: 0, tkA: 0, tkB: 0, tkNone: 0, draftA: 0, draftB: 0, draftNone: 0 });
      s.n++;
      if (h.tk === "a") s.tkA++; else if (h.tk === "b") s.tkB++; else s.tkNone++;
      if (h.draft === "a") s.draftA++; else if (h.draft === "b") s.draftB++; else s.draftNone++;
    }
    for (const f of famInst) a.inst[f]++;
    for (const f of famExit) a.exit[f]++;
    if ([...famInst].some((f) => CLOSER_FAMILIES.includes(f))) a.closerInst++;
    if ([...famExit].some((f) => CLOSER_FAMILIES.includes(f))) a.closerExit++;
    if (famInst.size) a.anyInst++;
    if (famExit.size) a.anyExit++;
  }
  return a;
}

const KEY_OK = (k: string) => /^[\x21-\x7e]{1,100}$/.test(k);

/** 束ねの数が揃っているか（揃わなければ書かない） */
export function selfCheckConflicts(a: ConflictAggregate): string[] {
  const bad: string[] = [];
  for (const f of CONFLICT_FAMILIES) {
    if (a.inst[f] > a.turns || a.exit[f] > a.turns) bad.push(`family_over_turns:${f}`);
    const kInst = Object.values(a.keys).filter((k) => k.family === f && k.kind === "inst").reduce((s, k) => s + k.n, 0);
    const kExit = Object.values(a.keys).filter((k) => k.family === f && k.kind === "exit").reduce((s, k) => s + k.n, 0);
    if (kInst < a.inst[f] || (a.inst[f] === 0 && kInst > 0)) bad.push(`inst_keys:${f}`);
    if (kExit < a.exit[f] || (a.exit[f] === 0 && kExit > 0)) bad.push(`exit_keys:${f}`);
  }
  if (a.exit.opener !== 0) bad.push("opener_exit");
  if (a.anyInst > a.turns || a.anyExit > a.turns || a.closerInst > a.anyInst || a.closerExit > a.anyExit) bad.push("any_over");
  if (Math.max(...CONFLICT_FAMILIES.map((f) => a.inst[f])) > a.anyInst || Math.max(...CONFLICT_FAMILIES.map((f) => a.exit[f])) > a.anyExit) bad.push("any_under");
  for (const [k, s] of Object.entries(a.keys)) {
    if (!KEY_OK(k)) bad.push(`key_not_ascii_or_long:${k.slice(0, 20)}`);
    if (!k.startsWith(`${s.family}.`)) bad.push(`key_family:${k.slice(0, 40)}`);
    if ((s.kind === "exit") !== k.includes("~exit.")) bad.push(`key_kind:${k.slice(0, 40)}`);
    if (s.tkA + s.tkB + s.tkNone !== s.n || s.draftA + s.draftB + s.draftNone !== s.n) bad.push(`key_sides:${k.slice(0, 40)}`);
    if (s.family !== "opener" && (s.tkNone || s.draftNone)) bad.push(`key_none_side:${k.slice(0, 40)}`);
  }
  for (const k of [...Object.keys(a.problems), ...Object.keys(a.unknown)]) if (!KEY_OK(k)) bad.push(`key_not_ascii_or_long:${k.slice(0, 20)}`);
  return bad;
}

export type ConflictMetricRow = { metric: string; value: number; n: number; detail: Record<string, unknown> };
/** quality_daily の phrase_conflict:*（数は番の数・n は数えた番） */
export function conflictMetricRows(a: ConflictAggregate): ConflictMetricRow[] {
  const N = a.turns;
  const rows: ConflictMetricRow[] = [
    { metric: "phrase_conflict:turns", value: N, n: N, detail: { bad: a.bad, unknown: a.unknown } },
    { metric: "phrase_conflict:any.inst", value: a.anyInst, n: N, detail: {} },
    { metric: "phrase_conflict:any.exit", value: a.anyExit, n: N, detail: {} },
    { metric: "phrase_conflict:closer.inst", value: a.closerInst, n: N, detail: {} },
    { metric: "phrase_conflict:closer.exit", value: a.closerExit, n: N, detail: {} },
  ];
  for (const f of CONFLICT_FAMILIES) {
    rows.push({ metric: `phrase_conflict:${f}.inst`, value: a.inst[f], n: N, detail: {} });
    rows.push({ metric: `phrase_conflict:${f}.exit`, value: a.exit[f], n: N, detail: {} });
  }
  for (const [k, s] of Object.entries(a.keys)) rows.push({ metric: `phrase_conflict:key.${k}`, value: s.n, n: N, detail: { ...s } });
  return rows;
}

/** 食い違いの型の上位（数の多い順・鍵と数だけ） */
export function topConflictKeys(a: ConflictAggregate, kind: "inst" | "exit", top = 8): Array<{ key: string } & ConflictKeyStat> {
  return Object.entries(a.keys).filter(([, s]) => s.kind === kind).map(([key, s]) => ({ key, ...s }))
    .sort((x, y) => y.n - x.n || (x.key < y.key ? -1 : 1)).slice(0, top);
}

/** 報告の1行（「食い違いの型: 句ごとの番の数」） */
export function conflictSummaryLine(a: ConflictAggregate): string {
  const closer = (m: Record<ConflictFamily, number>) => CLOSER_FAMILIES.filter((f) => m[f]).map((f) => `${f} ${m[f]}`).join("・");
  return `食い違いの型（同じ番で指示どうしが逆）: 何卒 ${a.inst.nanisotsu}・開口語 ${a.inst.opener}・締め ${a.closerInst}${closer(a.inst) ? `（${closer(a.inst)}）` : ""}・絵文字 ${a.inst.emoji}／`
    + `指示と出口が逆: 何卒 ${a.exit.nanisotsu}・締め ${a.closerExit}${closer(a.exit) ? `（${closer(a.exit)}）` : ""}・絵文字 ${a.exit.emoji}（番 ${a.turns}）`;
}
