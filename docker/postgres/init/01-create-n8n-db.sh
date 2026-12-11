#!/bin/sh
# ينشئ قاعدة بيانات n8n الداخلية إن لم تكن موجودة (يُنفَّذ مرة واحدة عند إنشاء الحجم الأول).
set -e

N8N_DB="${N8N_DB_NAME:-n8n}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  SELECT 'CREATE DATABASE "${N8N_DB}"'
  WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '${N8N_DB}')\gexec
EOSQL

echo "n8n database '${N8N_DB}' is ready."
