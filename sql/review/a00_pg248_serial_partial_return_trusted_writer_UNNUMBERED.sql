-- A00 PG248 — review-only, forward-only PostgreSQL 18 security correction.
-- Do NOT add to the canonical migration manifest or Production package before
-- independent A2 review and an explicit 72->234 admission decision.
--
-- Root cause: the approved poster role can be entered by any SECURITY DEFINER
-- owned by ozzyl_g16_bill_poster. Same-XID Q rows, Serial events, RETURN stock
-- movement, location events, and stock updates were sufficient to satisfy the
-- deferred mixed-return graph even when the top-level SQL call was not the
-- original application writer.
--
-- The Fastify repository's original authenticated call is exactly:
-- SELECT public.g16_apply_original_partial_return(...)
-- The custody trigger now requires that exact top-level writer statement
-- whenever current-XID partial-return unit evidence is being applied.
-- This does not change the original writer's business logic, owner, ACL,
-- SECURITY INVOKER mode, search_path, or any historical migration/checksum.

DO $a00_pg248$
DECLARE
  v_oid oid := to_regprocedure('public.g16_serial_unit_custody_guard()');
  v_partial_writer_oid oid := to_regprocedure('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)');
  v_warranty_writer_oid oid := to_regprocedure('public.g16_apply_approved_warranty_nonstock_return(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,bigint,text)');
  v_def text;
  v_new text;
  v_owner oid;
  v_acl aclitem[];
  v_config text[];
  v_secdef boolean;
  v_after_owner oid;
  v_after_acl aclitem[];
  v_after_config text[];
  v_after_secdef boolean;
  v_needle text := $needle$  IF session_user<>'ozzyl_app' THEN
    RAISE EXCEPTION 'G16_SERIAL_ORIGINAL_TRANSACTION_REQUIRED' USING ERRCODE='42501';
  END IF;
$needle$;
  v_replacement text := $replacement$  IF session_user<>'ozzyl_app' THEN
    RAISE EXCEPTION 'G16_SERIAL_ORIGINAL_TRANSACTION_REQUIRED' USING ERRCODE='42501';
  END IF;
  -- A00_PG248_TRUSTED_PARTIAL_RETURN_CALL_REQUIRED
  -- Do not trust current_user alone: another SECURITY DEFINER can have the
  -- same approved owner. Only the exact direct partial-return or protected
  -- Warranty wrapper top-level writer may transition current-XID return units.
  IF TG_OP='UPDATE'
     AND current_user='ozzyl_g16_bill_poster'
     AND EXISTS(
       SELECT 1
       FROM public.electronics_serial_partial_return_units q
       WHERE q.shop_id=NEW.shop_id
         AND q.unit_id=NEW.id
         AND q.xmin::text=v_xid
     )
     AND btrim(regexp_replace(current_query(),'[[:space:]]+',' ','g')) NOT IN (
       'SELECT public.g16_apply_original_partial_return($1,$2,$3,$4,$5,$6::bigint,$7,$8::jsonb) AS result',
       'SELECT public.g16_apply_approved_warranty_nonstock_return( $1,$2,$3,$4,$5,$6,$7,$8,$9::bigint,$10::bigint,$11) AS receipt',
       'SELECT public.g16_apply_approved_warranty_nonstock_return( $1,$2,$3,$4,$5,$6,$7,$8,$9::bigint,$10::bigint,$11) AS result'
     )
  THEN
    RAISE EXCEPTION 'SERIAL_PACK_RETURN_ORIGINAL_SOURCE_REQUIRED' USING ERRCODE='23514';
  END IF;
