-- ============================================================ RLS
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.user_prefs enable row level security;
alter table public.number_sequences enable row level security;
alter table public.audit_log enable row level security;
alter table public.integrations enable row level security;

create policy org_select on public.organizations for select using (public.is_member(id));
create policy org_update on public.organizations for update using (public.is_admin(id)) with check (public.is_admin(id));

create policy mem_select on public.memberships for select using (user_id = auth.uid() or public.is_admin(org_id));
create policy mem_admin on public.memberships for all using (public.is_admin(org_id)) with check (public.is_admin(org_id));

create policy prefs_own on public.user_prefs for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy seq_select on public.number_sequences for select using (public.is_member(org_id));

create policy audit_select on public.audit_log for select using (public.is_admin(org_id) or public.is_member(org_id));

-- integraties: enkel eigenaar/beheerder (geheimen zijn bovendien versleuteld met een server-sleutel)
create policy integ_admin on public.integrations for all using (public.is_admin(org_id)) with check (public.is_admin(org_id));

do $$
declare t text;
begin
  foreach t in array array['customers','suppliers','printers','printer_maintenance','filament_spools','inventory_items','purchases','products','calculations',
    'quotes','quote_lines','invoices','invoice_lines','invoice_reminders','recurring_invoices','payments','payment_requests','orders','order_items','print_jobs',
    'expenses','inbound_documents','peppol_messages','etsy_receipts','etsy_fees']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select using (public.is_member(org_id))', t || '_sel', t);
    execute format('create policy %I on public.%I for insert with check (public.can_write(org_id))', t || '_ins', t);
    execute format('create policy %I on public.%I for update using (public.can_write(org_id)) with check (public.can_write(org_id))', t || '_upd', t);
    execute format('create policy %I on public.%I for delete using (public.can_write(org_id))', t || '_del', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch', t);
  end loop;
end $$;
create trigger organizations_touch before update on public.organizations for each row execute function public.touch_updated_at();

-- ============================================================ auditlog-triggers
create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb; org uuid; rid uuid;
begin
  if tg_op = 'DELETE' then o := to_jsonb(old); org := (o->>'org_id')::uuid; rid := (o->>'id')::uuid;
  elsif tg_op = 'INSERT' then n := to_jsonb(new); org := (n->>'org_id')::uuid; rid := (n->>'id')::uuid;
  else o := to_jsonb(old); n := to_jsonb(new); org := (n->>'org_id')::uuid; rid := (n->>'id')::uuid;
    if o - 'updated_at' = n - 'updated_at' then return new; end if;
  end if;
  if tg_table_name = 'organizations' then org := rid; end if;
  insert into public.audit_log(org_id, table_name, record_id, action, old_data, new_data) values (org, tg_table_name, rid, tg_op, o, n);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['organizations','customers','quotes','invoices','invoice_lines','payments','expenses','products','integrations','memberships','printers','orders']
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t || '_audit', t);
  end loop;
end $$;

-- ============================================================ onwijzigbaarheid van definitieve facturen
-- Facturen, voorschot-, eindfacturen en creditnota's zijn na definitief maken niet meer wijzigbaar of verwijderbaar.
-- Correcties verlopen via een creditnota (art. 5 KB nr. 1 / boekhoudwetgeving). Enkel administratieve statusvelden mogen nog wijzigen.
create or replace function public.protect_final_invoice() returns trigger
language plpgsql as $$
declare allowed text[] := array['status','amount_paid','sent_at','peppol_status','peppol_message_id','pdf_path','ubl_path','reminder_level','last_reminder_at','updated_at'];
  o jsonb; n jsonb; k text;
begin
  if old.doc_type in ('proforma','delivery_note') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    if old.number is not null then
      raise exception 'Een definitieve factuur (%) kan niet verwijderd worden. Maak een creditnota.', old.number;
    end if;
    return old;
  end if;
  if old.status <> 'draft' then
    o := to_jsonb(old); n := to_jsonb(new);
    for k in select jsonb_object_keys(n) loop
      if not (k = any(allowed)) and (o->k) is distinct from (n->k) then
        raise exception 'Factuur % is definitief: veld "%" kan niet meer gewijzigd worden. Gebruik een creditnota.', old.number, k;
      end if;
    end loop;
    if new.status = 'draft' then raise exception 'Een definitieve factuur kan niet terug naar concept.'; end if;
  end if;
  return new;
end $$;
create trigger invoices_protect before update or delete on public.invoices for each row execute function public.protect_final_invoice();

