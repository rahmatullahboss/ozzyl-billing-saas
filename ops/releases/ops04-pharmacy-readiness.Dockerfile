# Exact Main app-only release: retained OPS04 base SQL and all inherited labels/runtime.
FROM ozzyl-billing:ops04-pharmacy-prepared-20261212
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
ARG SOURCE_SHA=unspecified
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" \
 org.ozzyl.ops04.pharmacy-readiness="true" \
 org.ozzyl.ops04.pharmacy-activated="false"
USER node
