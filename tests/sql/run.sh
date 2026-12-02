#!/usr/bin/env bash
# Runs the database tests against a local PostgreSQL (default: socket /tmp/pg, port 54322).
set -euo pipefail
cd "$(dirname "$0")/../.."
P="psql ${PGARGS:--h /tmp/pg -p 54322 -U postgres} -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists bm_test" -c "create database bm_test" >/dev/null
$P -d bm_test -c "create extension if not exists pgcrypto" -f tests/sql/supabase_stub.sql \
  -f supabase/migrations/0001_schema.sql -f supabase/migrations/0002_sample_data.sql \
  -f supabase/migrations/0003_reporting.sql -f supabase/migrations/0004_invoice_ops.sql >/dev/null 2>&1
$P -d bm_test -f tests/sql/test_financials.sql 2>&1 | grep -E "pass:|FAIL|ERROR|PASSED" | sed 's/.*NOTICE:  //'
