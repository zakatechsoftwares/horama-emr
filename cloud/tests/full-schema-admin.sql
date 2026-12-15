\set ON_ERROR_STOP on
-- Run as CI schema administrator against disposable Cloud database only.
DO $$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace WHERE s.nspname='cloud_emr' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity;
 IF n<>103 THEN RAISE EXCEPTION 'expected 103 forced RLS tables, got %',n; END IF;
 SELECT count(*) INTO n FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace s ON s.oid=c.relnamespace WHERE s.nspname='cloud_emr' AND c.relkind='r' AND a.attname='hospital_id' AND a.attnotnull AND a.atttypid='uuid'::regtype;
 IF n<>103 THEN RAISE EXCEPTION 'missing mandatory hospital_id'; END IF;
 SELECT count(*) INTO n FROM pg_constraint f JOIN pg_class c ON c.oid=f.conrelid JOIN pg_namespace s ON s.oid=c.relnamespace JOIN pg_class r ON r.oid=f.confrelid JOIN pg_namespace rs ON rs.oid=r.relnamespace WHERE s.nspname='cloud_emr' AND rs.nspname='cloud_emr' AND f.contype='f' AND cardinality(f.conkey)>=2 AND (SELECT a.attname FROM pg_attribute a WHERE a.attrelid=f.conrelid AND a.attnum=f.conkey[1])='hospital_id' AND (SELECT a.attname FROM pg_attribute a WHERE a.attrelid=f.confrelid AND a.attnum=f.confkey[1])='hospital_id';
 IF n<>229 THEN RAISE EXCEPTION 'expected 229 tenant-qualified foreign keys, got %',n; END IF;
 IF EXISTS(SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_namespace s ON s.oid=c.relnamespace WHERE s.nspname='cloud_emr' AND i.indisunique AND NOT i.indisprimary AND (SELECT attname FROM pg_attribute WHERE attrelid=c.oid AND attnum=i.indkey[0]) IS DISTINCT FROM 'hospital_id') THEN RAISE EXCEPTION 'non-primary unique index not tenant scoped'; END IF;
END $$;
\echo [cloud-schema] PASS 103 mandatory tenant-owned forced-RLS tables, 229 qualified clinical references and scoped non-primary uniqueness
INSERT INTO cloud_emr.patients(hospital_id,id,"hospitalNumber","firstName","lastName","updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000001','candidate-a','CAND-001','Fictional','A',now()),
 ('10000000-0000-4000-8000-000000000002','candidate-b','CAND-001','Fictional','B',now());
INSERT INTO cloud_emr.visits(hospital_id,id,"patientId","queueNumber","updatedAt") VALUES ('10000000-0000-4000-8000-000000000001','candidate-visit-a','candidate-a',1,now());
INSERT INTO cloud_emr.encounters(hospital_id,id,"patientId","visitId","updatedAt") VALUES ('10000000-0000-4000-8000-000000000001','candidate-enc-a','candidate-a','candidate-visit-a',now());
INSERT INTO cloud_emr."AppSetting"(hospital_id,id,key,value,"updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000001','setting-a','HOSPITAL_NAME','Fictional A',now()),
 ('10000000-0000-4000-8000-000000000002','setting-b','HOSPITAL_NAME','Fictional B',now());
DO $$ BEGIN
 BEGIN
 INSERT INTO cloud_emr.patients(hospital_id,id,"hospitalNumber","firstName","lastName","updatedAt") VALUES ('10000000-0000-4000-8000-000000000001','candidate-dup','CAND-001','Fictional','Duplicate',now());
 RAISE EXCEPTION 'duplicate hospital number accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 INSERT INTO cloud_emr.visits(hospital_id,id,"patientId","queueNumber","updatedAt") VALUES ('10000000-0000-4000-8000-000000000001','candidate-bad','candidate-b',1,now());
 RAISE EXCEPTION 'cross tenant FK accepted'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
 INSERT INTO cloud_emr.investigation_images(hospital_id,id,"investigationId","dataUri") VALUES ('10000000-0000-4000-8000-000000000001','candidate-image','nonexistent','synthetic');
 RAISE EXCEPTION 'orphaned image accepted'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
END $$;
-- SET NULL must clear only visitId, never tenant ownership.
DELETE FROM cloud_emr.visits WHERE id='candidate-visit-a';
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.encounters WHERE id='candidate-enc-a' AND hospital_id='10000000-0000-4000-8000-000000000001' AND "visitId" IS NULL) THEN RAISE EXCEPTION 'SET NULL damaged ownership'; END IF;
END $$;
\echo [cloud-schema] PASS independent hospital numbering/settings, cross-tenant FK rejection, orphan-image denial, tenant-preserving SET NULL
-- Dedicated fictional clinician for read-only candidate verification.
INSERT INTO cloud_core.identities(id,email) VALUES ('20000000-0000-4000-8000-000000000099','candidate-ci@example.invalid');
INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000099','CLINICIAN');
INSERT INTO cloud_core.sessions(id,identity_id,expires_at) VALUES ('30000000-0000-4000-8000-000000000099','20000000-0000-4000-8000-000000000099',now()+interval '1 hour');
