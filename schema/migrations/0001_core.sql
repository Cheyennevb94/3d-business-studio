-- 3D Business Studio – kernschema
-- Multi-tenant per organisatie (bedrijf). Een aparte demo-organisatie houdt test- en productiegegevens gescheiden.

create extension if not exists pgcrypto;

-- ============================================================ organisaties & leden
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_demo boolean not null default false,
  owner_name text,
  logo_path text,
  street text, postal_code text, city text, country text not null default 'BE',
  enterprise_number text,
  vat_number text,
  vat_regime text not null default 'normal' check (vat_regime in ('normal','franchise','exempt_art44')),
  phone text, email text, website text,
  iban text, bic text,
  payment_terms_days int not null default 30 check (payment_terms_days between 0 and 365),
  terms_conditions text,
  quote_text text,
  invoice_text text,
  brand_primary text not null default '#0ea5e9',
  brand_accent text not null default '#f97316',
  invoice_template text not null default 'modern',
  default_price_mode text not null default 'excl' check (default_price_mode in ('excl','incl')),
  default_vat_rate numeric(5,2) not null default 21,
  oss_registered boolean not null default false,
  vat_rate_overrides jsonb not null default '{}',
  locale text not null default 'nl',
  calc_defaults jsonb not null default '{}',
  automations jsonb not null default '{}',
  payment_methods jsonb not null default '{"bank":true,"cash":true}',
  peppol_settings jsonb not null default '{}',
  etsy_settings jsonb not null default '{}',
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.memberships (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','admin','staff','accountant')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index on public.memberships(user_id);

create table public.user_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  active_org_id uuid references public.organizations(id) on delete set null,
  theme text default 'system',
  locale text default 'nl',
  updated_at timestamptz not null default now()
);

-- ============================================================ hulpfuncties
create or replace function public.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid());
$$;

create or replace function public.can_write(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid() and m.role in ('owner','admin','staff'));
$$;

create or replace function public.is_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid() and m.role in ('owner','admin'));
$$;

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- ============================================================ nummering
create table public.number_sequences (
  org_id uuid not null references public.organizations(id) on delete cascade,
  series text not null,
  year int not null,
  next_value int not null default 1,
  primary key (org_id, series, year)
);

create or replace function public.next_number(p_org uuid, p_series text, p_year int default null) returns text
language plpgsql security definer set search_path = public as $$
declare v int; y int := coalesce(p_year, extract(year from current_date)::int); prefix text; demo boolean;
begin
  if not public.can_write(p_org) then raise exception 'Geen toegang'; end if;
  insert into public.number_sequences(org_id, series, year) values (p_org, p_series, y)
    on conflict (org_id, series, year) do nothing;
  update public.number_sequences set next_value = next_value + 1
    where org_id = p_org and series = p_series and year = y
    returning next_value - 1 into v;
  select is_demo into demo from public.organizations where id = p_org;
  prefix := case when demo then 'DEMO-' else '' end;
  return case p_series
    when 'F'  then prefix || y || '-' || lpad(v::text, 4, '0')
    when 'CN' then prefix || 'CN' || y || '-' || lpad(v::text, 4, '0')
    when 'PF' then prefix || 'PF' || y || '-' || lpad(v::text, 4, '0')
    when 'LB' then prefix || 'LB' || y || '-' || lpad(v::text, 4, '0')
    when 'Q'  then prefix || 'OF' || y || '-' || lpad(v::text, 4, '0')
    when 'O'  then prefix || 'B' || y || '-' || lpad(v::text, 4, '0')
    when 'K'  then prefix || 'K' || lpad(v::text, 5, '0')
    else prefix || p_series || y || '-' || lpad(v::text, 4, '0') end;
end $$;

