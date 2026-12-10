-- ============================================================ offertes
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  number text,
  status text not null default 'draft' check (status in ('draft','sent','viewed','accepted','rejected','expired','converted_order','converted_invoice')),
  issue_date date not null default current_date,
  valid_until date default (current_date + 30),
  customer_id uuid references public.customers(id) on delete set null,
  customer_snapshot jsonb,
  price_mode text not null default 'excl' check (price_mode in ('excl','incl')),
  vat_category text not null default 'S',
  vat_decision jsonb,
  legal_mention text,
  doc_discount_type text check (doc_discount_type in ('pct','amount')),
  doc_discount_value numeric(12,4),
  shipping numeric(12,2) default 0,
  shipping_vat_rate text default 'follow',
  deposit_pct numeric(5,2) default 0,
  intro_text text, notes text, terms text,
  total_excl numeric(12,2) default 0, total_vat numeric(12,2) default 0, total_incl numeric(12,2) default 0,
  public_token uuid not null default gen_random_uuid(),
  sent_at timestamptz, viewed_at timestamptz,
  accepted_at timestamptz, accepted_name text,
  rejected_at timestamptz, rejected_reason text,
  order_id uuid, invoice_id uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.quotes(org_id);
create unique index quotes_token_uq on public.quotes(public_token);

create table public.quote_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  quote_id uuid not null references public.quotes(id) on delete cascade,
  position int not null default 0,
  product_id uuid references public.products(id) on delete set null,
  name text not null default '', description text, image_path text,
  quantity numeric(12,3) not null default 1, unit text default 'stuk',
  unit_price numeric(12,4) not null default 0,
  discount_type text check (discount_type in ('pct','amount')), discount_value numeric(12,4),
  vat_rate numeric(5,2) not null default 21,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.quote_lines(quote_id);

-- ============================================================ facturen (incl. voorschot, eind, pro-forma, creditnota, leveringsbon)
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  doc_type text not null default 'invoice' check (doc_type in ('invoice','deposit','final','proforma','credit_note','delivery_note')),
  status text not null default 'draft' check (status in ('draft','final','sent','partially_paid','paid','cancelled','credited')),
  number text,
  issue_date date not null default current_date,
  due_date date,
  delivery_date date,
  customer_id uuid references public.customers(id) on delete set null,
  customer_snapshot jsonb,
  seller_snapshot jsonb,
  quote_id uuid references public.quotes(id) on delete set null,
  order_id uuid,
  credited_invoice_id uuid references public.invoices(id),
  deposit_invoice_ids uuid[] default '{}',
  price_mode text not null default 'excl' check (price_mode in ('excl','incl')),
  vat_category text not null default 'S',
  vat_decision jsonb,
  vat_confirmed boolean not null default false,
  legal_mention text,
  exemption_reason text,
  doc_discount_type text check (doc_discount_type in ('pct','amount')),
  doc_discount_value numeric(12,4),
  shipping numeric(12,2) default 0,
  shipping_vat_rate text default 'follow',
  prepaid_amount numeric(12,2) not null default 0,
  total_excl numeric(12,2) not null default 0,
  total_vat numeric(12,2) not null default 0,
  total_incl numeric(12,2) not null default 0,
  rounding numeric(12,2) not null default 0,
  payable numeric(12,2) not null default 0,
  vat_breakdown jsonb not null default '[]',
  amount_paid numeric(12,2) not null default 0,
  structured_reference text,
  intro_text text, notes text, terms text,
  template text,
  finalized_at timestamptz, finalized_by uuid,
  sent_at timestamptz,
  peppol_status text, peppol_message_id text,
  pdf_path text, ubl_path text,
  source text not null default 'manual',
  etsy_receipt_id text,
  marketplace_vat numeric(12,2) default 0, -- door Etsy geïnde btw (apart van eigen btw)
  recurring_id uuid,
  reminder_level int not null default 0,
  last_reminder_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.invoices(org_id, issue_date);
create unique index invoices_number_uq on public.invoices(org_id, doc_type, number) where number is not null;
create unique index invoices_etsy_uq on public.invoices(org_id, etsy_receipt_id) where etsy_receipt_id is not null and doc_type in ('invoice','final');

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  position int not null default 0,
  product_id uuid references public.products(id) on delete set null,
  name text not null default '', description text, image_path text,
  quantity numeric(12,3) not null default 1, unit text default 'stuk',
  unit_price numeric(12,4) not null default 0,
  discount_type text check (discount_type in ('pct','amount')), discount_value numeric(12,4),
  vat_rate numeric(5,2) not null default 21,
  net numeric(12,2) default 0,
  cost_price numeric(12,4),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.invoice_lines(invoice_id);

