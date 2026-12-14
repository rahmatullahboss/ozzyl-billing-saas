FROM ozzyl-billing:rest07-recipe-preview-20261214
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
ARG SOURCE_SHA
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" org.ozzyl.rest08.kot-recipe-evidence="true"
USER node
