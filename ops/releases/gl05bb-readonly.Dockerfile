# GL05BB — Owner-only independent journal receipt digest, no financial writer.
# Exact Production GL05BA image parent with all COM01 and old GL retention.
FROM ozzyl-billing:gl05ba-original-grn-source-digest-20261208
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/292_gl_recompute_grn_ap_journal_receipt_readonly.sql /app/dist/sql/292_gl_recompute_grn_ap_journal_receipt_readonly.sql
LABEL org.opencontainers.image.revision="159948ebb2f5eb4458f62eaf2d34df83f50f3df7" \
      org.ozzyl.gl05bb.journal-receipt-readonly="true"
USER node
