# OFF01: exact source over verified GL05AV production image. Financial sync unchanged.
FROM ozzyl-billing:gl05av-owner-ap-review-20261208
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/285_g15_shop_offline_draft_optin.sql /app/dist/sql/285_g15_shop_offline_draft_optin.sql
ARG RELEASE_REVISION
LABEL org.opencontainers.image.revision=${RELEASE_REVISION} org.ozzyl.off01.g15-shop-optin=true org.ozzyl.gl05av.readonly=true org.ozzyl.inventory.g07-build=true org.ozzyl.inventory.g08-build=true
USER node
