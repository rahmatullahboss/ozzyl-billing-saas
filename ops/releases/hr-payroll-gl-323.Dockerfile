FROM ozzyl-billing:biz01-business-workspaces-20261213
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/ /app/dist/sql/
ARG SOURCE_SHA=unspecified
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" org.ozzyl.hr.gl323="true"
USER node
