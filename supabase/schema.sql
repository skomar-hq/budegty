-- ============================================================================
-- Budget à deux — V2 — Schéma Supabase (PostgreSQL)
-- ============================================================================
-- À exécuter dans le SQL Editor de Supabase (Dashboard > SQL Editor),
-- une seule fois, sur un projet vide. Aucune donnée réelle, aucun secret.
--
-- Principes :
--   * Un foyer = 1 ou 2 personnes (household_size 1 ou 2, défaut 2).
--   * Revenus, dépenses fixes, enveloppes et cartes sont isolés par
--     utilisateur (owner_key = 'person1' | 'person2'), sauf ceux marqués
--     is_common = true, visibles par les deux membres du foyer.
--   * Les règles de partage 50/50 ne sont PAS stockées : elles sont
--     calculées dans le front (voir frontend/app.js, fonction
--     shareFor()) à partir de is_common. La base ne fait que dire
--     ce qui est commun.
--   * Montants en cents entiers (amount_cents) pour éviter les
--     erreurs d'arrondi en dollars. 1 500,00 $ = 150000.
--   * Jours de relevé / paiement : 1 à 31. Le report en fin de mois
--     (ex. 31 -> 30 avril, 28/29 février) est fait dans le front
--     (fonction nextDayOfMonth()).
--   * owner_key est une clé stable ('person1' / 'person2') et non
--     l'UUID Auth, pour que les données survivent à un changement
--     de compte. owner_user_id (optionnel) relie la clé au compte
--     Supabase Auth du membre, quand il est connu.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Fonctions utilitaires
-- ---------------------------------------------------------------------------

