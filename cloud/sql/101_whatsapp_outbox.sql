-- 101: WhatsApp outbox. Each hospital stores its own WhatsApp Business phone number id; its access token is stored only
-- as ciphertext produced by the server (never returned). Staff queue text messages to a patient's recorded phone number;
-- reception or administrators queue next-day appointment reminders once per appointment. The server sends a queued
-- message only when the deployment enables sending (CLOUD_WHATSAPP_SEND=on); otherwise it is recorded as NOT_SENT_STAGING.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.whatsapp_settings(
 hospital_id uuid PRIMARY KEY REFERENCES cloud_core.hospitals(id),phone_number_id text CHECK(phone_number_id ~ '^[0-9]{5,30}$'),business_number text CHECK(business_number ~ '^[0-9]{10,15}$'),
 token_ciphertext text CHECK(length(token_ciphertext) BETWEEN 40 AND 4000),enabled boolean NOT NULL DEFAULT false,updated_by text NOT NULL,updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(NOT enabled OR (phone_number_id IS NOT NULL AND token_ciphertext IS NOT NULL)));
CREATE TABLE cloud_emr.cloud_message_outbox(
 hospital_id uuid NOT NULL,id uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('APPOINTMENT_REMINDER','RESULT_READY','DOCUMENT_READY','PAYMENT_RECEIPT','GENERAL')),
 patient_id text NOT NULL,to_number text NOT NULL CHECK(to_number ~ '^[0-9]{10,15}$'),body text NOT NULL CHECK(length(trim(body)) BETWEEN 2 AND 1000),ref text,
 status text NOT NULL DEFAULT 'QUEUED' CHECK(status IN ('QUEUED','SENT','FAILED','NOT_SENT_STAGING','CANCELLED')),created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 sent_at timestamptz,provider_message_id text,error text,attempts int NOT NULL DEFAULT 0,
 PRIMARY KEY(hospital_id,id),FOREIGN KEY(hospital_id,patient_id) REFERENCES cloud_emr.patients(hospital_id,id) ON DELETE RESTRICT);
CREATE UNIQUE INDEX cloud_message_once ON cloud_emr.cloud_message_outbox(hospital_id,kind,ref) WHERE ref IS NOT NULL AND status<>'CANCELLED';
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['cloud_core.whatsapp_settings','cloud_emr.cloud_message_outbox'] LOOP
 EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON %s FROM PUBLIC,zak_cloud_runtime,zak_cloud_control',t);END LOOP;END $$;
CREATE FUNCTION cloud_core.message_actor() RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT coalesce(cloud_core.hmo_admin(),cloud_core.registration_staff(),cloud_core.clinical_actor('DOCTOR'),cloud_core.billing_actor('CASH'))
$$;
CREATE FUNCTION cloud_core.message_scope(h uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT h=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='messaging' AND cloud_core.message_actor() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION cloud_core.message_actor(),cloud_core.message_scope(uuid) FROM PUBLIC;
CREATE POLICY message_settings_read ON cloud_core.whatsapp_settings FOR SELECT TO zak_cloud_owner USING(cloud_core.message_scope(hospital_id));
CREATE POLICY message_settings_write ON cloud_core.whatsapp_settings FOR ALL TO zak_cloud_owner USING(cloud_core.message_scope(hospital_id) AND cloud_core.hmo_admin() IS NOT NULL) WITH CHECK(cloud_core.message_scope(hospital_id) AND updated_by=cloud_core.hmo_admin());
CREATE POLICY message_outbox_read ON cloud_emr.cloud_message_outbox FOR SELECT TO zak_cloud_owner USING(cloud_core.message_scope(hospital_id));
CREATE POLICY message_outbox_insert ON cloud_emr.cloud_message_outbox FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.message_scope(hospital_id) AND created_by=cloud_core.message_actor() AND status='QUEUED');
CREATE POLICY message_outbox_update ON cloud_emr.cloud_message_outbox FOR UPDATE TO zak_cloud_owner USING(cloud_core.message_scope(hospital_id) AND status IN ('QUEUED','FAILED')) WITH CHECK(cloud_core.message_scope(hospital_id));
CREATE POLICY message_patient_read ON cloud_emr.patients FOR SELECT TO zak_cloud_owner USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.view',true))='messaging' AND (SELECT cloud_core.message_actor()) IS NOT NULL);
CREATE POLICY message_appointment_read ON cloud_emr.appointments FOR SELECT TO zak_cloud_owner USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.view',true))='messaging' AND ((SELECT cloud_core.registration_staff()) IS NOT NULL OR (SELECT cloud_core.hmo_admin()) IS NOT NULL) AND status IN ('PENDING','CONFIRMED'));
CREATE POLICY message_hospital_profile_read ON cloud_core.hospital_profiles FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.message_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));