-- ============================================================ stamgegevens
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  customer_number text,
  type text not null default 'private' check (type in ('private','business')),
  first_name text, last_name text, company_name text,
  email text, phone text,
  billing_street text, billing_postal_code text, billing_city text, billing_country text not null default 'BE',
  shipping_same boolean not null default true,
  shipping_street text, shipping_postal_code text, shipping_city text, shipping_country text,
  enterprise_number text, vat_number text,
  vat_validated boolean, vat_checked_at timestamptz, vat_check_name text, vat_check_address text,
  peppol_id text, peppol_capable boolean, peppol_checked_at timestamptz,
  language text default 'nl',
  notes text,
  source text not null default 'direct',
  etsy_buyer_id text,
  archived boolean not null default false,
  anonymized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.customers(org_id);
create unique index customers_etsy_uq on public.customers(org_id, etsy_buyer_id) where etsy_buyer_id is not null;

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, contact_name text, email text, phone text, website text,
  vat_number text, street text, postal_code text, city text, country text default 'BE',
  notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.suppliers(org_id);

create table public.printers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, brand text, model text, serial_number text,
  purchase_price numeric(12,2) default 0, purchase_date date,
  power_w numeric(8,1) default 0,
  lifetime_hours numeric(10,1) default 5000,
  maintenance_per_hour numeric(10,4) default 0,
  wear_per_hour numeric(10,4) default 0,
  total_print_hours numeric(12,2) not null default 0,
  maintenance_interval_hours numeric(10,1) default 200,
  last_maintenance_hours numeric(12,2) default 0,
  status text not null default 'available' check (status in ('available','printing','maintenance','offline')),
  color text default '#0ea5e9',
  notes text,
  sort int default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.printers(org_id);

create table public.printer_maintenance (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  printer_id uuid not null references public.printers(id) on delete cascade,
  date date not null default current_date,
  kind text not null default 'maintenance' check (kind in ('maintenance','repair','part')),
  description text, part_name text,
  cost numeric(12,2) default 0,
  hours_at numeric(12,2),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.printer_maintenance(printer_id);

create table public.filament_spools (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  brand text, material text not null default 'PLA', color_name text, color_hex text default '#cccccc',
  diameter numeric(4,2) default 1.75,
  weight_g numeric(10,1) not null default 1000,
  remaining_g numeric(10,1) not null default 1000,
  purchase_price numeric(12,2) default 0,
  supplier_id uuid references public.suppliers(id) on delete set null,
  purchase_date date, location text, code text,
  low_stock_g numeric(10,1) default 150,
  archived boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.filament_spools(org_id);

create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null default 'packaging' check (kind in ('packaging','part','accessory','finished','other')),
  name text not null, sku text, unit text default 'stuk',
  quantity numeric(12,2) not null default 0,
  min_quantity numeric(12,2) default 0,
  unit_cost numeric(12,4) default 0,
  supplier_id uuid references public.suppliers(id) on delete set null,
  product_id uuid,
  location text, notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.inventory_items(org_id);

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete set null,
  date date not null default current_date,
  description text,
  item_type text, item_id uuid, quantity numeric(12,2),
  total_excl numeric(12,2) default 0, vat numeric(12,2) default 0, total_incl numeric(12,2) default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.purchases(org_id);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, article_number text, sku text,
  description text, category text,
  length_mm numeric(10,1), width_mm numeric(10,1), height_mm numeric(10,1), weight_g numeric(10,1),
  colors text[] default '{}', material text,
  print_minutes int,
  cost_price numeric(12,4) default 0,
  sale_price numeric(12,4) default 0, -- excl. btw
  vat_rate numeric(5,2) not null default 21,
  stock numeric(12,2) default 0, min_stock numeric(12,2) default 0,
  personalizable boolean not null default false, personalization_hint text,
  license text, commercial_rights boolean,
  etsy_listing_url text, etsy_listing_id text,
  images text[] default '{}', files text[] default '{}',
  calculation_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.products(org_id);
create unique index products_sku_uq on public.products(org_id, sku) where sku is not null and sku <> '';

create table public.calculations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null default 'Berekening',
  input jsonb not null default '{}',
  result jsonb not null default '{}',
  product_id uuid references public.products(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.calculations(org_id);
