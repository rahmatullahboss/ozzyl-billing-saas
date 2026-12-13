FROM ozzyl-billing:hr-payroll-expense-321-20261213
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/ /app/dist/sql/
ARG SOURCE_SHA=unspecified
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" org.ozzyl.biz01.dynamic-workspaces="true"
USER node
