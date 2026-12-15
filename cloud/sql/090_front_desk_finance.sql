-- 090: reception patient search and upcoming appointments; hospital administrator finance overview.
-- Read-only. Appointment reads for registration staff cover open follow-ups only. Finance reads are limited to
-- hospital administrators AND to the finance_summary function itself (transaction-local view flag), so existing
-- functions do not start seeing additional invoices or payments.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE POLICY reception_open_appointments ON cloud_emr.appointments FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status IN ('PENDING','CONFIRMED') AND cloud_core.registration_staff() IS NOT NULL);
CREATE POLICY admin_finance_invoice_read ON cloud_emr.invoices FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='finance_summary' AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY admin_finance_payment_read ON cloud_emr.payments FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='finance_summary' AND cloud_core.hmo_admin() IS NOT NULL);

CREATE FUNCTION cloud_emr.front_desk(task text,q text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();term text;today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
 IF cloud_core.registration_staff() IS NULL THEN RAISE EXCEPTION 'Reception or hospital administrator required' USING ERRCODE='42501';END IF;
 IF task='search' THEN
  term:=lower(trim(coalesce(q,'')));
  IF length(term) NOT BETWEEN 2 AND 80 THEN RAISE EXCEPTION 'Enter 2 to 80 characters' USING ERRCODE='22023';END IF;
  term:='%'||replace(replace(replace(term,'\','\\'),'%','\%'),'_','\_')||'%';
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]') FROM (
   SELECT p.id AS "patientId",p."hospitalNumber",p."firstName",p."lastName",p.gender::text AS gender,
    CASE WHEN p.dob IS NULL THEN NULL ELSE date_part('year',age(today,p.dob::date))::int END AS "ageYears",p.phone,p."paymentType"::text AS "paymentType",
    (SELECT max(v."visitDate") AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos' FROM cloud_emr.visits v WHERE v.hospital_id=p.hospital_id AND v."patientId"=p.id) AS "lastVisit"
   FROM cloud_emr.patients p
   WHERE p.hospital_id=h AND (lower(p."firstName"||' '||p."lastName") LIKE term OR lower(p."lastName"||' '||p."firstName") LIKE term OR lower(p."hospitalNumber") LIKE term OR coalesce(p.phone,'') LIKE term)
   ORDER BY p."lastName",p."firstName",p.id LIMIT 25)r);
 ELSIF task='appointments' THEN
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]') FROM (
   SELECT a.id AS "appointmentId",a."patientId",p."hospitalNumber",p."firstName",p."lastName",p.phone,
    (a.date AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "appointmentTime",nullif(trim(coalesce(u."firstName",'')||' '||coalesce(u."lastName",'')),'') AS doctor,a.reason,a.status::text AS status
   FROM cloud_emr.appointments a
   LEFT JOIN cloud_emr.patients p ON p.hospital_id=a.hospital_id AND p.id=a."patientId"
   LEFT JOIN cloud_emr.users u ON u.hospital_id=a.hospital_id AND u.id=a."doctorId"
   WHERE a.hospital_id=h AND a.status IN ('PENDING','CONFIRMED') AND (a.date AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date BETWEEN today AND today+7
   ORDER BY a.date,a.id LIMIT 200)r);
 END IF;
 RAISE EXCEPTION 'Unavailable' USING ERRCODE='P0002';
END $$;

CREATE FUNCTION cloud_emr.finance_summary() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;out jsonb;
BEGIN
 IF cloud_core.hmo_admin() IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
 PERFORM set_config('zakatech.view','finance_summary',true);
 WITH pay AS (
  SELECT p.amount,p.method::text AS method,(p."paidAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date AS day,coalesce(i.notes,'OTHER') AS kind
  FROM cloud_emr.payments p LEFT JOIN cloud_emr.invoices i ON i.hospital_id=p.hospital_id AND i.id=p."invoiceId"
  WHERE p.hospital_id=h AND (p."paidAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date BETWEEN today-29 AND today)
 SELECT jsonb_build_object(
  'asOf',today,
  'todayTotal',(SELECT coalesce(sum(amount),0)::text FROM pay WHERE day=today),
  'todayReceipts',(SELECT count(*) FROM pay WHERE day=today),
  'last30Total',(SELECT coalesce(sum(amount),0)::text FROM pay),
  'last30Receipts',(SELECT count(*) FROM pay),
  'byMethod',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.total::numeric DESC),'[]') FROM (SELECT method,count(*) AS receipts,sum(amount)::text AS total FROM pay GROUP BY method)x),
  'byService',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.total::numeric DESC),'[]') FROM (SELECT initcap(replace(replace(kind,'CLOUD_',''),'_',' ')) AS service,count(*) AS receipts,sum(amount)::text AS total FROM pay GROUP BY kind)x),
  'daily',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.day DESC),'[]') FROM (SELECT day,count(*) AS receipts,sum(amount)::text AS total FROM pay GROUP BY day)x),
  'outstanding',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.balance::numeric DESC),'[]') FROM (
    SELECT initcap(replace(replace(coalesce(notes,'OTHER'),'CLOUD_',''),'_',' ')) AS service,"paymentType"::text AS "paymentType",count(*) AS invoices,sum("balanceDue")::text AS balance
    FROM cloud_emr.invoices WHERE hospital_id=h AND status IN ('ISSUED','PARTIAL') AND "balanceDue">0 GROUP BY 1,2)x)
 ) INTO out FROM (SELECT 1) one;
 PERFORM set_config('zakatech.view','',true);
 RETURN out;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.front_desk(text,text),cloud_emr.finance_summary() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.front_desk(text,text),cloud_emr.finance_summary() TO zak_cloud_runtime;
COMMIT;
