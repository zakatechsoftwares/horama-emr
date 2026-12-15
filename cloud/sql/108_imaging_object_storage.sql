BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.cloud_imaging_files ALTER COLUMN data DROP NOT NULL;
ALTER TABLE cloud_emr.cloud_imaging_files ADD COLUMN object_key text UNIQUE;
ALTER TABLE cloud_emr.cloud_imaging_files ADD CONSTRAINT imaging_exactly_one_storage CHECK (
 (data IS NOT NULL AND object_key IS NULL) OR
 (data IS NULL AND object_key IS NOT NULL AND object_key='imaging/v1/'||id::text));
DO $patch$
DECLARE definition text; prior text; replacement text;
BEGIN
 SELECT pg_get_functiondef('cloud_emr.radiology(text,jsonb,uuid)'::regprocedure) INTO definition;
 FOR prior,replacement IN SELECT * FROM (VALUES
 ($before$rid text;out jsonb;n int;bytes bytea;$before$,$after$rid text;out jsonb;n int;upload_size int;bytes bytea;$after$),
 ($before$'data',encode(f.data,'base64')$before$,$after$'data',encode(f.data,'base64'),'objectKey',f.object_key,'sha256',f.sha256,'size',f.size_bytes$after$),
 ($before$ELSIF task='upload' THEN
  BEGIN bytes:=decode(d->>'data','base64');EXCEPTION WHEN others THEN RAISE EXCEPTION 'Invalid file data' USING ERRCODE='22023';END;
  IF bytes IS NULL OR octet_length(bytes) NOT BETWEEN 1 AND 26214400 OR coalesce(d->>'mime','') NOT IN ('application/dicom','image/jpeg','image/png') OR length(coalesce(d->>'filename','')) NOT BETWEEN 1 AND 255
   OR (d->>'investigationId' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM cloud_emr.investigations WHERE hospital_id=h AND id=d->>'investigationId' AND status IN ('PENDING','IN_PROGRESS','COMPLETED') AND cloud_emr.is_imaging_service("serviceId"))) THEN RAISE EXCEPTION 'Invalid image' USING ERRCODE='22023';END IF;
  dig:=encode(sha256(bytes),'hex');
  IF EXISTS(SELECT 1 FROM cloud_emr.cloud_imaging_files WHERE hospital_id=h AND sha256=dig) THEN RAISE EXCEPTION 'This image was already received' USING ERRCODE='23505';END IF;
  rid:=gen_random_uuid()::text;
  INSERT INTO cloud_emr.cloud_imaging_files(hospital_id,id,investigation_id,source,uploaded_by,filename,mime,size_bytes,sha256,patient_number,patient_name,accession,study_date,biometrics,data)
  VALUES(h,rid::uuid,d->>'investigationId','UPLOAD',rad,d->>'filename',d->>'mime',octet_length(bytes),dig,left(d->>'patientNumber',80),left(d->>'patientName',200),left(d->>'accession',80),left(d->>'studyDate',20),CASE WHEN jsonb_typeof(d->'biometrics')='object' THEN d->'biometrics' END,bytes);
  out:=jsonb_build_object('fileId',rid,'attached',d->>'investigationId' IS NOT NULL);
$before$,$after$ELSIF task='upload' THEN
  IF d->>'storage'='bucket' THEN
   IF coalesce(d->>'size','') !~ '^[0-9]{1,8}$' OR coalesce(d->>'sha256','') !~ '^[a-f0-9]{64}$' OR d ? 'data' THEN RAISE EXCEPTION 'Invalid object metadata' USING ERRCODE='22023';END IF;
   upload_size:=(d->>'size')::int;dig:=d->>'sha256';
  ELSE
   BEGIN bytes:=decode(d->>'data','base64');EXCEPTION WHEN others THEN RAISE EXCEPTION 'Invalid file data' USING ERRCODE='22023';END;
   upload_size:=octet_length(bytes);dig:=encode(sha256(bytes),'hex');
  END IF;
  IF upload_size IS NULL OR upload_size NOT BETWEEN 1 AND 26214400 OR coalesce(d->>'mime','') NOT IN ('application/dicom','image/jpeg','image/png') OR length(coalesce(d->>'filename','')) NOT BETWEEN 1 AND 255
   OR (d->>'investigationId' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM cloud_emr.investigations WHERE hospital_id=h AND id=d->>'investigationId' AND status IN ('PENDING','IN_PROGRESS','COMPLETED') AND cloud_emr.is_imaging_service("serviceId"))) THEN RAISE EXCEPTION 'Invalid image' USING ERRCODE='22023';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(h::text||':image-sha:'||dig,0));
  IF EXISTS(SELECT 1 FROM cloud_emr.cloud_imaging_files WHERE hospital_id=h AND sha256=dig) THEN RAISE EXCEPTION 'This image was already received' USING ERRCODE='23505';END IF;
  rid:=gen_random_uuid()::text;
  INSERT INTO cloud_emr.cloud_imaging_files(hospital_id,id,investigation_id,source,uploaded_by,filename,mime,size_bytes,sha256,patient_number,patient_name,accession,study_date,biometrics,data,object_key)
  VALUES(h,rid::uuid,d->>'investigationId','UPLOAD',rad,d->>'filename',d->>'mime',upload_size,dig,left(d->>'patientNumber',80),left(d->>'patientName',200),left(d->>'accession',80),left(d->>'studyDate',20),CASE WHEN jsonb_typeof(d->'biometrics')='object' THEN d->'biometrics' END,bytes,CASE WHEN bytes IS NULL THEN 'imaging/v1/'||rid END);
  out:=jsonb_build_object('fileId',rid,'attached',d->>'investigationId' IS NOT NULL,'objectKey',CASE WHEN bytes IS NULL THEN 'imaging/v1/'||rid END);
