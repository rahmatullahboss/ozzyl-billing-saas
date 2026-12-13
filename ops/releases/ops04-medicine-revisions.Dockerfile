FROM ozzyl-billing:ops04-primary-medicine-20261212
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/ /app/dist/sql/
ARG SOURCE_SHA=unspecified
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" \
 org.ozzyl.ops04.medicine-evidence-revisions="true"
USER node