CREATE FUNCTION cloud_core.whatsapp_number(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN d ~ '^234[789][01][0-9]{8}$' THEN d WHEN d ~ '^0[789][01][0-9]{8}$' THEN '234'||substr(d,2) WHEN d ~ '^[789][01][0-9]{8}$' THEN '234'||d WHEN d ~ '^[1-9][0-9]{9,14}$' THEN d END
 FROM (SELECT regexp_replace(coalesce(p,''),'[^0-9]','','g') AS d) x
$$;
REVOKE ALL ON FUNCTION cloud_core.whatsapp_number(text) FROM PUBLIC;

CREATE FUNCTION cloud_emr.messaging(task text,d jsonb,req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();me text:=cloud_core.message_actor();admin text:=cloud_core.hmo_admin();desk text:=cloud_core.registration_staff();
 rid uuid;out jsonb;num text;n int;hname text;r record;tomorrow date:=(now() AT TIME ZONE 'Africa/Lagos')::date+1;
BEGIN
 IF me IS NULL THEN RAISE EXCEPTION 'Administrator, reception, doctor or cashier required' USING ERRCODE='42501';END IF;
 IF d IS NULL OR jsonb_typeof(d)<>'object' THEN d:='{}'::jsonb;END IF;
 PERFORM set_config('zakatech.view','messaging',true);
 IF task IN ('settings.save','queue','reminders.queue','cancel') THEN
  IF req IS NULL THEN RAISE EXCEPTION 'Request key required' USING ERRCODE='22023';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('cloud:messaging:'||h::text||':'||req::text,0));
 END IF;
 IF task='settings.read' THEN
  IF admin IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
  SELECT jsonb_build_object('phoneNumberId',phone_number_id,'businessNumber',business_number,'tokenStored',token_ciphertext IS NOT NULL,'enabled',enabled,'updatedAt',updated_at) INTO out FROM cloud_core.whatsapp_settings WHERE hospital_id=h;
  out:=coalesce(out,jsonb_build_object('tokenStored',false,'enabled',false));
 ELSIF task='settings.save' THEN
  IF admin IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
  IF coalesce(d->>'phoneNumberId','') !~ '^[0-9]{5,30}$' OR (d->>'businessNumber' IS NOT NULL AND cloud_core.whatsapp_number(d->>'businessNumber') IS NULL) OR jsonb_typeof(d->'enabled')<>'boolean'
   OR (d->>'tokenCiphertext' IS NOT NULL AND length(d->>'tokenCiphertext') NOT BETWEEN 40 AND 4000) THEN RAISE EXCEPTION 'Invalid WhatsApp settings' USING ERRCODE='22023';END IF;
  INSERT INTO cloud_core.whatsapp_settings(hospital_id,phone_number_id,business_number,token_ciphertext,enabled,updated_by)
  VALUES(h,d->>'phoneNumberId',cloud_core.whatsapp_number(d->>'businessNumber'),d->>'tokenCiphertext',(d->>'enabled')::boolean,admin)
  ON CONFLICT(hospital_id) DO UPDATE SET phone_number_id=EXCLUDED.phone_number_id,business_number=EXCLUDED.business_number,token_ciphertext=coalesce(EXCLUDED.token_ciphertext,whatsapp_settings.token_ciphertext),enabled=EXCLUDED.enabled,updated_by=admin,updated_at=clock_timestamp();
  out:=jsonb_build_object('saved',true);
 ELSIF task='queue' THEN
  SELECT cloud_core.whatsapp_number(phone) INTO num FROM cloud_emr.patients WHERE hospital_id=h AND id=d->>'patientId';
  IF NOT FOUND THEN RAISE EXCEPTION 'Patient not found' USING ERRCODE='P0002';END IF;
  IF num IS NULL THEN RAISE EXCEPTION 'Patient has no usable phone number' USING ERRCODE='22023';END IF;
  IF coalesce(d->>'kind','') NOT IN ('RESULT_READY','DOCUMENT_READY','PAYMENT_RECEIPT','GENERAL') OR length(trim(coalesce(d->>'body',''))) NOT BETWEEN 2 AND 1000 THEN RAISE EXCEPTION 'Invalid message' USING ERRCODE='22023';END IF;
  SELECT id INTO rid FROM cloud_emr.cloud_message_outbox WHERE hospital_id=h AND ref='request:'||req::text;
  IF rid IS NULL THEN
   rid:=gen_random_uuid();
   INSERT INTO cloud_emr.cloud_message_outbox(hospital_id,id,kind,patient_id,to_number,body,ref,created_by) VALUES(h,rid,d->>'kind',d->>'patientId',num,trim(d->>'body'),'request:'||req::text,me);
  END IF;
  out:=jsonb_build_object('messageId',rid,'to',num);
 ELSIF task='reminders.queue' THEN
  IF desk IS NULL AND admin IS NULL THEN RAISE EXCEPTION 'Reception or administrator required' USING ERRCODE='42501';END IF;
  SELECT coalesce(profile->>'displayName','the hospital') INTO hname FROM cloud_core.hospital_profiles WHERE hospital_id=h ORDER BY revision DESC LIMIT 1;
  n:=0;
  FOR r IN SELECT a.id,a."patientId",a.date,cloud_core.whatsapp_number(p.phone) AS num,p."firstName" FROM cloud_emr.appointments a JOIN cloud_emr.patients p ON p.hospital_id=a.hospital_id AND p.id=a."patientId"
   WHERE a.hospital_id=h AND a.status IN ('PENDING','CONFIRMED') AND (a.date AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date=tomorrow LOOP
   IF r.num IS NOT NULL AND NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_message_outbox WHERE hospital_id=h AND kind='APPOINTMENT_REMINDER' AND ref='appointment:'||r.id AND status<>'CANCELLED') THEN
    INSERT INTO cloud_emr.cloud_message_outbox(hospital_id,id,kind,patient_id,to_number,body,ref,created_by)
    VALUES(h,gen_random_uuid(),'APPOINTMENT_REMINDER',r."patientId",r.num,'Hello '||r."firstName"||', this is a reminder of your appointment at '||coalesce(hname,'the hospital')||' tomorrow at '||to_char(r.date AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos','HH24:MI')||'. Reply to this number if you need to reschedule.','appointment:'||r.id,me);
    n:=n+1;
   END IF;
  END LOOP;
  out:=jsonb_build_object('queued',n,'date',tomorrow);
 ELSIF task='outbox' THEN
  out:=(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
   SELECT m.id AS "messageId",m.kind,m.patient_id AS "patientId",p."hospitalNumber",p."firstName",p."lastName",m.to_number AS "to",m.body,m.status,m.error,m.created_at AS "createdAt",m.sent_at AS "sentAt",m.created_by=me AS mine
   FROM cloud_emr.cloud_message_outbox m LEFT JOIN cloud_emr.patients p ON p.hospital_id=m.hospital_id AND p.id=m.patient_id
   WHERE m.hospital_id=h AND m.created_at>now()-interval '14 days' AND (admin IS NOT NULL OR desk IS NOT NULL OR m.created_by=me) ORDER BY m.created_at DESC LIMIT 200)q);
 ELSIF task='dispatch' THEN
  -- Server-side sender only: returns queued messages of this hospital with the encrypted token, oldest first.
  SELECT jsonb_build_object('enabled',coalesce(s.enabled,false),'phoneNumberId',s.phone_number_id,'tokenCiphertext',s.token_ciphertext,
   'messages',(SELECT coalesce(jsonb_agg(jsonb_build_object('messageId',id,'to',to_number,'body',body) ORDER BY created_at),'[]') FROM (SELECT id,to_number,body,created_at FROM cloud_emr.cloud_message_outbox WHERE hospital_id=h AND status='QUEUED' AND attempts<5 AND ((id::text=d->>'messageId' AND (created_by=me OR admin IS NOT NULL OR desk IS NOT NULL)) OR (d->>'messageId' IS NULL AND (admin IS NOT NULL OR desk IS NOT NULL))) ORDER BY created_at LIMIT 20) q))
  INTO out FROM (SELECT 1) one LEFT JOIN cloud_core.whatsapp_settings s ON s.hospital_id=h;
 ELSIF task='mark' THEN
  IF coalesce(d->>'status','') NOT IN ('SENT','FAILED','NOT_SENT_STAGING') THEN RAISE EXCEPTION 'Invalid status' USING ERRCODE='22023';END IF;
  UPDATE cloud_emr.cloud_message_outbox SET status=d->>'status',attempts=attempts+1,sent_at=CASE WHEN d->>'status'='SENT' THEN clock_timestamp() END,provider_message_id=left(d->>'providerMessageId',200),error=left(d->>'error',500)
   WHERE hospital_id=h AND id::text=d->>'messageId' AND status='QUEUED' AND (created_by=me OR admin IS NOT NULL OR desk IS NOT NULL) RETURNING id INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'Message not queued' USING ERRCODE='P0002';END IF;
  out:=jsonb_build_object('messageId',rid,'status',d->>'status');
 ELSIF task='cancel' THEN
  UPDATE cloud_emr.cloud_message_outbox SET status='CANCELLED' WHERE hospital_id=h AND id::text=d->>'messageId' AND status IN ('QUEUED','FAILED') AND (created_by=me OR admin IS NOT NULL OR desk IS NOT NULL) RETURNING id INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'Message cannot be cancelled' USING ERRCODE='P0002';END IF;
  out:=jsonb_build_object('messageId',rid,'cancelled',true);
 ELSE
  RAISE EXCEPTION 'Unavailable' USING ERRCODE='P0002';
 END IF;
 PERFORM set_config('zakatech.view','',true);
 RETURN out;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.messaging(text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.messaging(text,jsonb,uuid) TO zak_cloud_runtime;
COMMIT;
