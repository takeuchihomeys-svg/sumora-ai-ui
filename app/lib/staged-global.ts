// app/lib/staged-global.ts — 画面からも読まれる部品が、switch-stage を import せずに段階で読む口（純関数・2026-12-06 作業員D）
//   サーバーで switch-stage が読み込まれると globalThis.__switchStagedOn が置かれる（app/lib/switch-stage.ts の末尾）。
//   置かれていない所（画面・テスト・台本）は今まで通り env の =on だけ。company-facts・action-ledger の同じ形（LEDGER_ESTIMATE_DECL_WIDE 等）を1か所に。
type Env = Record<string, string | undefined>;
type DefaultStage = { kind: "off" } | { kind: "all" };
type StagedFn = (name: string, env: Env, d: DefaultStage) => boolean;

/** 段階で読む（既定 off）。口が無い所は env の =on だけ（今の答えと同じ）。
 *  2026-12-16 作業員W1（統括役の頼み・stage-coverage の落ち）: 既定 on の物は第3引数 { kind: "all" }。口が無い所は env の =off で止まるだけ（今までの !== "off" と同じ答え） */
export function stagedOnGlobal(name: string, env: Env = typeof process !== "undefined" ? process.env : {}, d: DefaultStage = { kind: "off" }): boolean {
  const g = (globalThis as { __switchStagedOn?: StagedFn }).__switchStagedOn;
  if (g) return g(name, env, d);
  const v = (env[name] ?? "").trim().toLowerCase();
  return d.kind === "all" ? v !== "off" : v === "on";
}
