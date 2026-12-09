# COM01 owner-only read-only package source evidence, no money or entitlement grant.
FROM ozzyl-billing:com01-package-feature-policy-20261209
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/297_owner_subscription_package_evidence_readonly.sql /app/dist/sql/297_owner_subscription_package_evidence_readonly.sql
LABEL org.opencontainers.image.revision="8809c61f6655d56f419b4c136ef07339add9db7c" \
 org.ozzyl.com01.owner-package-evidence-readonly="true"
USER node
