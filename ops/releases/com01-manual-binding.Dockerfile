# COM01 original-source immutable binding on healthy GL05BB Production base.
FROM ozzyl-billing:gl05bb-journal-receipt-digest-20261208
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/293_platform_subscription_manual_receipt_binding.sql /app/dist/sql/293_platform_subscription_manual_receipt_binding.sql
ARG RELEASE_REVISION
LABEL org.opencontainers.image.revision=${RELEASE_REVISION} org.ozzyl.com01.manual-receipt-binding-default-off=true org.ozzyl.gl05bb.readonly=true org.ozzyl.inventory.g07-build=true org.ozzyl.inventory.g08-build=true org.ozzyl.off01.g15-draft=true
USER node
