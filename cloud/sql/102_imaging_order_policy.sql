-- 102: allow the doctor's investigation insert policy to accept RADIOLOGY and ULTRASOUND services (100 widened the
-- order function and service list but this row policy still required LABORATORY/INVESTIGATION).
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $$
DECLARE chk text;old text:='ARRAY[''LABORATORY''::cloud_emr."ServiceCategory", ''INVESTIGATION''::cloud_emr."ServiceCategory"]';n int;
BEGIN
 SELECT with_check INTO chk FROM pg_policies WHERE schemaname='cloud_emr' AND tablename='investigations' AND policyname='order_investigation_insert';
 n:=(length(chk)-length(replace(chk,old,'')))/length(old);
 IF n<>1 THEN RAISE EXCEPTION 'Expected one category list in order_investigation_insert, found %',n;END IF;
 EXECUTE format('ALTER POLICY order_investigation_insert ON cloud_emr.investigations WITH CHECK (%s)',replace(chk,old,'ARRAY[''LABORATORY''::cloud_emr."ServiceCategory", ''INVESTIGATION''::cloud_emr."ServiceCategory", ''RADIOLOGY''::cloud_emr."ServiceCategory", ''ULTRASOUND''::cloud_emr."ServiceCategory"]'));
END $$;
COMMIT;
