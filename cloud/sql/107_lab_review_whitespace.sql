BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $patch$
DECLARE definition text; marker text:='inv.id,trim(report),t.method';
BEGIN
 SELECT pg_get_functiondef('cloud_emr.lab_templates(text,jsonb)'::regprocedure) INTO definition;
 IF (length(definition)-length(replace(definition,marker,'')))/length(marker)<>1 THEN RAISE EXCEPTION 'Template result definition changed';END IF;
 EXECUTE replace(definition,marker,$new$inv.id,rtrim(report,E' \t\r\n'),t.method$new$);
END $patch$;
COMMIT;
