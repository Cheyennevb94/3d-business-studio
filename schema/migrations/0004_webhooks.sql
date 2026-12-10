-- Webhooks van externe diensten (Mollie, Peppol-provider) hebben geen gebruikerssessie.
-- Ze worden geauthenticeerd met een geheim token per integratie (32 willekeurige bytes) dat in de webhook-URL staat.
-- Deze functies controleren het token en doen enkel de strikt nodige, idempotente schrijfacties.

create or replace function public.webhook_integration(p_org uuid, p_provider text, p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i public.integrations;
begin
  select * into i from public.integrations where org_id = p_org and provider = p_provider;
  if not found or coalesce(i.config->>'webhook_token','') = '' or i.config->>'webhook_token' <> p_token then
    raise exception 'Ongeldig webhook-token';
  end if;
  return jsonb_build_object('secret_enc', i.secret_enc, 'config', i.config - 'webhook_token');
end $$;

create or replace function public.webhook_record_payment(p_org uuid, p_token text, p_invoice uuid, p_amount numeric, p_provider text, p_provider_id text, p_method text)
returns text language plpgsql security definer set search_path = public as $$
begin
  perform public.webhook_integration(p_org, p_provider, p_token);
  if not exists (select 1 from public.invoices where id = p_invoice and org_id = p_org and status <> 'draft') then
    raise exception 'Factuur niet gevonden';
  end if;
  insert into public.payments(org_id, invoice_id, amount, method, provider, provider_payment_id, confirmed_by, reference)
    values (p_org, p_invoice, p_amount, p_method, p_provider, p_provider_id, 'provider', p_provider_id)
    on conflict (org_id, provider, provider_payment_id) where provider_payment_id is not null do nothing;
  update public.payment_requests set status = 'paid' where org_id = p_org and provider_id = p_provider_id;
  return 'ok';
end $$;

create or replace function public.webhook_payment_status(p_org uuid, p_token text, p_provider text, p_provider_id text, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.webhook_integration(p_org, p_provider, p_token);
  update public.payment_requests set status = p_status where org_id = p_org and provider_id = p_provider_id;
end $$;

create or replace function public.webhook_peppol_status(p_org uuid, p_token text, p_message_id text, p_status text, p_detail text)
returns void language plpgsql security definer set search_path = public as $$
declare inv uuid;
begin
  perform public.webhook_integration(p_org, 'peppol', p_token);
  update public.peppol_messages set status = p_status, detail = left(p_detail, 2000) where org_id = p_org and provider_message_id = p_message_id returning invoice_id into inv;
  if inv is not null then update public.invoices set peppol_status = p_status where id = inv; end if;
end $$;

create or replace function public.webhook_peppol_inbound(p_org uuid, p_token text, p_message_id text, p_sender text, p_xml_path text, p_parsed jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare did uuid;
begin
  perform public.webhook_integration(p_org, 'peppol', p_token);
  select id into did from public.inbound_documents where org_id = p_org and provider_message_id = p_message_id;
  if did is not null then return did; end if;
  insert into public.inbound_documents(org_id, source, sender_id, sender_name, number, issue_date, due_date, total_incl, xml_path, parsed, provider_message_id)
  values (p_org, 'peppol', p_sender, p_parsed->>'supplierName', p_parsed->>'number', nullif(p_parsed->>'issueDate','')::date, nullif(p_parsed->>'dueDate','')::date,
    nullif(p_parsed->>'payable','')::numeric, p_xml_path, p_parsed, p_message_id) returning id into did;
  return did;
end $$;

revoke all on function public.webhook_integration(uuid, text, text) from public;
grant execute on function public.webhook_integration(uuid, text, text) to anon, authenticated;
grant execute on function public.webhook_record_payment(uuid, text, uuid, numeric, text, text, text) to anon, authenticated;
grant execute on function public.webhook_payment_status(uuid, text, text, text, text) to anon, authenticated;
grant execute on function public.webhook_peppol_status(uuid, text, text, text, text) to anon, authenticated;
grant execute on function public.webhook_peppol_inbound(uuid, text, text, text, text, jsonb) to anon, authenticated;

-- interne hulpfuncties niet publiek aanroepbaar maken
revoke execute on function public.protect_final_invoice() from public;
revoke execute on function public.audit_trigger() from public;