create or replace function public.protect_final_invoice_lines() returns trigger
language plpgsql as $$
declare st text; dt text; inv uuid;
begin
  inv := coalesce(new.invoice_id, old.invoice_id);
  select status, doc_type into st, dt from public.invoices where id = inv;
  if st is not null and st <> 'draft' and dt not in ('proforma','delivery_note') then
    raise exception 'De lijnen van een definitieve factuur kunnen niet gewijzigd worden.';
  end if;
  return coalesce(new, old);
end $$;
create trigger invoice_lines_protect before insert or update or delete on public.invoice_lines for each row execute function public.protect_final_invoice_lines();

-- ============================================================ factuur definitief maken
create or replace function public.ogm(p_num text) returns text language plpgsql immutable as $$
declare d text; c int;
begin
  d := lpad(right(regexp_replace(coalesce(p_num,''), '\D', '', 'g'), 10), 10, '0');
  c := (d::bigint % 97)::int; if c = 0 then c := 97; end if;
  d := d || lpad(c::text, 2, '0');
  return '+++' || substr(d,1,3) || '/' || substr(d,4,4) || '/' || substr(d,8,5) || '+++';
end $$;

create or replace function public.finalize_invoice(p_id uuid) returns public.invoices
language plpgsql security definer set search_path = public as $$
declare inv public.invoices; org public.organizations; series text; num text; last_date date; y int; lines_count int;
begin
  select * into inv from public.invoices where id = p_id for update;
  if not found then raise exception 'Factuur niet gevonden'; end if;
  if not public.can_write(inv.org_id) then raise exception 'Geen toegang'; end if;
  if inv.status <> 'draft' then raise exception 'Document is al definitief.'; end if;
  select count(*) into lines_count from public.invoice_lines where invoice_id = p_id;
  if lines_count = 0 then raise exception 'Voeg minstens één lijn toe.'; end if;
  if inv.customer_snapshot is null then raise exception 'Kies een klant.'; end if;
  if inv.vat_decision is not null and coalesce((inv.vat_decision->>'needsConfirmation')::boolean, false) and not inv.vat_confirmed then
    raise exception 'Bevestig eerst de btw-behandeling (bijzondere situatie).';
  end if;
  select * into org from public.organizations where id = inv.org_id;
  if inv.doc_type in ('invoice','deposit','final','credit_note') then
    if coalesce(org.vat_number,'') = '' and org.vat_regime = 'normal' then raise exception 'Vul eerst je btw-nummer in bij Instellingen.'; end if;
    if coalesce(org.street,'') = '' or coalesce(org.city,'') = '' then raise exception 'Vul eerst je bedrijfsadres in bij Instellingen.'; end if;
  end if;
  series := case inv.doc_type when 'credit_note' then 'CN' when 'proforma' then 'PF' when 'delivery_note' then 'LB' else 'F' end;
  y := extract(year from inv.issue_date)::int;
  -- chronologie: een factuurdatum mag niet vóór de laatste definitieve factuur in dezelfde reeks liggen
  select max(issue_date) into last_date from public.invoices
    where org_id = inv.org_id and status <> 'draft' and number is not null
      and (case doc_type when 'credit_note' then 'CN' when 'proforma' then 'PF' when 'delivery_note' then 'LB' else 'F' end) = series;
  if last_date is not null and inv.issue_date < last_date and series in ('F','CN') then
    raise exception 'De datum (%) ligt vóór je laatste definitieve document (%). Nummers moeten chronologisch zijn.', inv.issue_date, last_date;
  end if;
  num := public.next_number(inv.org_id, series, y);
  update public.invoices set
    number = num,
    status = 'final',
    structured_reference = case when inv.doc_type in ('invoice','deposit','final','proforma') then public.ogm(num) else null end,
    finalized_at = now(),
    finalized_by = auth.uid(),
    seller_snapshot = jsonb_build_object(
      'name', org.name, 'owner_name', org.owner_name, 'street', org.street, 'postal_code', org.postal_code, 'city', org.city, 'country', org.country,
      'enterprise_number', org.enterprise_number, 'vat_number', org.vat_number, 'vat_regime', org.vat_regime, 'phone', org.phone, 'email', org.email,
      'website', org.website, 'iban', org.iban, 'bic', org.bic, 'logo_path', org.logo_path, 'brand_primary', org.brand_primary, 'brand_accent', org.brand_accent,
      'terms_conditions', org.terms_conditions)
  where id = p_id returning * into inv;
  if inv.credited_invoice_id is not null then
    update public.invoices set status = 'credited' where id = inv.credited_invoice_id and status <> 'draft'
      and (select coalesce(sum(total_incl),0) from public.invoices c where c.credited_invoice_id = inv.credited_invoice_id and c.status <> 'draft') >= total_incl;
  end if;
  return inv;
