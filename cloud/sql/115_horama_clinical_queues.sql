-- Present Cloud orders through the Horama queue components without changing clinical writes.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_emr.horama_lab_queue(filters jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE
 tenant uuid:=cloud_core.context_hospital();
 actor text:=cloud_core.lab_actor('LAB');
 verifier text:=cloud_core.lab_actor('VERIFY');
 stage text:=filters->>'status';
 term text:=left(btrim(coalesce(filters->>'q','')),120);
 recent boolean:=coalesce(filters->>'recentDays','')='30';
 discipline text:=nullif(filters->>'labDiscipline','');
 page_no integer:=greatest(1,least(10000,coalesce((filters->>'page')::integer,1)));
 page_size integer:=greatest(1,least(100,coalesce((filters->>'limit')::integer,50)));
 result jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Laboratory access required' USING ERRCODE='42501'; END IF;
 IF stage IS NULL OR stage NOT IN ('PENDING','PARTIAL','COMPLETED') THEN
  RAISE EXCEPTION 'Invalid laboratory queue' USING ERRCODE='22023';
 END IF;
 PERFORM set_config('zakatech.view','horama_test_dashboard',true);
 WITH permitted AS MATERIALIZED (
  SELECT i.id,i."createdAt", i.urgency, jsonb_build_object(
   'id',i.id,'status',i.status,'createdAt',i."createdAt" AT TIME ZONE 'UTC',
   'clinicalDetails',i."clinicalDetails",'notes',i.notes,'labResultNo',i."labResultNo",'urgency',i.urgency,
   'service',jsonb_build_object('name',s.name,'category',s.category,'labDiscipline',s."labDiscipline"),
   'encounter',jsonb_build_object('id',i."encounterId",'patient',jsonb_build_object('id',p.id,'firstName',p."firstName",'lastName',p."lastName",'hospitalNumber',p."hospitalNumber")),
   'nextStep',CASE WHEN i.status='PENDING' THEN 'lab.collect'
    WHEN i.status='IN_PROGRESS' AND i."techId"=actor THEN 'template'
    WHEN i.status='PARTIAL' AND verifier IS NOT NULL AND i."techId"<>verifier THEN 'lab.review' END
  ) AS item
  FROM cloud_emr.investigations i
  JOIN cloud_emr.services s ON s.hospital_id=i.hospital_id AND s.id=i."serviceId"
  JOIN cloud_emr.patients p ON p.hospital_id=i.hospital_id AND p.id=i."patientId"
  WHERE i.hospital_id=tenant AND i.cloud_request_id IS NOT NULL
   AND s.category IN ('LABORATORY','INVESTIGATION')
   AND (i.status::text=stage OR (stage='PENDING' AND i.status='IN_PROGRESS'))
   AND (NOT recent OR i."createdAt">=(now() AT TIME ZONE 'UTC')-interval '30 days')
   AND (discipline IS NULL OR CASE WHEN discipline='UNCLASSIFIED' THEN s."labDiscipline" IS NULL ELSE s."labDiscipline"::text=discipline END)
   AND (term='' OR strpos(lower(concat_ws(' ',p."firstName",p."lastName",p."hospitalNumber")),lower(term))>0)
   AND cloud_emr.lab_paid(i.id,i."encounterId",i."patientId",i."serviceId")
 ), ordered AS (
  SELECT item FROM permitted ORDER BY CASE urgency WHEN 'STAT' THEN 0 WHEN 'URGENT' THEN 1 ELSE 2 END,"createdAt" DESC,id
   LIMIT CASE WHEN filters ? 'page' THEN page_size ELSE NULL END OFFSET (page_no-1)*page_size
 )
 SELECT jsonb_build_object('data',coalesce((SELECT jsonb_agg(item) FROM ordered),'[]'),
  'total',n,'page',page_no,'limit',page_size,'totalPages',ceil(n::numeric/page_size))
 INTO result FROM (SELECT count(*) AS n FROM permitted) totals;
 PERFORM set_config('zakatech.view','',true);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.horama_lab_queue(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.horama_lab_queue(jsonb) TO zak_cloud_runtime;

CREATE POLICY horama_rx_queue_patient ON cloud_emr.patients FOR SELECT TO zak_cloud_owner USING (
 hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='horama_rx_queue'
 AND cloud_core.pharmacy_actor() IS NOT NULL
 AND EXISTS(SELECT 1 FROM cloud_emr.prescriptions pr WHERE pr.hospital_id=patients.hospital_id AND pr."patientId"=patients.id
  AND pr.cloud_request_id IS NOT NULL AND cloud_emr.pharmacy_eligible(pr."encounterId",pr."patientId"))
);
CREATE FUNCTION cloud_emr.horama_rx_queue(filters jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE
 tenant uuid:=cloud_core.context_hospital();
 stage text:=filters->>'status';
 term text:=left(btrim(coalesce(filters->>'q','')),120);
 selected text:=nullif(filters->>'id','');
 recent boolean:=coalesce(filters->>'recentDays','')='30';
 page_no integer:=greatest(1,least(10000,coalesce((filters->>'page')::integer,1)));
 page_size integer:=greatest(1,least(100,coalesce((filters->>'limit')::integer,50)));
 result jsonb;
BEGIN
 IF cloud_core.pharmacy_actor() IS NULL THEN RAISE EXCEPTION 'Pharmacy access required' USING ERRCODE='42501'; END IF;
 IF stage IS NULL OR stage NOT IN ('PENDING','PARTIAL','DISPENSED') THEN
  RAISE EXCEPTION 'Invalid pharmacy queue' USING ERRCODE='22023';
 END IF;
 PERFORM set_config('zakatech.view','horama_rx_queue',true);
 WITH permitted AS MATERIALIZED (
  SELECT pr.id,pr."createdAt",jsonb_build_object('id',pr.id,'status',pr.status,
    'createdAt',pr."createdAt" AT TIME ZONE 'UTC','lines',lines.rows,
    'encounter',jsonb_build_object('patient',jsonb_build_object('id',p.id,'firstName',p."firstName",'lastName',p."lastName",
      'hospitalNumber',p."hospitalNumber",'paymentType',p."paymentType"))
  ) AS item
  FROM cloud_emr.prescriptions pr
  JOIN cloud_emr.patients p ON p.hospital_id=pr.hospital_id AND p.id=pr."patientId"
  CROSS JOIN LATERAL (
   SELECT jsonb_agg(jsonb_build_object('id',l.id,'drugName',l."drugName",
    'dose',l.dose,'frequency',l.frequency,'duration',l.duration,'route',l.route,'quantity',l.quantity,
    'dispensedQty',l."dispensedQty",'status',l.status,'isCleared',true) ORDER BY l.id) AS rows
   FROM cloud_emr.prescription_lines l
   WHERE l.hospital_id=pr.hospital_id AND l."prescriptionId"=pr.id
    AND cloud_emr.pharmacy_line_paid(l.id,pr.id,l."drugItemId",l.quantity)
  ) lines
  WHERE pr.hospital_id=tenant AND pr.cloud_request_id IS NOT NULL AND lines.rows IS NOT NULL
   AND cloud_emr.pharmacy_eligible(pr."encounterId",pr."patientId")
   AND (pr.status::text=stage OR (selected IS NOT NULL AND pr.status IN ('PENDING','PARTIAL','DISPENSED')))
   AND (selected IS NULL OR pr.id=selected)
   AND (NOT recent OR pr."createdAt">=(now() AT TIME ZONE 'UTC')-interval '30 days')
   AND (term='' OR strpos(lower(concat_ws(' ',p."firstName",p."lastName",p."hospitalNumber")),lower(term))>0)
 ), ordered AS (
  SELECT item FROM permitted ORDER BY "createdAt" DESC,id
  LIMIT CASE WHEN filters ? 'page' THEN page_size ELSE NULL END OFFSET (page_no-1)*page_size
 )
 SELECT jsonb_build_object('data',coalesce((SELECT jsonb_agg(item) FROM ordered),'[]'),
  'total',n,'page',page_no,'limit',page_size,'totalPages',ceil(n::numeric/page_size))
 INTO result FROM (SELECT count(*) AS n FROM permitted) totals;
 PERFORM set_config('zakatech.view','',true);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.horama_rx_queue(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.horama_rx_queue(jsonb) TO zak_cloud_runtime;
COMMIT;
