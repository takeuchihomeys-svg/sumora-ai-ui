// scripts/lib/exam-add-gates.ts — 積む前の関所（費用0）と、固まった依頼の見張り・断った数え（純関数）
//
// 2026-12-05 作業員D（竹内さん 12/05 朝「試験の仕組みを直して無駄な費用を削る」・統括役の頼み）:
//   昨夜は23本・約 $7.75 で、判断に使えたのは5本だけ。無駄の型のうち、積む時点で費用0で見分けられる物をここで断る。
//   ① 作業ツリーが origin/main より古い（比べた問題が少ない＝写しの無い問題・前が作れない）→ 断る（載せ直しを促す）
//   ② スイッチの要る材料がある問題（届く問題）が min(3, 目当ての数) 未満 → 断る（届かない試験に費用を使わない）
//   ③ 前（main）の基準の作業ツリーに問題の写しが無い（または今の正解と違う）問題 → 外す（前が作れず「比べられない」になる）
//   ④ 取った印（.claimed）のまま上限時間の2倍を越えた依頼 → 係が済みに移して枠を空ける（固まりの見張り）
//   ⑤ 断った理由と、断った事で浮いた見込みの費用を晩ごとに1行で数える
//   どれも試験の道具だけ（本番に関係しない）＝既定 on。止める env: EXAM_ADD_BEHIND・EXAM_ADD_REACH_MIN・EXAM_ADD_BASE_COPY・EXAM_STALE_CLAIM_SWEEP（=off）

type Env = Record<string, string | undefined>;
const offOf = (env: Env, name: string) => String(env[name] ?? "").trim().toLowerCase() === "off";

// ── ① 作業ツリーの古さ ───────────────────────────────────────
/** behind: origin/main にあって作業ツリーに無いコミットの数（読めない時は null＝断らない） */
export function behindGate(behind: number | null, env: Env = process.env): { go: boolean; why: string } {
  if (offOf(env, "EXAM_ADD_BEHIND") || behind == null || behind <= 0) return { go: true, why: "" };
  return { go: false, why: `作業ツリーが origin/main より ${behind}個古い（写しの無い問題・前が作れない問題が出て「比べた問題が少ない」になる）。載せ直す: git -C <作業ツリー> merge origin/main（それでも積む時は --allow-behind）` };
}

// ── ② 届く問題の数 ───────────────────────────────────────────
export type ReachRow = { sw: string; needs: readonly string[]; noMaterial: readonly string[]; withMaterial: readonly string[]; unknown: readonly string[] };
/** 要る材料の表があるスイッチで、材料のある問題（前の回が無く分からない問題も届く側に数える）が min(3, 目当ての数) 未満なら断る */
export function reachCountGate(rows: readonly ReachRow[], targets: readonly string[], env: Env = process.env, min = 3): { block: Array<{ sw: string; reached: number; need: number }> } {
  if (offOf(env, "EXAM_ADD_REACH_MIN") || !targets.length) return { block: [] };
  const need = Math.max(1, Math.min(min, targets.length));
  const block: Array<{ sw: string; reached: number; need: number }> = [];
  for (const r of rows) {
    if (!r.needs.length) continue; // 材料の表が無いスイッチは積む前には分からない（断らない）
    const reached = targets.filter((id) => r.withMaterial.includes(id) || r.unknown.includes(id)).length;
    if (reached < need) block.push({ sw: r.sw, reached, need });
  }
  return { block };
}

