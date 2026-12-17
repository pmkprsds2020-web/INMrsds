#!/usr/bin/env bash
# Membangun DB uji kosong (Postgres lokal + stub skema auth), menjalankan migrasi+seed, lalu rls_test.sql.
# Pemakaian: PGHOST=… PGPORT=… PGUSER=… scripts/imut-unit/qa/run_db_tests.sh  (butuh /tmp/pgt/stub.sql: schema auth + role authenticated)
set -e; cd "$(dirname "$0")/../../.."
psql -q -d postgres -c "drop database if exists t" -c "create database t"
psql -q -d t -f /tmp/pgt/stub.sql 2>&1 | grep -v "already exists" || true
psql -q -d t -c "create publication supabase_realtime" 2>/dev/null || true
for f in supabase/migration.sql supabase/migration_imut_unit.sql supabase/migration_imut_unit.sql supabase/seed_imut_unit.sql; do
  psql -q -d t -v ON_ERROR_STOP=1 -f $f 2>&1 | grep -E "ERROR|FATAL" || true; done
psql -q -d t -f scripts/imut-unit/qa/rls_test.sql 2>&1 | grep -E "PASS|FAIL|pass|ERROR|verifikasi" | cut -c1-220