$replacement$;
BEGIN
  IF v_partial_writer_oid IS NULL OR v_warranty_writer_oid IS NULL
     OR pg_catalog.pg_has_role('ozzyl_app','ozzyl_g16_bill_poster','MEMBER')
     -- Pin the complete stored bodies of both trusted writers after PG247.
     -- Marker substrings alone are not proof: comments/dead branches can retain them.
     OR (SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex')
         FROM pg_catalog.pg_proc p WHERE p.oid=v_partial_writer_oid)
        IS DISTINCT FROM 'ff7b8b5be8a2b88853d3b97ed4bc755138b649a1504a7eeb69122d2384b2f79f'
     OR (SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex')
         FROM pg_catalog.pg_proc p WHERE p.oid=v_warranty_writer_oid)
        IS DISTINCT FROM '0fd01078ea73e3b58c2f8765e124df2087d33606e046d1fa21bb15d4202c3ed5'
     OR position('g16_warranty_exchange_lock_sources' IN pg_catalog.pg_get_functiondef(v_warranty_writer_oid))=0
     OR position('g16_apply_original_partial_return' IN pg_catalog.pg_get_functiondef(v_warranty_writer_oid))=0
     OR position('G16_WARRANTY_ORIGINAL_RETURN_UNPROVEN' IN pg_catalog.pg_get_functiondef(v_warranty_writer_oid))=0
     OR EXISTS(
       SELECT 1 FROM pg_catalog.pg_proc p
       WHERE p.oid IN(v_partial_writer_oid,v_warranty_writer_oid)
         AND (
           p.prosecdef IS DISTINCT FROM true
           OR p.proowner IS DISTINCT FROM 'ozzyl_g16_bill_poster'::regrole::oid
           OR NOT pg_catalog.has_function_privilege('ozzyl_app',p.oid,'EXECUTE')
           OR NOT (COALESCE(p.proconfig,'{}'::text[]) @> ARRAY['search_path=pg_catalog, public']::text[])
         )
     )
  THEN
    RAISE EXCEPTION 'A00_PG248_TRUSTED_WRITER_ALLOWLIST_PREFLIGHT_MISMATCH';
  END IF;

  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'A00_PG248_SERIAL_CUSTODY_FUNCTION_MISSING';
  END IF;

  SELECT pg_get_functiondef(p.oid),p.proowner,p.proacl,p.proconfig,p.prosecdef
    INTO v_def,v_owner,v_acl,v_config,v_secdef
  FROM pg_catalog.pg_proc p
  WHERE p.oid=v_oid AND p.prorettype='trigger'::regtype
    AND p.pronargs=0 AND p.prolang=(SELECT l.oid FROM pg_catalog.pg_language l WHERE l.lanname='plpgsql');

  IF NOT FOUND OR v_secdef IS DISTINCT FROM false
     OR position('G16_SERIAL_ORIGINAL_TRANSACTION_REQUIRED' IN v_def)=0
     OR position('electronics_serial_partial_return_units q' IN v_def)=0
     OR position('v_xid' IN v_def)=0
     OR position('current_user=''ozzyl_g16_bill_poster''' IN v_def)=0
     OR position('A00_PG248_TRUSTED_PARTIAL_RETURN_CALL_REQUIRED' IN v_def)>0
  THEN
    RAISE EXCEPTION 'A00_PG248_SERIAL_CUSTODY_PREFLIGHT_MISMATCH';
  END IF;

  IF length(v_def)-length(replace(v_def,v_needle,''))<>length(v_needle) THEN
    RAISE EXCEPTION 'A00_PG248_SERIAL_CUSTODY_EXACT_REPLACEMENT_MISMATCH';
  END IF;

  v_new:=replace(v_def,v_needle,v_replacement);
  EXECUTE v_new;

  SELECT p.proowner,p.proacl,p.proconfig,p.prosecdef,pg_get_functiondef(p.oid)
    INTO v_after_owner,v_after_acl,v_after_config,v_after_secdef,v_def
  FROM pg_catalog.pg_proc p
  WHERE p.oid=v_oid;

  IF v_after_owner IS DISTINCT FROM v_owner
     OR v_after_acl IS DISTINCT FROM v_acl
     OR v_after_config IS DISTINCT FROM v_config
     OR v_after_secdef IS DISTINCT FROM v_secdef
     OR position('A00_PG248_TRUSTED_PARTIAL_RETURN_CALL_REQUIRED' IN v_def)=0
  THEN
    RAISE EXCEPTION 'A00_PG248_SERIAL_CUSTODY_POSTFLIGHT_MISMATCH';
  END IF;

  RAISE NOTICE 'A00_PG248_TRUSTED_PARTIAL_RETURN_CALL_GUARD_APPLIED_PASS';
END
$a00_pg248$;
