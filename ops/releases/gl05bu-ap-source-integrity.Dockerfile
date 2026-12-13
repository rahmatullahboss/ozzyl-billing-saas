# GL05BU — pinned live OPS04 + exact GL05BT Owner AP source-integrity only.
# No SQL, finance DML or application ledger write grants.
FROM ozzyl-billing:ops04-pharmacy-readiness-20261212
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
ARG SOURCE_SHA=unspecified
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" \
 org.ozzyl.gl05bu.source-integrity="true" \
 org.ozzyl.gl05bu.financial-posting="false"
USER node
