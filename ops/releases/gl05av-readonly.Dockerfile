# GL05AV image-only overlay on current healthy COM02 source.
# NO SQL migrations, DB volume changes, npm install or runtime flags.
FROM ozzyl-billing:com02-public-intake-guard-20261208
LABEL org.opencontainers.image.revision="487b2cb50a51168ab012fc48b91322aaf60f5913" \
      org.ozzyl.gl05av.readonly="true" \
      org.ozzyl.inventory.g07-build="true" \
      org.ozzyl.inventory.g08-build="true"
WORKDIR /app
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
