FROM ozzyl-billing:hr-payroll-completion-325-20261213
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node sql/ /app/dist/sql/
ARG SOURCE_SHA
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" org.ozzyl.rest04.tx-setting-fence="true"
USER node
