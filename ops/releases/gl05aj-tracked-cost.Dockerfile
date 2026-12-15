FROM ozzyl-billing:gl05ai-partial-document-money-20261214
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
ARG SOURCE_SHA
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" org.ozzyl.gl05aj.tracked-cost-source="true"
USER node
