# Postgres with pgBackRest (AD §12.6, ADR-18). archive_command runs inside the Postgres container,
# so the tool lives in the same image as the server. Built on the server by infra/ansible
# (`docker build -t skipa-postgres:<tag> /srv/skipa/pgbackrest`); compose never pulls it.
# pgBackRest comes from the PGDG apt repository the official image already trusts; ca-certificates
# lets it verify R2's TLS certificate.
FROM postgres:18.7
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates pgbackrest \
 && rm -rf /var/lib/apt/lists/* \
 && install -d -o postgres -g postgres -m 0750 /var/lib/pgbackrest /var/spool/pgbackrest \
 && install -d -o postgres -g postgres -m 0755 /tmp/pgbackrest
COPY pgbackrest.conf /etc/pgbackrest/pgbackrest.conf

# Run as postgres, not root (Trivy DS-0002). The entrypoint then skips its chown step, which the
# data and backup volumes do not need: both take their ownership from the image (postgres).
USER postgres
