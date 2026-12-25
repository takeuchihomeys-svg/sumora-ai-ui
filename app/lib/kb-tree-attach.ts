// app/lib/kb-tree-attach.ts — 設計知見の決め（P1）を P0 の親6本（A〜F）の木へつなぐ案と、親ごとの決めの入り方（純関数・DB/LLM なし）
//
// 2026-12-24 作業員W1（台帳 #1636・統括役の頼み 12/24 19時半・KB 6e944b44「忘れない土台」）:
//   決めの木は、今の P1 1,556本のうち P0 に着くのが 710本（46%）、直近30日の P1 437本では 14本（3%）だけ。
//   kb-insert.ts が親を付けるのは札「絶対・最優先」の行（P0 の木）と DeepSeek が「子」と言った行（近さ 0.72 以上）だけで、
//   owner-questions.ts の答えの行（竹内さんの決定）は親なしで入る＝新しい決めほど木の外に落ちていた。
//   付け方は埋め込みだけ（LLM なし）。親6本の題との近さで一番近い親を選ぶ形は、今の木（根が親6本に着く P1 710本）と 270本（38%）しか
//   合わなかった（親6本の題はどれも抽象的で、1番と2番の近さの差は 0.02〜0.04）。今の木で根の分かっている近い P1 の10本の多数を取る形は、
//   日付で分けた当て直し（1日より前の行だけを近所にする）で、8本以上が同じ根の時 296本中252本（85%）が今の木と合う。
//   6〜7本は 209本中118本（56%）・4〜5本は 40% なので、8本以上だけを付け、残りは要確認（案の根と票の数を添える・付けない）。
//   書く側（kb-insert・owner-questions・scripts/kb-tree-attach.ts）は scripts/lib/kb-tree-attach-server.ts。
// テスト: app/lib/__tests__/kb-tree-attach.test.ts

/** P0 の親6本（竹内さんの決め・11/07「親の木」→ 11/10 の F まで）。id は system_design_thinking の id。変える時は竹内さんの決めの後だけ */
export const KB_TREE_ROOTS: ReadonlyArray<{ key: "A" | "B" | "C" | "D" | "E" | "F"; id: string; label: string }> = [
  { key: "A", id: "ca55d42b-611e-4c7d-b163-dfc8eb437522", label: "AIX と返信の分け方" },
  { key: "B", id: "9eb6aa9c-3ddf-4aed-964d-8b4cfd50ed76", label: "判断はブレイン基準" },
  { key: "C", id: "2e164f41-0c9e-4f9d-bef8-8cb00486d02a", label: "竹内さんに近づける" },
  { key: "D", id: "575a7cd5-c265-4aec-9c7c-0bdf4c5ba96b", label: "統括の芯" },
  { key: "E", id: "8805bd74-c5a7-4c0d-b9d5-829b20df70b2", label: "弱い所はその場で直す" },
  { key: "F", id: "ecd7b961-b124-47f8-a02d-abe1ec94a07f", label: "一通を両側から細かく読む" },
];
/** 近い P1 の何本で決めるか・何本そろえば付けるか（上の当て直しの線）。
 *  RPC で取る近い行の数は段で広げる（根の分かっている P1 は今の行の約2割だが、新しい決めの近所は新しい決め＝木の外が多い。
 *  12/24 の試し: 100行では8本中7本が10本に届かなかった）。並びは近い順なので、根の分かっている行を上から10本取れば当て直しと同じ近所になる */
export const TREE_ATTACH_K = 10;
export const TREE_ATTACH_MIN_AGREE = 8;
export const TREE_ATTACH_NEIGHBOR_STEPS: ReadonlyArray<number> = [100, 600, 2000];
export const TREE_MAX_DEPTH = 15;

export type TreeLink = { id: string; parent: string | null; priority: number | null; is_current: boolean | null };
export type TreeTop = { top: string; root: string | null; depth: number; cycle: boolean };

export function rootIds(): Set<string> { return new Set(KB_TREE_ROOTS.map((r) => r.id)); }
/** 親の id → 「A（AIX と返信の分け方）」。親6本の外は先頭8字 */
export function rootLabel(id: string | null): string {
  if (!id) return "—";
  const r = KB_TREE_ROOTS.find((x) => x.id === id);
  return r ? `${r.key}（${r.label}）` : id.slice(0, 8);
}

/** 親をたどった一番上（top）と、それが親6本なら root。輪（cycle）・深すぎる鎖は root なし */
export function treeTop(id: string, byId: ReadonlyMap<string, TreeLink>, roots: ReadonlySet<string> = rootIds(), maxDepth = TREE_MAX_DEPTH): TreeTop {
  let cur = id, depth = 0;
  const seen = new Set<string>([id]);
  for (;;) {
    const p = byId.get(cur)?.parent ?? null;
    if (!p) break;
    if (seen.has(p)) return { top: cur, root: null, depth, cycle: true };
    seen.add(p); cur = p; depth++;
    if (depth >= maxDepth) return { top: cur, root: null, depth, cycle: false };
  }
  return { top: cur, root: roots.has(cur) ? cur : null, depth, cycle: false };
}

