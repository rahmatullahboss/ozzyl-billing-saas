# COM01 exact source over healthy GL05AZ read-only Finance image.
FROM ozzyl-billing:gl05az-owner-ap-journal-readback-20261208
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/289_shop_owner_subscription_lifecycle_readonly.sql /app/dist/sql/289_shop_owner_subscription_lifecycle_readonly.sql
ARG RELEASE_REVISION
LABEL org.opencontainers.image.revision=${RELEASE_REVISION} org.ozzyl.com01.lifecycle-readonly=true org.ozzyl.gl05az.readonly=true org.ozzyl.inventory.g07-build=true org.ozzyl.inventory.g08-build=true org.ozzyl.off01.g15-draft=true
USER node
