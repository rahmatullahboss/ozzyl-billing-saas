# COM01: latest-activation read-only projection, SQL298.
FROM ozzyl-billing:com01-owner-package-evidence-20261209
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/298_owner_subscription_latest_activation_evidence_readonly.sql /app/dist/sql/298_owner_subscription_latest_activation_evidence_readonly.sql
LABEL org.opencontainers.image.revision="540324b22f2abc37df4b5cf0333cfe1a0bbb73c2" \
 org.ozzyl.com01.latest-activation-evidence-readonly="true"
USER node
