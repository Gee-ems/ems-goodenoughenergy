#!/bin/sh
set -e

# Domain and email configuration
DOMAIN="storedge.goodenough.energy"
CERT_DIR="/etc/letsencrypt/live/$DOMAIN"

echo "[Entrypoint] Checking SSL certificate status for $DOMAIN..."

# If fullchain.pem or privkey.pem does not exist, create self-signed dummy certs
# so nginx can start successfully on port 443 while waiting for real certbot certificates.
if [ ! -f "$CERT_DIR/fullchain.pem" ] || [ ! -f "$CERT_DIR/privkey.pem" ]; then
    echo "[Entrypoint] SSL certificates not found. Generating temporary dummy self-signed certificate..."
    mkdir -p "$CERT_DIR"
    openssl req -x509 -nodes -newkey rsa:2048 -days 1 \
        -keyout "$CERT_DIR/privkey.pem" \
        -out "$CERT_DIR/fullchain.pem" \
        -subj "/CN=localhost" 2>/dev/null || true
    echo "[Entrypoint] Temporary certificate created."
fi

# Execute the CMD (default: nginx -g "daemon off;")
exec "$@"