end $$;

-- ============================================================ betalingen → factuurstatus
create or replace function public.recalc_invoice_paid() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_inv uuid; v_paid numeric; v_payable numeric; v_st text;
begin
  v_inv := coalesce(new.invoice_id, old.invoice_id);
  if v_inv is null then return coalesce(new, old); end if;
  select coalesce(sum(p.amount),0) into v_paid from public.payments p where p.invoice_id = v_inv;
  select i.payable, i.status into v_payable, v_st from public.invoices i where i.id = v_inv;
  if v_st in ('draft','cancelled','credited') then
    update public.invoices i set amount_paid = v_paid where i.id = v_inv;
  else
    update public.invoices i set amount_paid = v_paid,
      status = case when v_paid >= v_payable and v_payable > 0 then 'paid' when v_paid > 0 then 'partially_paid' when i.sent_at is not null then 'sent' else 'final' end
    where i.id = v_inv;
  end if;
  return coalesce(new, old);
end $$;
create trigger payments_recalc after insert or update or delete on public.payments for each row execute function public.recalc_invoice_paid();

-- ============================================================ printopdracht afgerond → voorraad & printeruren
create or replace function public.on_print_job_done() returns trigger
language plpgsql security definer set search_path = public as $$
declare u jsonb;
begin
  if new.status = 'done' and (old.status is distinct from 'done') and not new.stock_deducted then
    for u in select * from jsonb_array_elements(coalesce(new.filament_usage,'[]'::jsonb)) loop
      if (u->>'spool_id') is not null then
        update public.filament_spools set remaining_g = greatest(0, remaining_g - coalesce((u->>'grams')::numeric,0))
          where id = (u->>'spool_id')::uuid and org_id = new.org_id;
      end if;
    end loop;
    if new.printer_id is not null and coalesce(new.minutes,0) > 0 then
      update public.printers set total_print_hours = total_print_hours + new.minutes / 60.0 where id = new.printer_id and org_id = new.org_id;
    end if;
    new.stock_deducted := true;
    new.completed_at := coalesce(new.completed_at, now());
  end if;
  return new;
end $$;
create trigger print_jobs_done before update on public.print_jobs for each row execute function public.on_print_job_done();

-- ============================================================ publieke offerte (digitale goedkeuring)
create or replace function public.get_public_quote(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q public.quotes; org public.organizations; lines jsonb;
begin
  select * into q from public.quotes where public_token = p_token;
  if not found or q.status = 'draft' then return null; end if;
  if q.viewed_at is null then
    update public.quotes set viewed_at = now(), status = case when status = 'sent' then 'viewed' else status end where id = q.id returning * into q;
  end if;
  if q.valid_until is not null and q.valid_until < current_date and q.status in ('sent','viewed') then
    update public.quotes set status = 'expired' where id = q.id returning * into q;
  end if;
  select * into org from public.organizations where id = q.org_id;
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'description', description, 'quantity', quantity, 'unit_price', unit_price,
    'discount_type', discount_type, 'discount_value', discount_value, 'vat_rate', vat_rate) order by position), '[]') into lines
    from public.quote_lines where quote_id = q.id;
  return jsonb_build_object(
    'number', q.number, 'status', q.status, 'issue_date', q.issue_date, 'valid_until', q.valid_until, 'customer', q.customer_snapshot,
    'price_mode', q.price_mode, 'vat_category', q.vat_category, 'legal_mention', q.legal_mention, 'doc_discount_type', q.doc_discount_type,
    'doc_discount_value', q.doc_discount_value, 'shipping', q.shipping, 'shipping_vat_rate', q.shipping_vat_rate, 'deposit_pct', q.deposit_pct,
    'intro_text', q.intro_text, 'notes', q.notes, 'terms', coalesce(q.terms, org.terms_conditions), 'total_excl', q.total_excl, 'total_vat', q.total_vat,
    'total_incl', q.total_incl, 'accepted_at', q.accepted_at, 'accepted_name', q.accepted_name, 'rejected_at', q.rejected_at, 'lines', lines,
    'seller', jsonb_build_object('name', org.name, 'street', org.street, 'postal_code', org.postal_code, 'city', org.city, 'country', org.country,
      'vat_number', org.vat_number, 'email', org.email, 'phone', org.phone, 'website', org.website, 'brand_primary', org.brand_primary, 'vat_regime', org.vat_regime));
end $$;

