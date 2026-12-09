\set ON_ERROR_STOP 0
insert into auth.users values ('11111111-1111-1111-1111-111111111111');
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.create_organization('Test 3D') as org \gset
select count(*) as printers from printers where org_id = :'org';
update organizations set street='Straat 1', city='Gent', vat_number='BE0403170701', postal_code='9000' where id = :'org';
insert into customers(org_id, last_name) values (:'org','Janssens') returning id as cust \gset
insert into invoices(org_id, customer_id, customer_snapshot, payable, total_incl) values (:'org', :'cust', '{"name":"Janssens"}', 121, 121) returning id as inv \gset
insert into invoice_lines(org_id, invoice_id, name, quantity, unit_price) values (:'org', :'inv', 'Vaas', 1, 100);
select number, status from finalize_invoice(:'inv');
-- verboden wijziging
update invoices set total_incl = 1 where id = :'inv';
delete from invoices where id = :'inv';
update invoice_lines set unit_price = 1 where invoice_id = :'inv';
-- deelbetaling + volledige betaling
insert into payments(org_id, invoice_id, amount) values (:'org', :'inv', 21);
select status, amount_paid from invoices where id = :'inv';
insert into payments(org_id, invoice_id, amount) values (:'org', :'inv', 100);
select status, amount_paid from invoices where id = :'inv';
-- creditnota
insert into invoices(org_id, doc_type, customer_id, customer_snapshot, credited_invoice_id, total_incl, payable) values (:'org','credit_note', :'cust', '{"name":"Janssens"}', :'inv', 121, 121) returning id as cn \gset
insert into invoice_lines(org_id, invoice_id, name, quantity, unit_price) values (:'org', :'cn', 'Vaas', 1, 100);
select number, status from finalize_invoice(:'cn');
select number, status from invoices where id = :'inv';
-- tweede factuur in het verleden => chronologiefout
insert into invoices(org_id, customer_id, customer_snapshot, issue_date) values (:'org', :'cust', '{"name":"x"}', current_date - 10) returning id as inv2 \gset
insert into invoice_lines(org_id, invoice_id, name) values (:'org', :'inv2', 'x');
select number from finalize_invoice(:'inv2');
-- printjob
insert into filament_spools(org_id, remaining_g) values (:'org', 1000) returning id as sp \gset
select id as pr from printers where org_id = :'org' limit 1 \gset
insert into print_jobs(org_id, printer_id, minutes, filament_usage) values (:'org', :'pr', 90, jsonb_build_array(jsonb_build_object('spool_id', :'sp', 'grams', 123.5))) returning id as pj \gset
update print_jobs set status='done' where id = :'pj';
update print_jobs set status='printing' where id = :'pj';
update print_jobs set status='done' where id = :'pj';
select remaining_g from filament_spools where id = :'sp';
select total_print_hours from printers where id = :'pr';
-- publieke offerte
insert into quotes(org_id, number, status, customer_snapshot) values (:'org', next_number(:'org','Q'), 'sent', '{"name":"J"}') returning public_token as tok \gset
reset request.jwt.claim.sub;
select get_public_quote(:'tok')->>'status';
select respond_public_quote(:'tok', true, 'Jan');
select respond_public_quote(:'tok', true, 'Jan');
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select count(*) audit_rows from audit_log;
-- RLS als andere gebruiker
insert into auth.users values ('22222222-2222-2222-2222-222222222222');
grant usage on schema public to authenticated; grant all on all tables in schema public to authenticated;
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select count(*) as other_user_sees from invoices;
reset role;
