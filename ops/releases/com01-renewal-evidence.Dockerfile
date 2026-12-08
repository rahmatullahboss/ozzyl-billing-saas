# Source-based read-only COM01 renewal evidence over the exact healthy Production image.
FROM ozzyl-billing:com01-owner-lifecycle-20261208
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/290_platform_plan_renewal_evidence_readonly.sql /app/dist/sql/290_platform_plan_renewal_evidence_readonly.sql
ARG RELEASE_REVISION
LABEL org.opencontainers.image.revision=${RELEASE_REVISION} org.ozzyl.com01.renewal-evidence-readonly=true org.ozzyl.com01.lifecycle-readonly=true org.ozzyl.gl05az.readonly=true org.ozzyl.inventory.g07-build=true org.ozzyl.inventory.g08-build=true org.ozzyl.off01.g15-draft=true
USER node