/** 票を入れられる行＝今の P1 で、鎖が親6本のどれかに着く行（その根を返す）。親6本そのものは票に入れない */
export function labelerOf(byId: ReadonlyMap<string, TreeLink>, roots: ReadonlySet<string> = rootIds()): (id: string) => string | null {
  const memo = new Map<string, string | null>();
  return (id: string) => {
    if (memo.has(id)) return memo.get(id)!;
    const r = byId.get(id);
    const v = r && r.is_current !== false && r.priority === 1 && !roots.has(id) ? treeTop(id, byId, roots).root : null;
    memo.set(id, v);
    return v;
  };
}

export type RootVote = { root: string; n: number; w: number };
export type AttachPlan = { id: string; state: "attach" | "review" | "thin"; root: string | null; agree: number; used: number; votes: RootVote[]; why: string };

/** 近い順の行（自分は除く）から、票を入れられる P1 を上から k 本取り、根ごとに数える。勝ちは近さの和・付けるのは勝ちが minAgree 本以上の時だけ */
export function voteRoot(id: string, neighbors: ReadonlyArray<{ id: string; similarity: number }>, labelOf: (id: string) => string | null, o: { k?: number; minAgree?: number } = {}): AttachPlan {
  const k = o.k ?? TREE_ATTACH_K, minAgree = o.minAgree ?? TREE_ATTACH_MIN_AGREE;
  const m = new Map<string, RootVote>();
  let used = 0;
  for (const nb of [...neighbors].sort((a, b) => b.similarity - a.similarity)) {
    if (nb.id === id) continue;
    const root = labelOf(nb.id);
    if (!root) continue;
    const v = m.get(root) ?? { root, n: 0, w: 0 };
    v.n++; v.w += nb.similarity; m.set(root, v);
    if (++used >= k) break;
  }
  const votes = [...m.values()].map((v) => ({ ...v, w: Math.round(v.w * 1000) / 1000 })).sort((a, b) => b.w - a.w || b.n - a.n);
  const best = votes[0] ?? null;
  if (used < k) return { id, state: "thin", root: best?.root ?? null, agree: best?.n ?? 0, used, votes, why: `根の分かっている近い P1 が ${used} 本（${k} 本に足りない）` };
  if (best && best.n >= minAgree) return { id, state: "attach", root: best.root, agree: best.n, used, votes, why: `近い P1 ${k} 本のうち ${best.n} 本が ${rootLabel(best.root)}` };
  return { id, state: "review", root: best?.root ?? null, agree: best?.n ?? 0, used, votes, why: `票が割れた（${votes.map((v) => `${rootLabel(v.root).slice(0, 1)} ${v.n}`).join("・")}）` };
}

/** 近い順の並び（手元で数える時）: pool の行との近さ（cos）を高い順に。pool に自分がいても voteRoot が除く */
export function neighborsLocal(v: ReadonlyArray<number>, pool: ReadonlyArray<{ id: string; v: ReadonlyArray<number> }>): Array<{ id: string; similarity: number }> {
  const cos = (a: ReadonlyArray<number>, b: ReadonlyArray<number>) => { let s = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return s / (Math.sqrt(x * y) || 1); };
  return pool.map((p) => ({ id: p.id, similarity: cos(v, p.v) })).sort((a, b) => b.similarity - a.similarity);
}

/** 木の外の行の付け先（重ねない）: 親の無い今の P1 は自分・親の鎖が親6本に着かない行は鎖の一番上（今の P1/P2 で親が無い時）。
 *  輪・退役した上・親6本の外の P0 の下は付けられない（stuck・理由つき）。もう根に着く行は数えない */
