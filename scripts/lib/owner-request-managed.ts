// scripts/lib/owner-request-managed.ts — 竹内さんの頼み（work_items の origin=owner_request）の管理の見張り（台帳 #1723・#1701 の束の (4)・LLM なし・DB に書かない）
//
// 2026-12-25 作業員W1（統括役 12/25 09:26 の頼み）: 今朝 #1723 で台帳を全部見ると、開いている竹内さんの頼みのうち 107行が持ち主なし／もういない作業員の物だった。
//   そのうち 31行は 12/23 の棚卸しで「済み」「置き換え」と判定されたのに、竹内さんなしで閉じない決まりのため waiting_owner のまま止まり、竹内さんへの問いが
//   1つも作られていなかった（#973 は待っていた問い 524d96f7 が obsolete・#996・#997 は待つ先の問いが無いまま 12/08 から）。同じ形を流れの点検で自動で見つける。
//   赤の条件（ownerRequestVerdict）:
//     ① stage が done／dropped／on／passed 以外の owner_request で、持ち主が今いる人でない
//        （今いる人＝直近 PEOPLE_WINDOW_HOURS 時間に work_log の actor に出た人＋統括役。表記ゆれ「W2」「作業員W2」「統括役（棚卸し）」は同じに見る＝normalizeActor）
//     ② stage=waiting_owner なのに、開いた owner_questions（status=open）がその行を指していない
//        （問いの source_ref に「#<id>」がある・行の next_step に問いの id の頭8字がある・行の owner_question_uuid がその問い のどれか＝questionPointsTo）
//   数と例の id を why に出す。読みは軽い3回（開いた owner_request の行・48時間の work_log の actor・開いた問い）。
// テスト: scripts/lib/__tests__/owner-request-managed.test.ts
import { fetchAllRowsResult } from "./fetch-all-rows";

/** 閉じた段（この段の行は見ない） */
export const OWNER_REQUEST_CLOSED_STAGES: readonly string[] = ["done", "dropped", "on", "passed"];
/** 今いる人の窓（直近48時間に work_log に出た人） */
export const PEOPLE_WINDOW_HOURS = 48;
/** 統括役はいつも今いる人 */
export const COORDINATOR = "統括役";

/** 名前の表記ゆれを1つにする: 空白を除く・終わりの（…）を除く（「統括役（棚卸し）」→「統括役」）・「W2」→「作業員W2」・全角は半角に */
export function normalizeActor(s: string | null | undefined): string {
  let t = String(s ?? "").normalize("NFKC").replace(/\s+/g, "");
  t = t.replace(/[(（][^()（）]*[)）]$/u, "");
  if (/^W\d+$/i.test(t)) t = `作業員${t.toUpperCase()}`;
  return t;
}
/** 今いる人（直近の work_log の actor の名を1つにした物＋統括役） */
export function currentPeople(actors: ReadonlyArray<string | null | undefined>): Set<string> {
  const s = new Set<string>([COORDINATOR]);
  for (const a of actors) { const n = normalizeActor(a); if (n) s.add(n); }
  return s;
}
/** 持ち主の欄の名を1人ずつ（「作業員W1・W2」→ 作業員W1・作業員W2・名は normalizeActor・重なりなし）。流れの点検の作業員の見張り（stall-detectors の workersOf）も使う */
export function ownerParts(owner: string | null | undefined): string[] {
  return [...new Set(String(owner ?? "").split(/[・／/、,]/).map(normalizeActor).filter(Boolean))];
}
/** 持ち主の欄に名が2つ以上ある時（「作業員W1・W2」）は、どれか1人が今いれば今いる人の物 */
export function ownerIsCurrent(owner: string | null | undefined, people: ReadonlySet<string>): boolean {
  return ownerParts(owner).some((p) => people.has(p));
}

export type OwnerRequestRow = { id: number; stage: string; owner: string | null; next_step: string | null; owner_question_uuid?: string | null; origin?: string | null };
export type OpenQuestion = { id: string; source_ref: string | null; question?: string | null };