create or replace function public.respond_public_quote(p_token uuid, p_accept boolean, p_name text, p_reason text default null) returns text
language plpgsql security definer set search_path = public as $$
declare q public.quotes;
begin
  select * into q from public.quotes where public_token = p_token for update;
  if not found then raise exception 'Offerte niet gevonden'; end if;
  if q.status not in ('sent','viewed') then raise exception 'Deze offerte kan niet meer beantwoord worden (status: %).', q.status; end if;
  if q.valid_until is not null and q.valid_until < current_date then
    update public.quotes set status = 'expired' where id = q.id;
    raise exception 'Deze offerte is verlopen.';
  end if;
  if coalesce(trim(p_name),'') = '' then raise exception 'Vul je naam in.'; end if;
  if p_accept then
    update public.quotes set status = 'accepted', accepted_at = now(), accepted_name = left(p_name, 200) where id = q.id;
    return 'accepted';
  else
    update public.quotes set status = 'rejected', rejected_at = now(), accepted_name = left(p_name, 200), rejected_reason = left(p_reason, 2000) where id = q.id;
    return 'rejected';
  end if;
end $$;
grant execute on function public.get_public_quote(uuid) to anon, authenticated;
grant execute on function public.respond_public_quote(uuid, boolean, text, text) to anon, authenticated;

-- ============================================================ organisatie aanmaken (+ standaardprinters)
create or replace function public.create_organization(p_name text, p_demo boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare oid uuid;
begin
  if auth.uid() is null then raise exception 'Niet aangemeld'; end if;
  insert into public.organizations(name, is_demo, calc_defaults)
    values (p_name, p_demo, jsonb_build_object('kwh_price', 0.30, 'hourly_rate', 30, 'failure_rate_pct', 5, 'platform_fee_pct', 6.5, 'payment_fee_pct', 4, 'payment_fee_fixed', 0.30, 'listing_fee', 0.19, 'target_margin_pct', 40, 'packaging', 0.50))
    returning id into oid;
  insert into public.memberships(org_id, user_id, role) values (oid, auth.uid(), 'owner');
  insert into public.printers(org_id, name, brand, model, power_w, lifetime_hours, sort, color) values
    (oid, 'Bambu Lab X2D – printer 1', 'Bambu Lab', 'X2D', 0, 6000, 1, '#0ea5e9'),
    (oid, 'Bambu Lab X2D – printer 2', 'Bambu Lab', 'X2D', 0, 6000, 2, '#6366f1'),
    (oid, 'Bambu Lab A1', 'Bambu Lab', 'A1', 0, 5000, 3, '#22c55e'),
    (oid, 'Bambu Lab H3C', 'Bambu Lab', 'H3C', 0, 6000, 4, '#f97316'),
    (oid, 'Snapmaker U1', 'Snapmaker', 'U1', 0, 5000, 5, '#ec4899');
  insert into public.user_prefs(user_id, active_org_id) values (auth.uid(), oid)
    on conflict (user_id) do update set active_org_id = excluded.active_org_id, updated_at = now();
  return oid;
end $$;

-- ============================================================ AVG: klant anonimiseren (facturen blijven 10 jaar bewaard met hun momentopname)
create or replace function public.anonymize_customer(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c public.customers;
begin
  select * into c from public.customers where id = p_id;
  if not found or not public.is_admin(c.org_id) then raise exception 'Geen toegang'; end if;
  update public.customers set first_name = null, last_name = 'Geanonimiseerd', company_name = case when type = 'business' then company_name else null end,
    email = null, phone = null, billing_street = null, shipping_street = null, shipping_postal_code = null, shipping_city = null,
    notes = null, etsy_buyer_id = null, anonymized_at = now(), archived = true
  where id = p_id;
end $$;

-- ============================================================ opslag (privé bucket, map per organisatie)
insert into storage.buckets (id, name, public) values ('org-files', 'org-files', false) on conflict (id) do nothing;

create policy "org files read" on storage.objects for select to authenticated
  using (bucket_id = 'org-files' and public.is_member(((storage.foldername(name))[1])::uuid));
create policy "org files write" on storage.objects for insert to authenticated
  with check (bucket_id = 'org-files' and public.can_write(((storage.foldername(name))[1])::uuid));
create policy "org files update" on storage.objects for update to authenticated
  using (bucket_id = 'org-files' and public.can_write(((storage.foldername(name))[1])::uuid));
create policy "org files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'org-files' and public.can_write(((storage.foldername(name))[1])::uuid));

-- realtime voor synchronisatie tussen toestellen
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.orders, public.invoices, public.quotes, public.print_jobs, public.customers, public.products, public.filament_spools, public.expenses;
  end if;
end $$;
