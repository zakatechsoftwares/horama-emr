-- Hospital-approved, versioned laboratory report templates for existing paid investigations.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr.lab_report_templates(
 hospital_id uuid NOT NULL, service_id text NOT NULL, revision int NOT NULL CHECK(revision>0),
 method text NOT NULL, approval_ref text NOT NULL, parameters jsonb NOT NULL,
 published_by uuid NOT NULL, published_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(hospital_id,service_id,revision),
 FOREIGN KEY(hospital_id,service_id) REFERENCES cloud_emr.services(hospital_id,id),
 FOREIGN KEY(hospital_id,published_by) REFERENCES cloud_core.memberships(hospital_id,identity_id)
);
ALTER TABLE cloud_emr.lab_report_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.lab_report_templates FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.lab_report_templates FROM PUBLIC,zak_cloud_runtime;
CREATE POLICY lab_template_read ON cloud_emr.lab_report_templates FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND (cloud_core.export_admin_identity() IS NOT NULL OR cloud_core.lab_actor('LAB') IS NOT NULL));
CREATE POLICY lab_template_insert ON cloud_emr.lab_report_templates FOR INSERT TO zak_cloud_owner WITH CHECK(
 hospital_id=cloud_core.context_hospital() AND published_by=cloud_core.export_admin_identity());
