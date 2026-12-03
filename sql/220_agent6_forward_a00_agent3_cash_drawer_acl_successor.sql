-- A00 SECURITY REVIEW CANDIDATE / QA_ONLY / NOT_ADMITTED / NO PRODUCTION SQL.
-- Must follow the existing Agent 3 original CASH adjustment proposal.
-- The original 87 registered migrations and pinned 110 QA-only candidates stay untouched.
-- Source-first A00 review: this legacy name has no runtime caller and its
-- body references manual_adjustment_key, which is absent from the 110-candidate
-- schema. Prevent it from becoming a second callable drawer writer.
-- The canonical API already invokes g16_post_original_manual_drawer.
-- Align ownership with the original restricted shift writer, then fail closed.
ALTER FUNCTION public.g16_adjust_original_cash_drawer(
  uuid,uuid,uuid,text,text,bigint,text,text,text
) OWNER TO ozzyl_g16_shift_handover_writer;
REVOKE ALL ON FUNCTION public.g16_adjust_original_cash_drawer(
  uuid,uuid,uuid,text,text,bigint,text,text,text
) FROM PUBLIC, ozzyl_app;
