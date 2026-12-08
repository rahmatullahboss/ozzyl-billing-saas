# CP79 read-only Commission diagnostics on exact healthy GL05AU + G15 Production base.
FROM ozzyl-billing:gl05au-owner-grn-ap-readonly-20261208
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
ARG RELEASE_REVISION
LABEL org.opencontainers.image.revision=${RELEASE_REVISION} org.ozzyl.com02.cp79.readonly=true org.ozzyl.gl05au.readonly=true org.ozzyl.off01.g15-shop-optin=true org.ozzyl.inventory.g07-build=true org.ozzyl.inventory.g08-build=true
USER node