$after$)) edits LOOP
  IF (length(definition)-length(replace(definition,prior,'')))/length(prior)<>1 THEN
   RAISE EXCEPTION 'Unexpected definition for cloud_emr.radiology(text,jsonb,uuid)';
  END IF;
  definition:=replace(definition,prior,replacement);
 END LOOP;
 EXECUTE definition;
END $patch$;
DO $patch$
DECLARE definition text; prior text; replacement text;
BEGIN
 SELECT pg_get_functiondef('cloud_emr.imaging_ingest(text,jsonb,bytea)'::regprocedure) INTO definition;
 FOR prior,replacement IN SELECT * FROM (VALUES
 ($before$dig text;rid uuid:=$before$,$after$dig text;upload_size int;rid uuid:=$after$),
 ($before$ IF p_data IS NULL OR octet_length(p_data) NOT BETWEEN 1 AND 26214400 OR coalesce(p_meta->>'mime','') NOT IN ('application/dicom','image/jpeg','image/png') OR length(coalesce(p_meta->>'filename','')) NOT BETWEEN 1 AND 255 THEN RAISE EXCEPTION 'Invalid image' USING ERRCODE='22023';END IF;
 dig:=encode(sha256(p_data),'hex');
 UPDATE cloud_core.imaging_devices SET last_seen_at=clock_timestamp() WHERE hospital_id=dev.hospital_id AND id=dev.id;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_imaging_files WHERE hospital_id=dev.hospital_id AND sha256=dig) THEN
  PERFORM set_config('zakatech.view','',true);PERFORM set_config('zakatech.device_key_hash','',true);RETURN jsonb_build_object('duplicate',true);
 END IF;
 match:=cloud_emr.imaging_match(dev.hospital_id,left(p_meta->>'accession',80),left(p_meta->>'patientNumber',80));
 INSERT INTO cloud_emr.cloud_imaging_files(hospital_id,id,investigation_id,source,device_id,filename,mime,size_bytes,sha256,patient_number,patient_name,accession,study_date,biometrics,data)
 VALUES(dev.hospital_id,rid,match,'RELAY',dev.id,p_meta->>'filename',p_meta->>'mime',octet_length(p_data),dig,left(p_meta->>'patientNumber',80),left(p_meta->>'patientName',200),left(p_meta->>'accession',80),left(p_meta->>'studyDate',20),CASE WHEN jsonb_typeof(p_meta->'biometrics')='object' THEN p_meta->'biometrics' END,p_data);
$before$,$after$ IF p_meta->>'storage'='bucket' THEN
  IF coalesce(p_meta->>'size','') !~ '^[0-9]{1,8}$' OR coalesce(p_meta->>'sha256','') !~ '^[a-f0-9]{64}$' OR p_data IS NOT NULL THEN RAISE EXCEPTION 'Invalid object metadata' USING ERRCODE='22023';END IF;
  upload_size:=(p_meta->>'size')::int;dig:=p_meta->>'sha256';
 ELSE
  upload_size:=octet_length(p_data);dig:=encode(sha256(p_data),'hex');
 END IF;
 IF upload_size IS NULL OR upload_size NOT BETWEEN 1 AND 26214400 OR coalesce(p_meta->>'mime','') NOT IN ('application/dicom','image/jpeg','image/png') OR length(coalesce(p_meta->>'filename','')) NOT BETWEEN 1 AND 255 THEN RAISE EXCEPTION 'Invalid image' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(dev.hospital_id::text||':image-sha:'||dig,0));
 UPDATE cloud_core.imaging_devices SET last_seen_at=clock_timestamp() WHERE hospital_id=dev.hospital_id AND id=dev.id;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_imaging_files WHERE hospital_id=dev.hospital_id AND sha256=dig) THEN
  PERFORM set_config('zakatech.view','',true);PERFORM set_config('zakatech.device_key_hash','',true);RETURN jsonb_build_object('duplicate',true);
 END IF;
 match:=cloud_emr.imaging_match(dev.hospital_id,left(p_meta->>'accession',80),left(p_meta->>'patientNumber',80));
 INSERT INTO cloud_emr.cloud_imaging_files(hospital_id,id,investigation_id,source,device_id,filename,mime,size_bytes,sha256,patient_number,patient_name,accession,study_date,biometrics,data,object_key)
 VALUES(dev.hospital_id,rid,match,'RELAY',dev.id,p_meta->>'filename',p_meta->>'mime',upload_size,dig,left(p_meta->>'patientNumber',80),left(p_meta->>'patientName',200),left(p_meta->>'accession',80),left(p_meta->>'studyDate',20),CASE WHEN jsonb_typeof(p_meta->'biometrics')='object' THEN p_meta->'biometrics' END,p_data,CASE WHEN p_data IS NULL THEN 'imaging/v1/'||rid END);
$after$),
 ($before$'matched',match IS NOT NULL);$before$,$after$'matched',match IS NOT NULL,'objectKey',CASE WHEN p_data IS NULL THEN 'imaging/v1/'||rid END);$after$)) edits LOOP
  IF (length(definition)-length(replace(definition,prior,'')))/length(prior)<>1 THEN
   RAISE EXCEPTION 'Unexpected definition for cloud_emr.imaging_ingest(text,jsonb,bytea)';
  END IF;
  definition:=replace(definition,prior,replacement);
 END LOOP;
 EXECUTE definition;
END $patch$;
COMMIT;
