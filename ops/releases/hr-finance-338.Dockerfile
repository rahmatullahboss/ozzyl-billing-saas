FROM ozzyl-billing:rest06-kitchen-queue-20261213
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/ /app/dist/sql/
ARG SOURCE_SHA
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" org.ozzyl.hr.finance-338="true"
USER node
