-- 099: payroll and expenses for hospital administrators/proprietors and accountants. Accountants prepare payroll lines
-- and record expenses; only an administrator or proprietor approves; payment is recorded after approval. Every staff
-- member can read their own approved or paid payslips. Amounts are naira with two decimals.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.finance_staff() RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT coalesce(cloud_core.hmo_admin(),cloud_core.staff_actor(ARRAY['ACCOUNTANT']))
$$;
REVOKE ALL ON FUNCTION cloud_core.finance_staff() FROM PUBLIC;
CREATE FUNCTION cloud_core.money_scope(h uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT h=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='finance_office' AND cloud_core.any_staff() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION cloud_core.money_scope(uuid) FROM PUBLIC;
CREATE POLICY money_payroll_read ON cloud_emr.payrolls FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.money_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()) AND ((SELECT cloud_core.finance_staff()) IS NOT NULL OR ("userId"=(SELECT cloud_core.any_staff()) AND status IN ('APPROVED','PAID'))));
CREATE POLICY money_payroll_insert ON cloud_emr.payrolls FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.money_scope(hospital_id) AND cloud_core.finance_staff() IS NOT NULL AND status='DRAFT');
CREATE POLICY money_payroll_update ON cloud_emr.payrolls FOR UPDATE TO zak_cloud_owner USING(cloud_core.money_scope(hospital_id) AND cloud_core.finance_staff() IS NOT NULL) WITH CHECK(cloud_core.money_scope(hospital_id) AND cloud_core.finance_staff() IS NOT NULL);
CREATE POLICY money_expense_read ON cloud_emr.expenses FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.money_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT cloud_core.finance_staff()) IS NOT NULL);
CREATE POLICY money_expense_insert ON cloud_emr.expenses FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.money_scope(hospital_id) AND "recordedById"=cloud_core.finance_staff() AND status='DRAFT');
CREATE POLICY money_expense_update ON cloud_emr.expenses FOR UPDATE TO zak_cloud_owner USING(cloud_core.money_scope(hospital_id) AND cloud_core.finance_staff() IS NOT NULL) WITH CHECK(cloud_core.money_scope(hospital_id) AND cloud_core.finance_staff() IS NOT NULL);
CREATE POLICY money_audit_read ON cloud_emr.audit_logs FOR SELECT TO zak_cloud_owner USING(cloud_core.money_scope(hospital_id) AND action LIKE 'CLOUD_MONEY_%');
CREATE POLICY money_audit_insert ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.money_scope(hospital_id) AND "userId"=cloud_core.finance_staff() AND action LIKE 'CLOUD_MONEY_%');

