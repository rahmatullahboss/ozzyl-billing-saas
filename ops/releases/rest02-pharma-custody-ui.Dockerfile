FROM ozzyl-billing:hr-payroll-gl-323-20261213
USER root
COPY --chown=node:node dist/web/ /app/dist/web/
ARG SOURCE_SHA
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" org.ozzyl.rest02.ui="true"
USER node
