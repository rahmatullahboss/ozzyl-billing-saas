FROM ozzyl-billing:rest02-pharma-custody-ui-20261213
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
ARG SOURCE_SHA
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" org.ozzyl.rest03.setting-gate="true"
USER node
