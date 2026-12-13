-- OPS-04: distinguish the licensed BDMedData reference snapshot from HMS/DGDA.
-- No data import, new writer privilege, price publication or dispensing activation.
ALTER TABLE public.medicine_reference_catalog
  DROP CONSTRAINT medicine_reference_catalog_source_check,
  ADD CONSTRAINT medicine_reference_catalog_source_check
    CHECK (source IN ('HMS','DGDA','MEDEX','BDMEDDATA')),
  ADD COLUMN source_dataset_version integer,
  ADD COLUMN source_dataset_sha256 text,
  ADD COLUMN source_dataset_row integer,
  ADD CONSTRAINT medicine_reference_bdmeddata_identity_check CHECK (
    (source = 'BDMEDDATA'
      AND source_key ~ '^identity-sha256:[0-9a-f]{64}$'
      AND source_dataset_version IS NOT NULL AND source_dataset_version > 0
      AND source_dataset_sha256 IS NOT NULL AND source_dataset_sha256 ~ '^[0-9a-f]{64}$'
      AND source_dataset_row IS NOT NULL AND source_dataset_row > 0
      AND registration_no IS NULL AND pack_size IS NULL AND mrp_minor IS NULL
      AND source_verified = false)
    OR
    (source <> 'BDMEDDATA'
      AND source_dataset_version IS NULL AND source_dataset_sha256 IS NULL AND source_dataset_row IS NULL)
  );
CREATE UNIQUE INDEX medicine_reference_bdmeddata_source_row
  ON public.medicine_reference_catalog(source_dataset_version,source_dataset_sha256,source_dataset_row)
  WHERE source = 'BDMEDDATA';
COMMENT ON COLUMN public.medicine_reference_catalog.source_dataset_sha256 IS
  'SHA-256 of the exact licensed dataset member; not proof of DGDA registration.';