create table public.invoice_reminders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  level int not null default 1,
  status text not null default 'prepared' check (status in ('prepared','sent','cancelled')),
  text text,
  sent_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.recurring_invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null default 'Terugkerende factuur',
  customer_id uuid references public.customers(id) on delete cascade,
  template jsonb not null default '{}',
  interval text not null default 'monthly' check (interval in ('weekly','monthly','quarterly','yearly')),
  next_date date not null default current_date,
  end_date date,
  auto_finalize boolean not null default false,
  active boolean not null default true,
  last_generated_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid references public.invoices(id) on delete restrict,
  order_id uuid,
  date date not null default current_date,
  amount numeric(12,2) not null,
  method text not null default 'bank' check (method in ('bank','cash','bancontact','paypal','stripe','mollie','etsy','other')),
  reference text,
  provider text, provider_payment_id text,
  confirmed_by text not null default 'manual' check (confirmed_by in ('manual','provider')),
  is_deposit boolean not null default false,
  notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.payments(org_id, date);
create unique index payments_provider_uq on public.payments(org_id, provider, provider_payment_id) where provider_payment_id is not null;

create table public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid references public.invoices(id) on delete cascade,
  provider text not null,
  provider_id text,
  checkout_url text,
  amount numeric(12,2) not null,
  status text not null default 'open',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- ============================================================ bestellingen & productie
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  number text,
  status text not null default 'new' check (status in ('new','quoted','awaiting_approval','awaiting_payment','ready_to_print','printing','post_processing','ready_to_ship','shipped','delivered','cancelled')),
  title text,
  customer_id uuid references public.customers(id) on delete set null,
  source text not null default 'direct',
  due_date date,
  priority int not null default 2,
  printer_id uuid references public.printers(id) on delete set null,
  planned_start timestamptz, planned_end timestamptz,
  print_minutes int,
  personalization text,
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','partial','paid','refunded')),
  carrier text, tracking_number text, shipped_at timestamptz,
  total_incl numeric(12,2) default 0,
  etsy_receipt_id text,
  etsy_fees numeric(12,2) default 0,
  quote_id uuid references public.quotes(id) on delete set null,
  invoice_id uuid references public.invoices(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.orders(org_id, status);
create unique index orders_etsy_uq on public.orders(org_id, etsy_receipt_id) where etsy_receipt_id is not null;

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null default '',
  quantity numeric(12,3) not null default 1,
  unit_price numeric(12,4) default 0,
  vat_rate numeric(5,2) default 21,
  personalization text,
  material_note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.print_jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  printer_id uuid references public.printers(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  title text,
  planned_start timestamptz, planned_end timestamptz,
  minutes int,
  filament_usage jsonb not null default '[]', -- [{spool_id, grams}]
  status text not null default 'planned' check (status in ('planned','printing','done','failed','cancelled')),
  completed_at timestamptz,
  stock_deducted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.print_jobs(org_id, planned_start);

-- ============================================================ uitgaven & e-facturen
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  date date not null default current_date,
  supplier_id uuid references public.suppliers(id) on delete set null,
  supplier_name text, supplier_vat text,
  invoice_number text,
  category text not null default 'other' check (category in ('printers','filament','electricity','shipping','packaging','repairs','software','stl','etsy','other')),
  description text,
  amount_excl numeric(12,2) not null default 0,
  vat_amount numeric(12,2) not null default 0,
  amount_incl numeric(12,2) not null default 0,
  vat_rate numeric(5,2),
  payment_method text,
  receipt_path text,
  ocr_data jsonb,
  status text not null default 'confirmed' check (status in ('draft','confirmed')),
  inbound_document_id uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.expenses(org_id, date);

create table public.inbound_documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  source text not null default 'upload' check (source in ('upload','peppol')),
  sender_name text, sender_id text,
  number text, issue_date date, due_date date,
  total_incl numeric(12,2),
  xml_path text,
  parsed jsonb,
  status text not null default 'new' check (status in ('new','booked','rejected')),
  expense_id uuid references public.expenses(id) on delete set null,
  provider_message_id text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.peppol_messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid references public.invoices(id) on delete set null,
  direction text not null default 'out' check (direction in ('out','in')),
  provider text,
  provider_message_id text,
  status text not null default 'queued',
  detail text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- ============================================================ integraties (geheimen versleuteld server-side, AES-256-GCM)
create table public.integrations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('etsy','mollie','stripe','peppol')),
  status text not null default 'disconnected',
  config jsonb not null default '{}',
  secret_enc text,
  connected_at timestamptz, last_sync_at timestamptz, last_error text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, provider)
);

create table public.etsy_receipts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  receipt_id text not null,
  payload jsonb not null,
  order_id uuid references public.orders(id) on delete set null,
  invoice_id uuid references public.invoices(id) on delete set null,
  imported_via text not null default 'api',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, receipt_id)
);

create table public.etsy_fees (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  date date not null,
  fee_type text not null,
  description text,
  amount numeric(12,2) not null,
  vat numeric(12,2) default 0,
  receipt_id text,
  external_id text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index etsy_fees_ext_uq on public.etsy_fees(org_id, external_id) where external_id is not null;

-- ============================================================ auditlog
create table public.audit_log (
  id bigserial primary key,
  org_id uuid,
  table_name text not null,
  record_id uuid,
  action text not null,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now(),
  old_data jsonb,
  new_data jsonb
);
create index on public.audit_log(org_id, changed_at desc);
