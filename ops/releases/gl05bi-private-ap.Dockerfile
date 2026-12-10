# GL05BI: private Supplier AP source-specific DB engines and guarded mapping UI.
# Parent is the independently verified SQL298 production image.
FROM ozzyl-billing:com01-latest-activation-evidence-20261210
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/299_gl_supplier_ap_private_cash_return_refund_engines.sql /app/dist/sql/299_gl_supplier_ap_private_cash_return_refund_engines.sql
ARG SOURCE_SHA=unspecified
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" \
 org.ozzyl.gl05bi.private-ap-engine="true" \
 org.ozzyl.gl05bi.app-journal-posting="false"
USER node
