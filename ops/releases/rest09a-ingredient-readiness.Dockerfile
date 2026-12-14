FROM ozzyl-billing:biz01-signup-focus-20261214
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
ARG SOURCE_SHA
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" org.ozzyl.rest09a.ingredient-readiness="true"
USER node
