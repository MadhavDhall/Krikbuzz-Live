#!/bin/sh
set -eu

if [ "$#" -ne 1 ] || ! node -e "process.exit(require('node:net').isIP(process.argv[1]) === 4 ? 0 : 1)" "$1"; then
  echo "Usage: sh scripts/setup-local-https.sh <Mac-LAN-IPv4-address>" >&2
  exit 1
fi

ip=$1
directory="$HOME/.krikbuzz-live-local-https"
umask 077
mkdir -p "$directory"
chmod 700 "$directory"
tmp=$(mktemp -d "$directory/setup.XXXXXXXX")
trap 'rm -f "$tmp/ca.cnf" "$tmp/ca-key.pem" "$tmp/ca-cert.pem" "$tmp/server.cnf" "$tmp/server-key.pem" "$tmp/server.csr" "$tmp/server-cert.pem"; rmdir "$tmp"' EXIT HUP INT TERM

if [ -f "$directory/ca-key.pem" ] && [ -f "$directory/ca-cert.pem" ]; then
  echo "Reusing the existing local CA."
elif [ -e "$directory/ca-key.pem" ] || [ -e "$directory/ca-cert.pem" ]; then
  echo "Local CA is incomplete; fix or remove the incomplete CA files before continuing." >&2
  exit 1
else
  cat > "$tmp/ca.cnf" <<'EOF'
[req]
distinguished_name = dn
x509_extensions = ca_ext
prompt = no
[dn]
CN = Krikbuzz Live Local Development CA
[ca_ext]
basicConstraints = critical,CA:TRUE,pathlen:0
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
EOF
  openssl req -x509 -newkey rsa:3072 -nodes -days 730 -sha256 \
    -keyout "$tmp/ca-key.pem" -out "$tmp/ca-cert.pem" -config "$tmp/ca.cnf" 2>/dev/null
  mv "$tmp/ca-key.pem" "$directory/ca-key.pem"
  mv "$tmp/ca-cert.pem" "$directory/ca-cert.pem"
fi

cat > "$tmp/server.cnf" <<EOF
[req]
distinguished_name = dn
prompt = no
[dn]
CN = Krikbuzz Live Local Development
[server_ext]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = IP:$ip,IP:127.0.0.1,DNS:localhost
EOF
openssl req -new -newkey rsa:2048 -nodes -sha256 \
  -keyout "$tmp/server-key.pem" -out "$tmp/server.csr" -config "$tmp/server.cnf" 2>/dev/null
openssl x509 -req -in "$tmp/server.csr" -CA "$directory/ca-cert.pem" \
  -CAkey "$directory/ca-key.pem" -CAcreateserial -out "$tmp/server-cert.pem" \
  -days 90 -sha256 -extfile "$tmp/server.cnf" -extensions server_ext 2>/dev/null
mv "$tmp/server-key.pem" "$directory/server-key.pem"
mv "$tmp/server-cert.pem" "$directory/server-cert.pem"
echo "Local HTTPS certificate created for $ip."
echo "Transfer only $directory/ca-cert.pem to your phone. Never share the private keys."
