-- 064: preserve SELECT ... FOR SHARE/UPDATE compatibility without giving
-- generic POS SQL any membership authority over role or activity.
-- PostgreSQL row-lock SELECT needs an UPDATE privilege on at least one column;
-- 062 correctly revoked UPDATE(active,invite_revoked_at), exposing that
-- older POS/finance lock reads relied on a mutable membership column grant.
ALTER TABLE public.memberships
  ADD COLUMN auth_lock_anchor SMALLINT NOT NULL DEFAULT 0
  CONSTRAINT memberships_auth_lock_anchor_zero CHECK(auth_lock_anchor=0);

-- This column is inert and constrained to zero. No identity policy reads it.
GRANT UPDATE(auth_lock_anchor) ON public.memberships TO ozzyl_app;

DO $membership_064$
BEGIN
  IF NOT has_column_privilege('ozzyl_app','public.memberships',
        'auth_lock_anchor','UPDATE')
    OR has_column_privilege('ozzyl_app','public.memberships','active','UPDATE')
    OR has_column_privilege('ozzyl_app','public.memberships','role','UPDATE')
    OR has_column_privilege('ozzyl_app','public.memberships','invite_revoked_at','UPDATE')
    OR has_any_column_privilege('ozzyl_app','public.memberships','INSERT')
  THEN
    RAISE EXCEPTION '064_MEMBERSHIP_LOCK_PRIVILEGE_UNSAFE'
      USING ERRCODE='42501';
  END IF;
END $membership_064$;
