FROM ozzyl-billing:rest09a-ingredient-readiness-20261214
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
ARG SOURCE_SHA
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" org.ozzyl.gl05ai.document-money="true"
USER node