/** source_ref の「#<数字>」（#9730 は #973 ではない・全角の「＃９７３」も同じに見る）
 *  2026-12-25 統括役（19時台の見回り）: source_ref 全体が # の無い番号の並び（「5,12,45,77」「7、313」）の時も番号として読む。12/23 の問い f447b972・e78ef770 が
 *  この形で、点検が紐づけを読めず、本当に竹内さんの答えを待っている行を「問いが無い」と赤にした（統括役がその赤を信じて12行を todo に動かしかけた）。
 *  日付や KB の頭8字（「9/20」「701730c4」）を拾わないよう、並び以外の字が1つでもあれば並びとしては読まない */
export function refIdsOf(sourceRef: string | null | undefined): Set<number> {
  const s = String(sourceRef ?? "").normalize("NFKC");
  const ids = [...s.matchAll(/#(\d+)(?!\d)/g)].map((m) => Number(m[1]));
  const bare = s.trim();
  if (/^\d{1,5}(?:\s*[,、]\s*\d{1,5})*$/.test(bare)) ids.push(...bare.split(/\s*[,、]\s*/).map(Number));
  return new Set(ids);
}
/** 開いた問いがその行を指しているか（問いの source_ref の #id・行の next_step の問いの頭8字・行の owner_question_uuid） */
export function questionPointsTo(row: Pick<OwnerRequestRow, "id" | "next_step" | "owner_question_uuid">, q: OpenQuestion): boolean {
  if (refIdsOf(q.source_ref).has(Number(row.id))) return true;
  const id8 = String(q.id ?? "").slice(0, 8);
  if (id8.length === 8 && String(row.next_step ?? "").includes(id8)) return true;
  return !!row.owner_question_uuid && row.owner_question_uuid === q.id;
}

export type OwnerRequestFact = {
  /** 開いた竹内さんの頼み（閉じた段の外）の行の数 */
  open: number;
  /** その中で waiting_owner の行の数 */
  waiting: number;
  /** ① 持ち主が今いる人でない行（id の順） */
  unowned: Array<{ id: number; owner: string | null }>;
  /** ② waiting_owner なのに開いた問いが指していない行の id（id の順） */
  waitingNoQuestion: number[];
  /** ② のうち、開いた問いの本文に「#<id>」が出る行と、その問いの頭8字（2026-12-25 統括役: 本文の番号だけでは指したことにしない＝受け皿として書いた番号で緑にしない。
   *  直す人に「この問いの source_ref に #番号を足せば緑」と見せるだけ。12/24 の問い 50d09933 は本文にだけ #43・#47・#62・#126 があった） */
  waitingHint?: Array<{ id: number; q8: string }>;
  /** 今いる人（名を1つにした物） */
  people: string[];
  openQuestions: number;
};

export function ownerRequestFactOf(rows: ReadonlyArray<OwnerRequestRow>, actors: ReadonlyArray<string | null | undefined>, questions: ReadonlyArray<OpenQuestion>): OwnerRequestFact {
  const people = currentPeople(actors);
  const open = rows.filter((r) => !!r && (r.origin == null || r.origin === "owner_request") && !OWNER_REQUEST_CLOSED_STAGES.includes(String(r.stage)));
  const waiting = open.filter((r) => r.stage === "waiting_owner");
  const waitingNoQuestion = waiting.filter((r) => !questions.some((q) => questionPointsTo(r, q))).map((r) => Number(r.id)).sort((a, b) => a - b);
  const waitingHint = waitingNoQuestion.flatMap((id) => {
    const q = questions.find((x) => [...String(x.question ?? "").normalize("NFKC").matchAll(/#(\d+)(?!\d)/g)].some((m) => Number(m[1]) === id));
    return q ? [{ id, q8: String(q.id ?? "").slice(0, 8) }] : [];
  });
  return {
    open: open.length,
    waiting: waiting.length,
    unowned: open.filter((r) => !ownerIsCurrent(r.owner, people)).map((r) => ({ id: Number(r.id), owner: r.owner ?? null })).sort((a, b) => a.id - b.id),
    waitingNoQuestion,
    waitingHint,
    people: [...people].sort(),
    openQuestions: questions.length,
  };
}

const ex = (ids: number[], n = 6) => `${ids.slice(0, n).map((x) => `#${x}`).join("・")}${ids.length > n ? ` ほか${ids.length - n}` : ""}`;
export function ownerRequestVerdict(f: OwnerRequestFact | null | undefined): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "unknown", why: "work_items・work_log・owner_questions を読めなかった（竹内さんの頼みの管理の読み）" };
  const who = (() => {
    const c = new Map<string, number>();
    for (const u of f.unowned) { const k = u.owner?.trim() ? u.owner.trim() : "なし"; c.set(k, (c.get(k) ?? 0) + 1); }
    return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${v}`).join("・");
  })();
  const bad: string[] = [];
  if (f.unowned.length) bad.push(`① 持ち主が今いない ${f.unowned.length}行（${ex(f.unowned.map((u) => u.id))}・持ち主: ${who}）`);
  if (f.waitingNoQuestion.length) {
    const hint = f.waitingHint ?? [];
    const hintText = hint.length ? `・うち ${hint.length}行は開いた問いの本文に #番号がある＝その問いの source_ref に #番号を足せば緑（${hint.slice(0, 4).map((h) => `#${h.id}→問い ${h.q8}`).join("・")}${hint.length > 4 ? ` ほか${hint.length - 4}` : ""}）` : "";
    bad.push(`② 答え待ち（waiting_owner）なのに開いた問いが指していない ${f.waitingNoQuestion.length}行（${ex(f.waitingNoQuestion)}${hintText}）`);
  }
  const base = `開いた竹内さんの頼み ${f.open}行・答え待ち ${f.waiting}行・開いた問い ${f.openQuestions}・今いる人 ${f.people.join("・")}`;
  return bad.length ? { state: "bad", why: `${bad.join("／")}（${base}）` } : { state: "ok", why: `持ち主なし 0・答え待ちは全部開いた問いを指す（${base}）` };
}

// ─── 読み（DB は読むだけ・軽い3回） ─────────────────────────────────────────────────
type Sb = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
export async function ownerRequestFacts(sb: Sb, nowMs: number): Promise<OwnerRequestFact> {
  const closed = `(${OWNER_REQUEST_CLOSED_STAGES.join(",")})`;
  const rows = await fetchAllRowsResult<OwnerRequestRow>((a, b) => sb.from("work_items").select("id, stage, owner, next_step, owner_question_uuid, origin")
    .eq("origin", "owner_request").not("stage", "in", closed).order("id").range(a, b), { max: 5000, label: "owner_request の開いた行" });
  if (rows.error) throw new Error(`work_items: ${rows.error.message}`);
  const since = new Date(nowMs - PEOPLE_WINDOW_HOURS * 3_600_000).toISOString();
  const actors = await fetchAllRowsResult<{ actor: string | null }>((a, b) => sb.from("work_log").select("actor").gte("created_at", since).not("actor", "is", null).order("id").range(a, b), { max: 20000, label: "work_log の actor（48時間）" });
  if (actors.error) throw new Error(`work_log: ${actors.error.message}`);
  const qs = await fetchAllRowsResult<OpenQuestion>((a, b) => sb.from("owner_questions").select("id, source_ref, question").eq("status", "open").order("id").range(a, b), { max: 5000, label: "owner_questions の開いた問い" });
  if (qs.error) throw new Error(`owner_questions: ${qs.error.message}`);
  return ownerRequestFactOf(rows.data ?? [], (actors.data ?? []).map((r) => r.actor), qs.data ?? []);
}