CREATE FUNCTION cloud_emr.finance_office(task text,d jsonb,req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();me text:=cloud_core.any_staff();fin text:=cloud_core.finance_staff();admin text:=cloud_core.hmo_admin();
 now_utc timestamp:=now() AT TIME ZONE 'UTC';rid text;n int;out jsonb;m text;base numeric;bon numeric;ded numeric;tx numeric;amt numeric;st text;
BEGIN
 IF me IS NULL THEN RAISE EXCEPTION 'Active hospital staff required' USING ERRCODE='42501';END IF;
 IF task<>'payslips' AND fin IS NULL THEN RAISE EXCEPTION 'Accountant or hospital administrator required' USING ERRCODE='42501';END IF;
 IF d IS NULL OR jsonb_typeof(d)<>'object' THEN d:='{}'::jsonb;END IF;
 PERFORM set_config('zakatech.view','finance_office',true);
 IF task NOT IN ('payslips','payroll.month','expenses.month') THEN
  IF req IS NULL THEN RAISE EXCEPTION 'Request key required' USING ERRCODE='22023';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('cloud:money:'||h::text,0));
  IF EXISTS(SELECT 1 FROM cloud_emr.audit_logs WHERE hospital_id=h AND id='money-'||req::text) THEN PERFORM set_config('zakatech.view','',true);RETURN jsonb_build_object('replayed',true);END IF;
 END IF;
 m:=d->>'monthYear';
 IF task IN ('payroll.month','expenses.month','payroll.save') AND coalesce(m,'') !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'Month must be YYYY-MM' USING ERRCODE='22023';END IF;
 IF task='payslips' THEN
  out:=(SELECT coalesce(jsonb_agg(jsonb_build_object('monthYear',"monthYear",'baseSalary',"baseSalary"::text,'bonuses',bonuses::text,'deductions',deductions::text,'tax',tax::text,'netPay',"netPay"::text,'status',status::text) ORDER BY "monthYear" DESC),'[]') FROM cloud_emr.payrolls WHERE hospital_id=h AND "userId"=me AND status IN ('APPROVED','PAID'));
 ELSIF task='payroll.month' THEN
  out:=jsonb_build_object('monthYear',m,'canApprove',admin IS NOT NULL,
   'staff',(SELECT coalesce(jsonb_agg(jsonb_build_object('staffId',u.id,'firstName',u."firstName",'lastName',u."lastName",'role',u.role::text) ORDER BY u.role,u."lastName"),'[]') FROM cloud_emr.users u WHERE u.hospital_id=h AND u."isActive"),
   'lines',(SELECT coalesce(jsonb_agg(jsonb_build_object('payrollId',p.id,'staffId',p."userId",'baseSalary',p."baseSalary"::text,'bonuses',p.bonuses::text,'deductions',p.deductions::text,'tax',p.tax::text,'netPay',p."netPay"::text,'status',p.status::text)),'[]') FROM cloud_emr.payrolls p WHERE p.hospital_id=h AND p."monthYear"=m),
   'totals',(SELECT jsonb_build_object('gross',coalesce(sum("baseSalary"+bonuses),0)::text,'net',coalesce(sum("netPay"),0)::text,'lines',count(*)) FROM cloud_emr.payrolls WHERE hospital_id=h AND "monthYear"=m AND status<>'CANCELLED'));
 ELSIF task='payroll.save' THEN
  base:=(d->>'baseSalary')::numeric;bon:=coalesce((d->>'bonuses')::numeric,0);ded:=coalesce((d->>'deductions')::numeric,0);tx:=coalesce((d->>'tax')::numeric,0);
  IF NOT EXISTS(SELECT 1 FROM cloud_emr.users WHERE hospital_id=h AND id=d->>'staffId') OR base IS NULL OR base<0 OR bon<0 OR ded<0 OR tx<0 OR greatest(base,bon,ded,tx)>100000000 OR scale(base)>2 OR scale(bon)>2 OR scale(ded)>2 OR scale(tx)>2 OR base+bon-ded-tx<0
   THEN RAISE EXCEPTION 'Invalid payroll line' USING ERRCODE='22023';END IF;
  SELECT id,status::text INTO rid,st FROM cloud_emr.payrolls WHERE hospital_id=h AND "userId"=d->>'staffId' AND "monthYear"=m;
  IF rid IS NULL THEN
   rid:=gen_random_uuid()::text;
   INSERT INTO cloud_emr.payrolls(hospital_id,id,"userId","monthYear","baseSalary",bonuses,deductions,tax,"netPay",status,"updatedAt") VALUES(h,rid,d->>'staffId',m,base,bon,ded,tx,base+bon-ded-tx,'DRAFT',now_utc);
  ELSIF st='DRAFT' THEN
   UPDATE cloud_emr.payrolls SET "baseSalary"=base,bonuses=bon,deductions=ded,tax=tx,"netPay"=base+bon-ded-tx,"updatedAt"=now_utc WHERE hospital_id=h AND id=rid;
  ELSE RAISE EXCEPTION 'Only draft payroll lines can be changed' USING ERRCODE='23505';END IF;
  out:=jsonb_build_object('payrollId',rid,'netPay',(base+bon-ded-tx)::text);
 ELSIF task IN ('payroll.approve','payroll.pay','payroll.cancel') THEN
  IF task<>'payroll.pay' AND admin IS NULL THEN RAISE EXCEPTION 'Administrator or proprietor approval required' USING ERRCODE='42501';END IF;
  UPDATE cloud_emr.payrolls SET status=CASE task WHEN 'payroll.approve' THEN 'APPROVED' WHEN 'payroll.pay' THEN 'PAID' ELSE 'CANCELLED' END::cloud_emr."PayrollStatus",
   "approvedById"=CASE WHEN task='payroll.approve' THEN admin ELSE "approvedById" END,"updatedAt"=now_utc
   WHERE hospital_id=h AND id=d->>'payrollId' AND status::text=CASE task WHEN 'payroll.approve' THEN 'DRAFT' WHEN 'payroll.pay' THEN 'APPROVED' ELSE status::text END AND (task<>'payroll.cancel' OR status IN ('DRAFT','APPROVED'))
   RETURNING id INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'Payroll line not in the required state' USING ERRCODE='23505';END IF;
  out:=jsonb_build_object('payrollId',rid,'done',true);
 ELSIF task='expenses.month' THEN
  out:=jsonb_build_object('monthYear',m,'canApprove',admin IS NOT NULL,
   'expenses',(SELECT coalesce(jsonb_agg(jsonb_build_object('expenseId',e.id,'amount',e.amount::text,'category',e.category,'description',e.description,'date',(e.date AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date,'status',e.status::text,
      'recordedBy',r."firstName"||' '||r."lastName",'approvedBy',CASE WHEN a.id IS NULL THEN NULL ELSE a."firstName"||' '||a."lastName" END) ORDER BY e.date DESC),'[]')
     FROM cloud_emr.expenses e LEFT JOIN cloud_emr.users r ON r.hospital_id=e.hospital_id AND r.id=e."recordedById" LEFT JOIN cloud_emr.users a ON a.hospital_id=e.hospital_id AND a.id=e."approvedById"
     WHERE e.hospital_id=h AND to_char(e.date AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos','YYYY-MM')=m),
   'byCategory',(SELECT coalesce(jsonb_agg(jsonb_build_object('category',category,'total',total::text)),'[]') FROM (SELECT category,sum(amount) total FROM cloud_emr.expenses WHERE hospital_id=h AND status IN ('APPROVED','PAID') AND to_char(date AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos','YYYY-MM')=m GROUP BY category ORDER BY 2 DESC) c));
 ELSIF task='expense.record' THEN
  amt:=(d->>'amount')::numeric;
  IF amt IS NULL OR amt<=0 OR amt>100000000 OR scale(amt)>2 OR length(trim(coalesce(d->>'category',''))) NOT BETWEEN 2 AND 80 OR length(trim(coalesce(d->>'description',''))) NOT BETWEEN 3 AND 2000
   OR (d->>'date')::date>(now() AT TIME ZONE 'Africa/Lagos')::date OR (d->>'date')::date<(now() AT TIME ZONE 'Africa/Lagos')::date-366 THEN RAISE EXCEPTION 'Invalid expense' USING ERRCODE='22023';END IF;
  rid:=gen_random_uuid()::text;
  INSERT INTO cloud_emr.expenses(hospital_id,id,amount,category,description,date,status,"recordedById","updatedAt") VALUES(h,rid,amt,trim(d->>'category'),trim(d->>'description'),((d->>'date')::date+time '12:00') AT TIME ZONE 'Africa/Lagos' AT TIME ZONE 'UTC','DRAFT',fin,now_utc);
  out:=jsonb_build_object('expenseId',rid,'saved',true);
 ELSIF task IN ('expense.approve','expense.pay','expense.cancel') THEN
  IF task<>'expense.pay' AND admin IS NULL THEN RAISE EXCEPTION 'Administrator or proprietor approval required' USING ERRCODE='42501';END IF;
  UPDATE cloud_emr.expenses SET status=CASE task WHEN 'expense.approve' THEN 'APPROVED' WHEN 'expense.pay' THEN 'PAID' ELSE 'CANCELLED' END::cloud_emr."ExpenseStatus",
   "approvedById"=CASE WHEN task='expense.approve' THEN admin ELSE "approvedById" END,"updatedAt"=now_utc
   WHERE hospital_id=h AND id=d->>'expenseId' AND ((task='expense.approve' AND status='DRAFT') OR (task='expense.pay' AND status='APPROVED') OR (task='expense.cancel' AND status IN ('DRAFT','APPROVED')))
   RETURNING id INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'Expense not in the required state' USING ERRCODE='23505';END IF;
  out:=jsonb_build_object('expenseId',rid,'done',true);
 ELSE
  RAISE EXCEPTION 'Unavailable' USING ERRCODE='P0002';
 END IF;
 IF task NOT IN ('payslips','payroll.month','expenses.month') THEN
  INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(h,'money-'||req::text,fin,'CLOUD_MONEY_'||upper(replace(task,'.','_')),'FinanceOffice',rid);
 END IF;
 PERFORM set_config('zakatech.view','',true);
 RETURN out;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.finance_office(text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.finance_office(text,jsonb,uuid) TO zak_cloud_runtime;
-- Accountants also see the finance overview (090), through the same view-scoped policies.
RESET ROLE;
CREATE FUNCTION pg_temp.patch_function(fn regprocedure,old text,new text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text:=pg_get_functiondef(fn);n int;
BEGIN
 n:=(length(def)-length(replace(def,old,'')))/length(old);
 IF n<>1 THEN RAISE EXCEPTION 'Expected one occurrence in %, found %',fn,n;END IF;
 EXECUTE replace(def,old,new);
END $$;
SET LOCAL ROLE zak_cloud_owner;
SELECT pg_temp.patch_function('cloud_emr.finance_summary()',$x$IF cloud_core.hmo_admin() IS NULL THEN RAISE EXCEPTION 'Hospital administrator required'$x$,$x$IF cloud_core.finance_staff() IS NULL THEN RAISE EXCEPTION 'Hospital administrator or accountant required'$x$);
ALTER POLICY admin_finance_invoice_read ON cloud_emr.invoices USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.view',true))='finance_summary' AND (SELECT cloud_core.finance_staff()) IS NOT NULL);
ALTER POLICY admin_finance_payment_read ON cloud_emr.payments USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.view',true))='finance_summary' AND (SELECT cloud_core.finance_staff()) IS NOT NULL);
COMMIT;
