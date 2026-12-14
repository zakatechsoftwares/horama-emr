BEGIN;
SET LOCAL ROLE zak_cloud_owner;

CREATE POLICY horama_reception_visits ON cloud_emr.visits FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='horama_reception');
CREATE POLICY horama_reception_doctors ON cloud_emr.users FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='horama_reception');
CREATE FUNCTION cloud_emr.horama_reception() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();
 today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
 starts timestamp; result jsonb;
BEGIN
 IF cloud_core.registration_staff() IS NULL THEN RAISE EXCEPTION 'Reception access required' USING ERRCODE='42501'; END IF;
 starts:=today::timestamp-interval '1 hour';
 PERFORM set_config('zakatech.view','horama_reception',true);
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'id',v.id,'queueNumber',v."queueNumber",'status',v.status::text,'visitDate',v."visitDate" AT TIME ZONE 'UTC',
  'patient',jsonb_build_object('id',p.id,'hospitalNumber',p."hospitalNumber",'firstName',p."firstName",
   'lastName',p."lastName",'phone',p.phone,'paymentType',p."paymentType"::text),
  'doctor',CASE WHEN u.id IS NOT NULL THEN jsonb_build_object('firstName',u."firstName",'lastName',u."lastName") END
 ) ORDER BY v."queueNumber",v."visitDate",v.id),'[]') INTO result
 FROM cloud_emr.visits v JOIN cloud_emr.patients p ON p.hospital_id=v.hospital_id AND p.id=v."patientId"
 LEFT JOIN cloud_emr.users u ON u.hospital_id=v.hospital_id AND u.id=v."doctorId"
 WHERE v.hospital_id=h AND v."visitDate">=starts AND v."visitDate"<starts+interval '1 day';
 PERFORM set_config('zakatech.view','',true);
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION cloud_emr.horama_reception() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.horama_reception() TO zak_cloud_runtime;

CREATE POLICY horama_test_dashboard_investigations ON cloud_emr.investigations FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='horama_test_dashboard' AND cloud_request_id IS NOT NULL);
CREATE POLICY horama_test_dashboard_patients ON cloud_emr.patients FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='horama_test_dashboard');
CREATE POLICY horama_test_dashboard_services ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='horama_test_dashboard');

CREATE FUNCTION cloud_emr.horama_test_dashboard(p_department text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital(); starts timestamp:=(now() AT TIME ZONE 'Africa/Lagos')::date::timestamp-interval '1 hour'; result jsonb;
BEGIN
 IF p_department='LABORATORY' THEN
  IF cloud_core.lab_actor('LAB') IS NULL THEN RAISE EXCEPTION 'Lab dashboard access required' USING ERRCODE='42501'; END IF;
 ELSIF p_department='RADIOLOGY' THEN
  IF cloud_core.radiologist() IS NULL THEN RAISE EXCEPTION 'Radiology dashboard access required' USING ERRCODE='42501'; END IF;
 ELSE RAISE EXCEPTION 'Unknown dashboard' USING ERRCODE='22023';
 END IF;

 PERFORM set_config('zakatech.view','horama_test_dashboard',true);
 WITH permitted AS MATERIALIZED (
  SELECT i.id,i."patientId",i.status::text status,i.urgency::text urgency,i."createdAt",i."resultedAt",s.name,
   i.status IN ('PENDING','IN_PROGRESS','PARTIAL') pending,i.status='COMPLETED' AND i."resultedAt">=starts AND i."resultedAt"<starts+interval '1 day' completed_today
  FROM cloud_emr.investigations i JOIN cloud_emr.services s ON s.hospital_id=i.hospital_id AND s.id=i."serviceId"
  WHERE i.hospital_id=h AND i.cloud_request_id IS NOT NULL
    AND (i.status IN ('PENDING','IN_PROGRESS','PARTIAL') OR (i.status='COMPLETED' AND i."resultedAt">=starts AND i."resultedAt"<starts+interval '1 day'))
    AND ((p_department='LABORATORY' AND s.category IN ('LABORATORY','INVESTIGATION')) OR (p_department='RADIOLOGY' AND s.category IN ('RADIOLOGY','ULTRASOUND')))
    AND cloud_emr.lab_paid(i.id,i."encounterId",i."patientId",i."serviceId")
 ), recent AS (
  SELECT * FROM permitted WHERE completed_today ORDER BY "resultedAt" DESC,id LIMIT 100
 )
 SELECT jsonb_build_object(
  'pendingCount',count(*) FILTER(WHERE pending),'completedTodayCount',count(*) FILTER(WHERE completed_today),
  'statCount',count(*) FILTER(WHERE pending AND urgency='STAT'),'urgentCount',count(*) FILTER(WHERE pending AND urgency='URGENT'),
  'recentCompleted',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'patientId',r."patientId",
   'createdAt',r."createdAt" AT TIME ZONE 'UTC','resultedAt',r."resultedAt" AT TIME ZONE 'UTC',
   'service',jsonb_build_object('name',r.name),
   'encounter',jsonb_build_object('patient',jsonb_build_object('id',p.id,'firstName',p."firstName",'lastName',p."lastName",'hospitalNumber',p."hospitalNumber"))
  ) ORDER BY r."resultedAt" DESC,r.id),'[]') FROM recent r JOIN cloud_emr.patients p ON p.hospital_id=h AND p.id=r."patientId")
 ) INTO result FROM permitted;
 PERFORM set_config('zakatech.view','',true);
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION cloud_emr.horama_test_dashboard(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.horama_test_dashboard(text) TO zak_cloud_runtime;
COMMIT;
