# GL05BD: Owner read-only Supplier Return carrying-cost evidence. No GL writer.
FROM ozzyl-billing:gl05bc-grn-ap-recorded-adjustments-20261209
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/295_gl_grn_ap_supplier_return_carrying_cost_readonly.sql /app/dist/sql/295_gl_grn_ap_supplier_return_carrying_cost_readonly.sql
LABEL org.opencontainers.image.revision="c4e51332510e527f590e69e97a66d2f35bd4f188" \
      org.ozzyl.gl05bd.return-cost-readonly="true"
USER node
