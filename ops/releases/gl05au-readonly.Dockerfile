# GL05AU read-only Owner source, parent is the currently deployed OFF01 image.
# Immutable SQL285, G15 opt-in, G07/G08 and previously live GL05AV stay.
FROM ozzyl-billing:off01-g15-shop-optin-20261208
USER root
LABEL org.opencontainers.image.revision="b2a40865c8b50ce938987a33aa6ec12bb8be2aee" \
      org.ozzyl.gl05au.readonly="true" \
      org.ozzyl.gl05av.readonly="true" \
      org.ozzyl.off01.g15-shop-optin="true" \
      org.ozzyl.inventory.g07-build="true" \
      org.ozzyl.inventory.g08-build="true"
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
USER node
