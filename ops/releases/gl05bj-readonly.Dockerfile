# GL05BJ: Owner-only Supplier AP/GL source-to-journal reconciliation readback.
FROM ozzyl-billing:gl05bi-private-ap-engines-20261210
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/300_gl_supplier_ap_source_to_journal_reconcile_readonly.sql /app/dist/sql/300_gl_supplier_ap_source_to_journal_reconcile_readonly.sql
ARG SOURCE_SHA=unspecified
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" \
 org.ozzyl.gl05bj.supplier-ap-reconcile-readonly="true" \
 org.ozzyl.gl05bj.financial-posting="false"
USER node
