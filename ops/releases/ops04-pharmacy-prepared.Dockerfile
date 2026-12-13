# OPS04: exact Main build on the currently healthy/approved Web runtime parent.
# Intentionally no Pharmacy activation or new runtime dependency.
FROM ozzyl-billing:gl05br-owner-ap-readiness-20261211
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/ /app/dist/sql/
ARG SOURCE_SHA=unspecified
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" \
      org.ozzyl.ops04.pharmacy-prepared="true" \
      org.ozzyl.ops04.pharmacy-activated="false"
USER node
