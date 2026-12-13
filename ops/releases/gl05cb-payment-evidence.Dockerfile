# GL05CB — pinned live GL05BX + exact GL05BZ method evidence only.
# No SQL, finance DML or application ledger write grants.
FROM ozzyl-billing:gl05bx-ap-full-cohort-20261212
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
ARG SOURCE_SHA=unspecified
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" \
 org.ozzyl.gl05cb.payment-evidence="true" \
 org.ozzyl.gl05cb.financial-posting="false"
USER node
