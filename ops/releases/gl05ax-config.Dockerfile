# GL05AX: exact CP79 healthy production parent. No financial writer added.
FROM ozzyl-billing:com02-cp79-commission-audit-20261208
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/286_gl_supplier_ap_liability_mapping_config_only.sql /app/dist/sql/286_gl_supplier_ap_liability_mapping_config_only.sql
LABEL org.opencontainers.image.revision="1503e7693c62c6520d5ef11046ef5ee19ff68578" \
      org.ozzyl.gl05ax.config_only="true" \
      org.ozzyl.gl05au.readonly="true" \
      org.ozzyl.gl05av.readonly="true" \
      org.ozzyl.com02.cp79.readonly="true" \
      org.ozzyl.off01.g15-shop-optin="true" \
      org.ozzyl.inventory.g07-build="true" \
      org.ozzyl.inventory.g08-build="true"
USER node
