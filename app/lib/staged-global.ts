// app/lib/staged-global.ts — 画面からも読まれる部品が、switch-stage を import せずに段階で読む口（純関数・2026-12-06 作業員D）
//   サーバーで switch-stage が読み込まれると globalThis.__switchStagedOn が置かれる（app/lib/switch-stage.ts の末尾）。
//   置かれていない所（画面・テスト・台本）は今まで通り env の =on だけ。company-facts・action-ledger の同じ形（LEDGER_ESTIMATE_DECL_WIDE 等）を1か所に。
type Env = Record<string, string | undefined>;
type StagedFn = (name: string, env: Env, d: { kind: "off" }) => boolean;

/** 段階で読む（既定 off）。口が無い所は env の =on だけ（今の答えと同じ） */
export function stagedOnGlobal(name: string, env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: StagedFn }).__switchStagedOn;
  return g ? g(name, env, { kind: "off" }) : (env[name] ?? "").trim().toLowerCase() === "on";
}
