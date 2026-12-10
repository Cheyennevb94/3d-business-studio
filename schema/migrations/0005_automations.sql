-- Automatiseringen die de gebruiker kan aan- of uitzetten (organizations.automations)

-- Filamentaftrek enkel als 'auto_stock_on_print' niet uitgeschakeld is. Printuren tellen altijd (nodig voor onderhoud).
create or replace function public.on_print_job_done() returns trigger
language plpgsql security definer set search_path = public as $$
declare u jsonb; deduct boolean;
begin
  if new.status = 'done' and (old.status is distinct from 'done') and not new.stock_deducted then
    select coalesce((automations->>'auto_stock_on_print')::boolean, true) into deduct from public.organizations where id = new.org_id;
    if deduct then
      for u in select * from jsonb_array_elements(coalesce(new.filament_usage,'[]'::jsonb)) loop
        if (u->>'spool_id') is not null then
          update public.filament_spools set remaining_g = greatest(0, remaining_g - coalesce((u->>'grams')::numeric,0))
            where id = (u->>'spool_id')::uuid and org_id = new.org_id;
        end if;
      end loop;
      new.stock_deducted := true;
    end if;
    if new.printer_id is not null and coalesce(new.minutes,0) > 0 then
      update public.printers set total_print_hours = total_print_hours + new.minutes / 60.0 where id = new.printer_id and org_id = new.org_id;
    end if;
    new.completed_at := coalesce(new.completed_at, now());
  end if;
  return new;
end $$;

-- Terugkerende facturen: maakt concepten aan voor alle vervallen sjablonen. Veilig bij gelijktijdige aanroep (skip locked).
create or replace function public.generate_recurring_invoices(p_org uuid) returns int
language plpgsql security definer set search_path = public as $$
declare r public.recurring_invoices; inv_id uuid; n int := 0; l jsonb; pos int; t jsonb; org public.organizations;
begin
  if not public.can_write(p_org) then raise exception 'Geen toegang'; end if;
  select * into org from public.organizations where id = p_org;
  if coalesce((org.automations->>'recurring_invoices')::boolean, true) = false then return 0; end if;
  for r in select * from public.recurring_invoices where org_id = p_org and active and next_date <= current_date and (end_date is null or next_date <= end_date)
           for update skip locked loop
    t := r.template;
    insert into public.invoices (org_id, doc_type, status, issue_date, due_date, customer_id, customer_snapshot, price_mode, vat_category, vat_decision, legal_mention,
      doc_discount_type, doc_discount_value, shipping, notes, terms, intro_text, template, recurring_id, vat_confirmed, source)
    values (p_org, 'invoice', 'draft', current_date, current_date + coalesce(org.payment_terms_days, 30), r.customer_id, t->'customer_snapshot',
      coalesce(t->>'price_mode','excl'), coalesce(t->>'vat_category','S'), t->'vat_decision', t->>'legal_mention',
      t->>'doc_discount_type', nullif(t->>'doc_discount_value','')::numeric, coalesce(nullif(t->>'shipping','')::numeric,0), t->>'notes', t->>'terms', t->>'intro_text',
      org.invoice_template, r.id, false, 'recurring')
    returning id into inv_id;
    pos := 0;
    for l in select * from jsonb_array_elements(coalesce(t->'lines','[]'::jsonb)) loop
      insert into public.invoice_lines (org_id, invoice_id, position, product_id, name, description, quantity, unit, unit_price, discount_type, discount_value, vat_rate, cost_price)
      values (p_org, inv_id, pos, nullif(l->>'product_id','')::uuid, coalesce(l->>'name',''), l->>'description', coalesce(nullif(l->>'quantity','')::numeric,1), coalesce(l->>'unit','stuk'),
        coalesce(nullif(l->>'unit_price','')::numeric,0), l->>'discount_type', nullif(l->>'discount_value','')::numeric, coalesce(nullif(l->>'vat_rate','')::numeric,21), nullif(l->>'cost_price','')::numeric);
      pos := pos + 1;
    end loop;
    update public.recurring_invoices set last_generated_at = now(),
      next_date = case interval when 'weekly' then next_date + 7 when 'monthly' then (next_date + interval '1 month')::date
                                when 'quarterly' then (next_date + interval '3 months')::date else (next_date + interval '1 year')::date end
      where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.generate_recurring_invoices(uuid) from public, anon;
grant execute on function public.generate_recurring_invoices(uuid) to authenticated;