// ── ③ 前（main）の写し ─────────────────────────────────────
/** 前の基準の作業ツリーの problems.json に写しが無い・今の作業ツリーの写しと違う問題（外す）。main 側が読めない時は空（外さない） */
export function missingBaseCopies(ids: readonly string[], cwdProblems: ReadonlyMap<string, string>, mainProblems: ReadonlyMap<string, string> | null, env: Env = process.env): string[] {
  if (offOf(env, "EXAM_ADD_BASE_COPY") || !mainProblems || !mainProblems.size) return [];
  return ids.filter((id) => !mainProblems.has(id) || (cwdProblems.has(id) && cwdProblems.get(id) !== mainProblems.get(id)));
}
// ── spec に無い問題の分け方（2026-12-12 作業員C）─────────────────────
/**
 * 依頼の作業ツリーの spec.json に無い問題を「main でも外された（退いた）」と「作業ツリーが古い」に分ける（純）。
 *   12/11 晩 c-far-other-first（q435）・c-our-parts-wide（q147）は、作業ツリーが新しい main（ee6d92180）なのに「作業ツリーが古い」で断られた。
 *   本当は 655683ed9（作業員H・従業員の番の問題13問を外す）で main の spec から外れていた＝依頼の名簿が古い。
 *   退いた問題は依頼から外して残りで積み、古い作業ツリーは今まで通り断る。origin/main の spec が読めない時は全部「古い」（今まで通り）
 */
export function splitSpecMissing(missing: readonly string[], mainSpecIds: ReadonlySet<string> | null, everInMain: (id: string) => boolean = () => true): { retired: string[]; stale: string[]; notMerged: string[] } {
  // 2026-12-12 作業員C（統括役の 12/12 晩: R2 の q627・q628 は exam-night の spec.json にだけ足され main に未コミット）: main に一度も無い問題は「退いた」でなく「まだ main に入っていない」＝断る（黙って外さない）
  if (!mainSpecIds || !mainSpecIds.size) return { retired: [], stale: [...missing], notMerged: [] };
  const gone = missing.filter((id) => !mainSpecIds.has(id));
  return { retired: gone.filter((id) => everInMain(id)), stale: missing.filter((id) => mainSpecIds.has(id)), notMerged: gone.filter((id) => !everInMain(id)) };
}


/** problems.json の中身から、問題ごとの比べる鍵（会話・時刻・正解）を作る（builtAt など作った時刻は比べない） */
export function problemKeys(raw: unknown): Map<string, string> {
  const arr = (Array.isArray(raw) ? raw : (raw as { problems?: unknown[] } | null)?.problems ?? Object.values((raw ?? {}) as Record<string, unknown>)) as Array<Record<string, unknown>>;
  const m = new Map<string, string>();
  for (const p of arr) { if (p && typeof p.id === "string") m.set(p.id, JSON.stringify([p.conv ?? null, p.at ?? null, p.accept ?? null, p.mustNot ?? null, p.customer ?? null])); }
  return m;
}

// ── ⑥ 問題の置き場の食い違い（2026-12-09 作業員D・統括役の頼み・作業員C の 12/09 昼の件）────────────
//   作業ツリー c-search-brain-1209 の problems.json（424問）に q562〜q565 が無く、共有の置き場（.claude/exam-cache/brain-exam-problems）と exam-night には有った。
//   そのまま積むと「問題が無い」になる所だった（作業ツリー側だけ古い）。積む前に、依頼の --only・--eff の番号を作業ツリーの problems.json と置き場で突き合わせ、
//   ・作業ツリーに無い番号（置き場にだけ有る・どちらにも無い）→ 断る（brain-exam.ts の置き場からの書き直し・brain-exam-add --rebuild --only= で載せてから積む）
//   ・同じ番号で会話か時刻が置き場のどれとも違う → 取り違えとして断る（置き場に無い番号は比べない）。止める env: EXAM_ADD_STORE_CHECK=off
export type StoreEntry = { conv: string | null; at: string | null };
const atKey = (x: unknown): string | null => { if (x == null) return null; const t = Date.parse(String(x)); return Number.isFinite(t) ? String(t) : String(x); };
/** problemKeys の値（JSON の [conv, at, …]）から会話と時刻 */
export function keyConvAt(key: string | undefined): StoreEntry | null { if (!key) return null; try { const a = JSON.parse(key) as unknown[]; return { conv: a[0] == null ? null : String(a[0]), at: a[1] == null ? null : String(a[1]) }; } catch { return null; } }
export function storeMismatch(ids: readonly string[], cwdProblems: ReadonlyMap<string, string>, storeOf: (id: string) => StoreEntry[] | null, env: Env = process.env): { missing: string[]; clash: string[]; inStoreOnly: string[] } {
  const out = { missing: [] as string[], clash: [] as string[], inStoreOnly: [] as string[] };
  if (offOf(env, "EXAM_ADD_STORE_CHECK")) return out;
  for (const id of [...new Set(ids)]) {
    const st = storeOf(id);
    if (!cwdProblems.has(id)) { out.missing.push(id); if (st && st.length) out.inStoreOnly.push(id); continue; }
    if (!st || !st.length) continue;
    const mine = keyConvAt(cwdProblems.get(id));
    if (!mine) continue;
    if (!st.some((e) => e.conv === mine.conv && atKey(e.at) === atKey(mine.at))) out.clash.push(id);
  }
  return out;
}