-- Met à jour updated_at automatiquement.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- households
-- ---------------------------------------------------------------------------
create table if not exists public.households (
  id            uuid primary key default gen_random_uuid(),
  name          text not null default 'Notre foyer',
  household_size smallint not null default 2 check (household_size in (1, 2)),
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- household_members — qui fait partie du foyer (max 2, appliqué en app)
-- ---------------------------------------------------------------------------
create table if not exists public.household_members (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  owner_key    text not null check (owner_key in ('person1', 'person2')),
  display_name text not null,
  joined_at    timestamptz not null default now(),
  unique (household_id, user_id),
  unique (household_id, owner_key)
);
create index if not exists idx_household_members_household
  on public.household_members (household_id);
create index if not exists idx_household_members_user
  on public.household_members (user_id);

-- ---------------------------------------------------------------------------
-- settings — réglages du foyer (une ligne par foyer)
-- ---------------------------------------------------------------------------
create table if not exists public.settings (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null unique references public.households (id) on delete cascade,
  person1_name    text not null default 'Personne 1',
  person2_name    text not null default 'Personne 2',
  currency        text not null default 'CAD',
  locale          text not null default 'fr-CA',
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- incomes — revenus aux deux semaines, par personne
-- ---------------------------------------------------------------------------
create table if not exists public.incomes (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null references public.households (id) on delete cascade,
  owner_key       text not null check (owner_key in ('person1', 'person2')),
  owner_user_id   uuid references auth.users (id) on delete set null,
  label           text not null default 'Salaire',
  amount_cents    integer not null check (amount_cents >= 0),
  first_pay_date  date, -- première paye connue, pour calculer les payes aux 2 semaines
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists idx_incomes_household
  on public.incomes (household_id);

-- ---------------------------------------------------------------------------
-- pay_overrides — montant réel d'une paye (bouton « Ajuster »)
-- Une ligne par (revenu, date de paye). Sans ligne : montant par défaut.
-- ---------------------------------------------------------------------------
create table if not exists public.pay_overrides (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  income_id    uuid not null references public.incomes (id) on delete cascade,
  pay_date     date not null,
  amount_cents integer not null check (amount_cents >= 0),
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (income_id, pay_date)
);
create index if not exists idx_pay_overrides_income
  on public.pay_overrides (income_id);

-- ---------------------------------------------------------------------------
-- fixed_expenses — dépenses fixes mensuelles
-- is_common = true : visible par les deux, comptée à 50 % dans le
-- budget de chacun. Sinon : isolée au propriétaire (owner_key).
-- ---------------------------------------------------------------------------
create table if not exists public.fixed_expenses (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null references public.households (id) on delete cascade,
  owner_key      text not null check (owner_key in ('person1', 'person2')),
  owner_user_id  uuid references auth.users (id) on delete set null,
  is_common      boolean not null default false,
  label          text not null,
  amount_cents   integer not null check (amount_cents >= 0),
  day_of_month   smallint not null default 1 check (day_of_month between 1 and 31),
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists idx_fixed_expenses_household
  on public.fixed_expenses (household_id);

-- ---------------------------------------------------------------------------
-- envelopes — enveloppes de dépenses variables
-- Même règle de partage que les dépenses fixes.
-- color : hexadécimal (#c9a227, …) — palette de 41 couleurs + libre.
-- ---------------------------------------------------------------------------
create table if not exists public.envelopes (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households (id) on delete cascade,
  owner_key     text not null check (owner_key in ('person1', 'person2')),
  owner_user_id uuid references auth.users (id) on delete set null,
  is_common     boolean not null default false,
  name          text not null,
  color         text not null default '#c9a227' check (color ~ '^#[0-9a-fA-F]{6}$'),
  budget_cents  integer not null check (budget_cents >= 0),
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists idx_envelopes_household
  on public.envelopes (household_id);

-- ---------------------------------------------------------------------------
-- credit_cards — max 3 par foyer (appliqué dans le front + à vérifier
-- en app avant insertion ; Postgres ne peut pas compter facilement
-- sans trigger, voir la note dans le README)
-- ---------------------------------------------------------------------------
create table if not exists public.credit_cards (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null references public.households (id) on delete cascade,
  owner_key          text not null check (owner_key in ('person1', 'person2')),
  owner_user_id      uuid references auth.users (id) on delete set null,
  is_common          boolean not null default false,
  name               text not null,
  limit_cents        integer not null check (limit_cents > 0),
  statement_day      smallint not null default 1 check (statement_day between 1 and 31),
  payment_due_day    smallint not null default 1 check (payment_due_day between 1 and 31),
  notify_enabled     boolean not null default true,
  notify_days        integer[] not null default '{18,10,5}',
  notify_pct         smallint check (notify_pct is null or (notify_pct between 1 and 100)),
  created_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists idx_credit_cards_household
  on public.credit_cards (household_id);

-- ---------------------------------------------------------------------------
-- expenses — dépenses dans une enveloppe
-- ---------------------------------------------------------------------------
create table if not exists public.expenses (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null references public.households (id) on delete cascade,
  envelope_id    uuid references public.envelopes (id) on delete set null,
  owner_key      text not null check (owner_key in ('person1', 'person2')),
  owner_user_id  uuid references auth.users (id) on delete set null,
  label          text not null,
  amount_cents   integer not null check (amount_cents > 0),
  expense_date   date not null,
  card_id        uuid references public.credit_cards (id) on delete set null,
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists idx_expenses_household
  on public.expenses (household_id);
create index if not exists idx_expenses_envelope
  on public.expenses (envelope_id);
create index if not exists idx_expenses_date
  on public.expenses (expense_date);

-- ---------------------------------------------------------------------------
-- card_transactions — achats et paiements d'une carte
-- type = 'purchase' | 'payment'. Le solde = achats - paiements,
-- en partant du dernier ajustement manuel (voir balance_adjustments).
-- ---------------------------------------------------------------------------
create table if not exists public.card_transactions (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null references public.households (id) on delete cascade,
  card_id        uuid not null references public.credit_cards (id) on delete cascade,
  owner_key      text not null check (owner_key in ('person1', 'person2')),
  owner_user_id  uuid references auth.users (id) on delete set null,
  type           text not null check (type in ('purchase', 'payment')),
  label          text not null,
  amount_cents   integer not null check (amount_cents > 0),
  transaction_date date not null,
  envelope_id    uuid references public.envelopes (id) on delete set null,
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists idx_card_transactions_card
  on public.card_transactions (card_id);
create index if not exists idx_card_transactions_date
  on public.card_transactions (transaction_date);

-- ---------------------------------------------------------------------------
-- balance_adjustments — ajustement manuel du solde (« Ajuster le solde »)
-- Le solde affiché repart de l'ajustement le plus récent et n'ajoute
-- que les achats / paiements postérieurs à sa date.
-- ---------------------------------------------------------------------------
create table if not exists public.balance_adjustments (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null references public.households (id) on delete cascade,
  card_id          uuid not null references public.credit_cards (id) on delete cascade,
  amount_cents     integer not null check (amount_cents >= 0),
  adjustment_date  date not null,
  note             text,
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists idx_balance_adjustments_card
  on public.balance_adjustments (card_id);

-- ---------------------------------------------------------------------------
-- savings_goals — objectifs d'épargne
-- Exemple (à créer dans l'app, pas ici) : Cartagena, 1 500 $ par
-- personne, départ 5-11 février 2027.
-- ---------------------------------------------------------------------------
create table if not exists public.savings_goals (
  id                  uuid primary key default gen_random_uuid(),
  household_id        uuid not null references public.households (id) on delete cascade,
  name                text not null,
  target_cents_per_person integer not null check (target_cents_per_person >= 0),
  current_cents       integer not null default 0 check (current_cents >= 0),
  target_date         date,
  created_by          uuid references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists idx_savings_goals_household
  on public.savings_goals (household_id);

-- Exemple, en commentaire seulement (ne pas exécuter avec de vraies données) :
-- insert into public.savings_goals (household_id, name, target_cents_per_person, target_date)
-- values ('<household-uuid>', 'Cartagena', 150000, '2027-02-05');

-- ---------------------------------------------------------------------------
-- Triggers updated_at
-- ---------------------------------------------------------------------------
drop trigger if exists trg_households_updated on public.households;
create trigger trg_households_updated
  before update on public.households
  for each row execute function public.set_updated_at();

drop trigger if exists trg_settings_updated on public.settings;
create trigger trg_settings_updated
  before update on public.settings
  for each row execute function public.set_updated_at();

drop trigger if exists trg_incomes_updated on public.incomes;
create trigger trg_incomes_updated
  before update on public.incomes
  for each row execute function public.set_updated_at();

drop trigger if exists trg_pay_overrides_updated on public.pay_overrides;
create trigger trg_pay_overrides_updated
  before update on public.pay_overrides
  for each row execute function public.set_updated_at();

drop trigger if exists trg_fixed_expenses_updated on public.fixed_expenses;
create trigger trg_fixed_expenses_updated
  before update on public.fixed_expenses
  for each row execute function public.set_updated_at();

drop trigger if exists trg_envelopes_updated on public.envelopes;
create trigger trg_envelopes_updated
  before update on public.envelopes
  for each row execute function public.set_updated_at();

drop trigger if exists trg_expenses_updated on public.expenses;
create trigger trg_expenses_updated
  before update on public.expenses
  for each row execute function public.set_updated_at();

drop trigger if exists trg_credit_cards_updated on public.credit_cards;
create trigger trg_credit_cards_updated
  before update on public.credit_cards
  for each row execute function public.set_updated_at();

drop trigger if exists trg_card_transactions_updated on public.card_transactions;
create trigger trg_card_transactions_updated
  before update on public.card_transactions
  for each row execute function public.set_updated_at();

drop trigger if exists trg_balance_adjustments_updated on public.balance_adjustments;
create trigger trg_balance_adjustments_updated
  before update on public.balance_adjustments
  for each row execute function public.set_updated_at();

drop trigger if exists trg_savings_goals_updated on public.savings_goals;
create trigger trg_savings_goals_updated
  before update on public.savings_goals
  for each row execute function public.set_updated_at();

-- Vrai si l'utilisateur connecté est membre du foyer donné.
-- Définie ici, après la création des tables : le corps fait référence
-- à public.household_members, qui doit exister au moment de la création
-- de la fonction (Postgres valide le corps d'une fonction SQL).
create or replace function public.is_household_member(p_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = auth.uid()
  );
$$;

-- ============================================================================
-- Row Level Security — seuls les deux membres du foyer peuvent
-- lire / écrire les lignes de leur foyer. Tout le reste est refusé.
-- ============================================================================

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.settings enable row level security;
alter table public.incomes enable row level security;
alter table public.pay_overrides enable row level security;
alter table public.fixed_expenses enable row level security;
alter table public.envelopes enable row level security;
alter table public.expenses enable row level security;
alter table public.credit_cards enable row level security;
alter table public.card_transactions enable row level security;
alter table public.balance_adjustments enable row level security;
alter table public.savings_goals enable row level security;

-- Households : visible si on en est membre ; création libre pour un
-- utilisateur connecté (il s'ajoute ensuite comme membre).
drop policy if exists households_select on public.households;
create policy households_select on public.households
  for select using (public.is_household_member(id));

drop policy if exists households_insert on public.households;
create policy households_insert on public.households
  for insert with check (auth.uid() is not null);

drop policy if exists households_update on public.households;
create policy households_update on public.households
  for update using (public.is_household_member(id));

drop policy if exists households_delete on public.households;
create policy households_delete on public.households
  for delete using (public.is_household_member(id));

-- Household members : lisible par les membres ; insertion par un membre
-- (invitation de la 2e personne) ou par l'utilisateur lui-même.
drop policy if exists household_members_select on public.household_members;
create policy household_members_select on public.household_members
  for select using (
    public.is_household_member(household_id) or user_id = auth.uid()
  );

drop policy if exists household_members_insert on public.household_members;
create policy household_members_insert on public.household_members
  for insert with check (
    public.is_household_member(household_id) or user_id = auth.uid()
  );

drop policy if exists household_members_delete on public.household_members;
create policy household_members_delete on public.household_members
  for delete using (
    public.is_household_member(household_id) or user_id = auth.uid()
  );

-- Modèle de politique pour toutes les tables « par foyer ».
-- (Répété table par table : RLS exige une politique par table.)

-- settings
drop policy if exists settings_all on public.settings;
create policy settings_all on public.settings
  for all using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

-- incomes
drop policy if exists incomes_all on public.incomes;
create policy incomes_all on public.incomes
  for all using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

-- pay_overrides
drop policy if exists pay_overrides_all on public.pay_overrides;
create policy pay_overrides_all on public.pay_overrides
  for all using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

-- fixed_expenses
drop policy if exists fixed_expenses_all on public.fixed_expenses;
create policy fixed_expenses_all on public.fixed_expenses
  for all using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

-- envelopes
drop policy if exists envelopes_all on public.envelopes;
create policy envelopes_all on public.envelopes
  for all using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

-- expenses
drop policy if exists expenses_all on public.expenses;
create policy expenses_all on public.expenses
  for all using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

-- credit_cards
drop policy if exists credit_cards_all on public.credit_cards;
create policy credit_cards_all on public.credit_cards
  for all using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

-- card_transactions
drop policy if exists card_transactions_all on public.card_transactions;
create policy card_transactions_all on public.card_transactions
  for all using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

-- balance_adjustments
drop policy if exists balance_adjustments_all on public.balance_adjustments;
create policy balance_adjustments_all on public.balance_adjustments
  for all using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

-- savings_goals
drop policy if exists savings_goals_all on public.savings_goals;
create policy savings_goals_all on public.savings_goals
  for all using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

-- ---------------------------------------------------------------------------
-- Realtime : à activer dans le Dashboard Supabase
-- (Database > Replication) pour : incomes, fixed_expenses, envelopes,
-- expenses, credit_cards, card_transactions, balance_adjustments,
-- pay_overrides, savings_goals, settings.
-- ---------------------------------------------------------------------------
