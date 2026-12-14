FROM ozzyl-billing:gl05af-partial-document-cost-20261214
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/ /app/dist/sql/
ARG SOURCE_SHA
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" org.ozzyl.gl05ag.tracked-readback="true"
USER node