// ── ④ 固まりの見張り ─────────────────────────────────────────
export type ClaimFile = { file: string; label: string; runner?: string | null; claimedAtMs: number; maxMin: number };
/** 取った印のまま上限時間の2倍（最低80分）を越えた試験の依頼。今この係が流している label は除く・tsc の依頼は見ない */
export function staleClaimsOf(files: readonly ClaimFile[], nowMs: number, running: ReadonlySet<string>, env: Env = process.env): ClaimFile[] {
  if (offOf(env, "EXAM_STALE_CLAIM_SWEEP")) return [];
  return files.filter((f) => !running.has(f.label) && f.runner !== "tsc" && f.runner !== "tsc-remote"
    && nowMs - f.claimedAtMs > Math.max(80, 2 * (f.maxMin > 0 ? f.maxMin : 40)) * 60_000);
}

// ── ⑤ 断った数え ─────────────────────────────────────────────
export type Refusal = { at: string; label: string; kind: string; why: string; usd: number | null };
/** 晩（JST 12時〜翌12時）の範囲 */
export function nightRangeOf(nowMs: number): { from: number; to: number } {
  const j = new Date(nowMs + 9 * 3600_000);
  let start = Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate(), 12) - 9 * 3600_000;
  if (nowMs < start) start -= 86_400_000;
  return { from: start, to: start + 86_400_000 };
}
/** その晩に断った数と、浮いた見込みの費用の1行 */
export function refusalLine(rows: readonly Refusal[], nowMs: number): string {
  const { from, to } = nightRangeOf(nowMs);
  const xs = rows.filter((r) => { const t = Date.parse(r.at); return t >= from && t < to; });
  if (!xs.length) return "積む前の関所: この晩に断った依頼 0本";
  const by = new Map<string, number>(); let usd = 0, unknown = 0;
  for (const r of xs) { by.set(r.kind, (by.get(r.kind) ?? 0) + 1); if (r.usd != null) usd += r.usd; else unknown++; }
  return `積む前の関所: この晩に断った依頼 ${xs.length}本（${[...by].map(([k, n]) => `${k} ${n}`).join("・")}）・浮いた見込み $${usd.toFixed(2)}${unknown ? `（見込みの無い ${unknown}本を除く）` : ""}`;
}
/** 断った理由の文から種類 */
export function refusalKindOf(why: string): string {
  if (/問題の置き場/.test(why)) return "問題の置き場";
  if (/積まない（二重）/.test(why)) return "二重"; // 2026-12-09 作業員C（exam-dup-guard.ts）
  if (/origin\/main より/.test(why)) return "作業ツリーが古い";
  if (/届く問題|材料のある問題/.test(why)) return "届かない";
  if (/前の基準|写しが無い/.test(why)) return "前が作れない";
  if (/晩の上限/.test(why)) return "晩の上限";
  if (/同じスイッチ/.test(why)) return "重なり";
  if (/env の名前/.test(why)) return "env の名前";
  if (/点検/.test(why)) return "点検";
  return "その他";
}
