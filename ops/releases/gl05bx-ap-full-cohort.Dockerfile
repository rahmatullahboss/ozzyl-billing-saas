# GL05BX — pinned live GL05BU + exact GL05BW 10k cohort aggregate only.
# No SQL, finance DML or application ledger write grants.
FROM ozzyl-billing:gl05bu-ap-source-integrity-20261212
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
ARG SOURCE_SHA=unspecified
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" \
 org.ozzyl.gl05bx.aggregate-census="true" \
 org.ozzyl.gl05bx.financial-posting="false"
USER node