export type StuckKind = "cycle" | "deep" | "missing" | "retired" | "extra_p0" | "priority";
export const STUCK_JA: Record<StuckKind, string> = { cycle: "輪", deep: "鎖が深すぎる", missing: "鎖の上が表に無い", retired: "鎖の上が退役", extra_p0: "親6本の外の P0 の下", priority: "鎖の上が P3 か段なし" };
export function attachTargetsOf(ids: ReadonlyArray<string>, byId: ReadonlyMap<string, TreeLink>, roots: ReadonlySet<string> = rootIds()): { targets: string[]; via: Map<string, string[]>; stuck: Array<{ id: string; why: string; kind: StuckKind }> } {
  const targets: string[] = [];
  const via = new Map<string, string[]>();
  const stuck: Array<{ id: string; why: string; kind: StuckKind }> = [];
  for (const id of ids) {
    const t = treeTop(id, byId, roots);
    if (t.root) continue;
    if (t.cycle) { stuck.push({ id, kind: "cycle", why: "親の鎖が輪になっている" }); continue; }
    if (t.depth >= TREE_MAX_DEPTH) { stuck.push({ id, kind: "deep", why: `親の鎖が ${TREE_MAX_DEPTH} 段より深い` }); continue; }
    const top = byId.get(t.top);
    if (!top) { stuck.push({ id, kind: "missing", why: `鎖の上 ${t.top.slice(0, 8)} が表に無い` }); continue; }
    if (top.is_current === false) { stuck.push({ id, kind: "retired", why: `鎖の上 ${t.top.slice(0, 8)} が退役している` }); continue; }
    if (top.priority === 0) { stuck.push({ id, kind: "extra_p0", why: `鎖の上が親6本の外の P0 ${t.top.slice(0, 8)}（竹内さんに聞く）` }); continue; }
    if (top.priority !== 1 && top.priority !== 2) { stuck.push({ id, kind: "priority", why: `鎖の上 ${t.top.slice(0, 8)} の段が P${top.priority ?? "-"}` }); continue; }
    if (!via.has(t.top)) { via.set(t.top, []); targets.push(t.top); }
    if (t.top !== id) via.get(t.top)!.push(id);
  }
  return { targets, via, stuck };
}

// ── 親ごとの決めの入り方（朝の1枚・③）──────────────────────────────────────────────
//   check-decisions-reflected の分け（入っている／一部だけ／止めたまま／台帳にあるが作りかけ／作っていない／考え方／迷う）を、決めの根（親6本）ごとに数える。
//   統括役の言葉の3つへの寄せ（私の寄せ方）: 本番に入った＝入っている（一部だけは別に添える）／作ったまま off＝止めたまま／作っていない＝作っていない＋台帳で作りかけ。
//   考え方・迷うは作る物の数に入れない（数だけ添える）。根に着かない決めは「木の外」で別に数える
export type DecisionStatusLite = "in" | "partial" | "built_off" | "in_ledger" | "principle" | "unsure" | "not_built";
export type TreeDecisionCount = { root: string | null; n: number; in: number; partial: number; built_off: number; not_built: number; in_ledger: number; principle: number; unsure: number };
export function treeDecisionCounts(verdicts: ReadonlyArray<{ kbId: string | null; status: DecisionStatusLite }>, byId: ReadonlyMap<string, TreeLink>, roots: ReadonlySet<string> = rootIds()): TreeDecisionCount[] {
  const zero = (root: string | null): TreeDecisionCount => ({ root, n: 0, in: 0, partial: 0, built_off: 0, not_built: 0, in_ledger: 0, principle: 0, unsure: 0 });
  const by = new Map<string | null, TreeDecisionCount>([...KB_TREE_ROOTS.map((r) => [r.id, zero(r.id)] as [string, TreeDecisionCount]), [null, zero(null)]]);
  for (const v of verdicts) {
    if (!v.kbId) continue;
    const root = roots.has(v.kbId) ? v.kbId : treeTop(v.kbId, byId, roots).root;
    const c = by.get(root) ?? by.get(null)!;
    c.n++; c[v.status]++;
  }
  return [...by.values()];
}
/** 朝の1枚の行（親6本＋木の外・C 確かめ）。一番「入っていない」が多い親に印 */
export function treeDecisionLines(counts: ReadonlyArray<TreeDecisionCount>): string[] {
  const todo = (c: TreeDecisionCount) => c.built_off + c.not_built + c.in_ledger;
  const inRoots = counts.filter((c) => c.root);
  const worst = [...inRoots].sort((a, b) => todo(b) - todo(a))[0];
  const outside = counts.find((c) => !c.root);
  const line = (c: TreeDecisionCount) => `- ${c.root ? rootLabel(c.root) : "木の外（親6本に着かない）"}${c.root && worst && c.root === worst.root && todo(c) > 0 ? " ◀ 入っていないが一番多い" : ""}: 決め ${c.n}｜本番に入った ${c.in}${c.partial ? `（ほかに一部だけ ${c.partial}）` : ""}・作ったまま off ${c.built_off}・作っていない ${c.not_built + c.in_ledger}${c.in_ledger ? `（うち台帳で作りかけ ${c.in_ledger}）` : ""}${c.principle || c.unsure ? `｜数えない: 考え方 ${c.principle}・迷う ${c.unsure}` : ""}`;
  return [`### 決めの木の親ごとの入り方（C 確かめ・check-decisions-reflected の分けを根の親6本で数える）`, ...inRoots.map(line), ...(outside ? [line(outside)] : [])];
}
