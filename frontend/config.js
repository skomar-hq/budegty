// ============================================================================
// Budget à deux — V2 — Configuration Supabase
// ============================================================================
// Projet Supabase (créé le 2026-11-26) :
//   https://tjyjhchucfmwdtptwdcg.supabase.co
// Dépôt GitHub : https://github.com/skomar-hq/budegty
//
//   SUPABASE_URL      : Project URL du projet Supabase
//   SUPABASE_ANON_KEY : clé « publishable » (sb_publishable_…) — l'ancien
//                       nom de cette clé était « anon public ». Elle est
//                       faite pour le navigateur : elle ne donne accès
//                       qu'à ce que les politiques RLS du schéma autorisent.
//
// NE JAMAIS mettre ici la clé secrète (sb_secret_…) ni l'ancienne clé
// « service_role » : elles contournent RLS et ne quittent jamais le
// Dashboard Supabase.
//
// En déploiement GitHub Pages, le workflow .github/workflows/
// deploy-pages.yml réécrit ce fichier à partir des secrets
// SUPABASE_URL et SUPABASE_ANON_KEY du dépôt (voir README.md).
// ============================================================================

window.BUDGET_A_DEUX_CONFIG = {
  SUPABASE_URL: "https://tjyjhchucfmwdtptwdcg.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_-OQPZyAO_uZaGjsqNb75qw_OSpKDG7m"
};
