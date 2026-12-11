# GL05BN: authenticated Owner read-only supplier AP receipt selection.
# No SQL schema change, independent bank proof, journal posting or finance DML grant.
FROM ozzyl-billing:gl05bk-owner-mapping-readiness-20261210
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
ARG SOURCE_SHA=unspecified
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" \
 org.ozzyl.gl05bn.receipt-picker="true" \
 org.ozzyl.gl05bn.financial-posting="false"
USER node