CREATE POLICY lab_template_service ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND category IN ('LABORATORY','INVESTIGATION') AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE FUNCTION cloud_emr.lab_templates(task text,d jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital(); admin uuid:=cloud_core.export_admin_identity(); tech text:=cloud_core.lab_actor('LAB');
 service text; inv cloud_emr.investigations%ROWTYPE; t cloud_emr.lab_report_templates%ROWTYPE; p jsonb;r jsonb; revision int; a int;
 rows jsonb:='[]'; report text; label text; result_value text; range_text text; age_days int;
BEGIN
 IF task IN ('catalog','publish') THEN
  IF admin IS NULL OR NOT EXISTS(SELECT FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE') THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501';END IF;
  IF task='catalog' THEN
   RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
    SELECT s.id,s.name,coalesce(k.revision,0) AS revision,k.method,k.approval_ref,k.parameters
    FROM cloud_emr.services s LEFT JOIN LATERAL (SELECT * FROM cloud_emr.lab_report_templates t0 WHERE t0.hospital_id=h AND t0.service_id=s.id ORDER BY t0.revision DESC LIMIT 1) k ON true
    WHERE s.hospital_id=h AND s.category IN ('LABORATORY','INVESTIGATION') AND s."isActive" ORDER BY s.name,s.id LIMIT 250)q);
  END IF;
  service:=d->>'serviceId';
  IF coalesce(length(service),0) NOT BETWEEN 1 AND 128 OR jsonb_typeof(d->'expected') IS DISTINCT FROM 'number' OR
   NOT cloud_core.rehearsal_text(d,'method',200) OR NOT cloud_core.rehearsal_text(d,'approvalRef',240) OR
   jsonb_typeof(d->'parameters') IS DISTINCT FROM 'array' OR jsonb_array_length(d->'parameters') NOT BETWEEN 1 AND 20 THEN
   RAISE EXCEPTION 'Invalid template' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS(SELECT FROM cloud_emr.services WHERE hospital_id=h AND id=service AND "isActive" AND category IN ('LABORATORY','INVESTIGATION')) THEN RAISE EXCEPTION 'Laboratory service required' USING ERRCODE='P0002';END IF;
  FOR p IN SELECT value FROM jsonb_array_elements(d->'parameters') LOOP
   IF NOT cloud_core.rehearsal_keys(p,ARRAY['label','unit','ranges']) OR NOT cloud_core.rehearsal_text(p,'label',120)
    OR jsonb_typeof(p->'unit') IS DISTINCT FROM 'string' OR length(p->>'unit')>40
    OR jsonb_typeof(p->'ranges') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'ranges')>12 THEN RAISE EXCEPTION 'Invalid parameter' USING ERRCODE='22023';END IF;
   FOR r IN SELECT value FROM jsonb_array_elements(p->'ranges') LOOP
    IF NOT cloud_core.rehearsal_keys(r,ARRAY['minDays','maxDays','reference']) OR
     coalesce(r->>'minDays','') !~ '^[0-9]{1,5}$' OR coalesce(r->>'maxDays','') !~ '^[0-9]{1,5}$'
     OR (r->>'minDays')::int>(r->>'maxDays')::int OR NOT cloud_core.rehearsal_text(r,'reference',160) THEN RAISE EXCEPTION 'Invalid age interval' USING ERRCODE='22023';END IF;
   END LOOP;
   IF EXISTS(SELECT FROM jsonb_array_elements(p->'ranges') WITH ORDINALITY x(v,n) CROSS JOIN jsonb_array_elements(p->'ranges') WITH ORDINALITY y(v,n)
    WHERE x.n<y.n AND (x.v->>'minDays')::int<=(y.v->>'maxDays')::int AND (y.v->>'minDays')::int<=(x.v->>'maxDays')::int)
   THEN RAISE EXCEPTION 'Overlapping age intervals' USING ERRCODE='22023';END IF;
  END LOOP;
  IF EXISTS(SELECT FROM jsonb_array_elements(d->'parameters') x GROUP BY lower(trim(x->>'label')) HAVING count(*)>1) THEN RAISE EXCEPTION 'Duplicate test parameter' USING ERRCODE='22023';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(h::text||':lab-template:'||service,0));
  SELECT coalesce(max(k.revision),0) INTO revision FROM cloud_emr.lab_report_templates k WHERE hospital_id=h AND service_id=service;
  IF revision<>(d->>'expected')::int THEN RAISE EXCEPTION 'Reload current template first' USING ERRCODE='23505';END IF;
  INSERT INTO cloud_emr.lab_report_templates(hospital_id,service_id,revision,method,approval_ref,parameters,published_by)
   VALUES(h,service,revision+1,trim(d->>'method'),trim(d->>'approvalRef'),d->'parameters',admin);
  RETURN jsonb_build_object('revision',revision+1);
 END IF;
 IF task NOT IN ('entry','submit') OR tech IS NULL THEN RAISE EXCEPTION 'Assigned lab staff required' USING ERRCODE='42501';END IF;
 SELECT * INTO inv FROM cloud_emr.investigations WHERE hospital_id=h AND id=d->>'investigationId' AND status='IN_PROGRESS'
  AND "techId"=tech AND "specimenCollectedAt" IS NOT NULL AND NOT cloud_emr.is_imaging_service("serviceId")
  AND cloud_emr.lab_paid(id,"encounterId","patientId","serviceId");
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned laboratory order required' USING ERRCODE='P0002';END IF;
 SELECT * INTO t FROM cloud_emr.lab_report_templates WHERE hospital_id=h AND service_id=inv."serviceId" ORDER BY lab_report_templates.revision DESC LIMIT 1;
 IF NOT FOUND THEN RETURN jsonb_build_object('template',false);END IF;
 SELECT (inv."specimenCollectedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date-dob::date
  INTO age_days FROM cloud_emr.patients WHERE hospital_id=h AND id=inv."patientId" AND NOT "dobEstimated";
 report:='Template revision '||t.revision||' · approval '||t.approval_ref||E'\n';
 IF task='submit' AND (jsonb_typeof(d->'revision') IS DISTINCT FROM 'number' OR t.revision<>(d->>'revision')::int
 OR jsonb_typeof(d->'values') IS DISTINCT FROM 'array' OR jsonb_array_length(d->'values')<>jsonb_array_length(t.parameters)
 OR jsonb_typeof(d->'critical') IS DISTINCT FROM 'boolean') THEN RAISE EXCEPTION 'Reload template and enter all results' USING ERRCODE='22023';END IF;
 a:=0;
 FOR p IN SELECT value FROM jsonb_array_elements(t.parameters) LOOP
  range_text:=NULL;
  SELECT x->>'reference' INTO range_text FROM jsonb_array_elements(p->'ranges') x
   WHERE age_days BETWEEN (x->>'minDays')::int AND (x->>'maxDays')::int;
  label:=p->>'label';
  IF task='submit' THEN
   result_value:=trim(d->'values'->>a);
   IF jsonb_typeof(d->'values'->a) IS DISTINCT FROM 'string' OR length(result_value) NOT BETWEEN 1 AND 160 OR result_value~'[[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid result value' USING ERRCODE='22023';END IF;
   report:=report||label||': '||result_value||' '||(p->>'unit')||' | Reference: '||coalesce(range_text,'Unavailable for recorded age')||E'\n';
  ELSE
   rows:=rows||jsonb_build_array(jsonb_build_object('label',label,'unit',p->>'unit','reference',range_text));
  END IF;
  a:=a+1;
 END LOOP;
 IF task='submit' THEN
  RETURN cloud_emr.enter_lab_result(inv.id,trim(report),t.method,(d->>'critical')::boolean);
 END IF;
 RETURN jsonb_build_object('template',true,'revision',t.revision,'method',t.method,'rows',rows);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.lab_templates(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.lab_templates(text,jsonb) TO zak_cloud_runtime;
COMMIT;
