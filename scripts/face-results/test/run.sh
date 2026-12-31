#!/usr/bin/env bash
# No public port or live account. Only the new temporary DB shares loopback
# with the Node test process and PostgREST.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
test "$(docker context show)" = default
test "$(docker context inspect default --format '{{.Endpoints.docker.Host}}')" = unix:///var/run/docker.sock
test -z "${DOCKER_HOST:-}${DOCKER_CONTEXT:-}"
released="$HOME/.local/state/moony95-ctx_ea01c0d73795"
schema="$HOME/.local/state/moony90-ctx_ce5c1c5503d1"
dom="$HOME/workspace/moony01.github.io/scripts/moony48/test/dom/node_modules"
tmp=$(mktemp -d)
mkdir -p "$tmp/node_modules"
db= api= review=
cleanup(){
  if [[ -n "$api" ]]; then docker rm -f "$api" >/dev/null; fi
  if [[ -n "$db" ]]; then docker rm -f "$db" >/dev/null; fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
case ${1:-core} in
  core|schema) expected=26 ;;
  integrated) expected=38 ;;
  *) echo 'Usage: run.sh [core|schema|integrated]' >&2; exit 2 ;;
esac
if [[ ${1:-} == integrated || ${1:-} == schema ]]; then
  review="$HOME/.local/state/sgt95-task_3a9d317f78dd/review"
  (cd "$review"; sha256sum --quiet -c ../review.sha256)
fi
if [[ ${1:-} == integrated ]]; then
  home="${HOME_SITE:-../../_site}"
  cmp ../../static/js/moony-auth.js "$home/static/js/moony-auth.js"
  cmp ../../static/js/moony-face-results.js "$home/static/js/moony-face-results.js"
  cp "$home/login/index.html" "$tmp/login.html"
  for app in kpopface sanggyeonrye-test; do
    if [[ $app == kpopface ]]; then
      site="${KPOP_SITE:-$HOME/workspace/.worktrees/kpopface/face-results-release-kpop-161/_site}"
    else
      site="${SGT_SITE:-$HOME/workspace/.worktrees/sanggyeonrye-test/face-results-release-sgt-161/_site}"
    fi
    mkdir -p "$tmp/$app"
    cp "$site/index.html" "$site/static/js/app.js" "$site/static/css/main.css" "$tmp/$app/"
    if [[ $app == kpopface ]]; then
      cp "$site/fr/index.html" "$tmp/$app/fr.html"
      cp "$site/static/js/"{moony-studio-header,result-security,face-results}.js "$tmp/$app/"
    else
      cp "$home/static/js/moony-studio-header.js" "$tmp/$app/"
      cp "$site/static/js/"{comment,result-save}.js "$tmp/$app/"
    fi
  done
  (cd "$tmp"; sha256sum login.html kpopface/* sanggyeonrye-test/*)
fi
(cd "$schema" && sha256sum -c --quiet <<'HASHES'
9ffbff58a1b62bb1038a3e185817994fd1cfee6097734dab8fdfc6bb2754780d  install.sql
c9dbcc7d36888d15dce9f015a030dac9bfd4d20df60d634e211a9e1d951680df  bridge.sql
b865fc75df82a040ad2c5f399deba345892878b6af37ea621d9758830eb0771b  lock.sql
HASHES
)
(cd "$released" && echo "d980ab188b7853ddae03dc7aeb598f9f64245aa6bdedf55fb1c774317eaff0ab  issuer.mjs" | sha256sum -c --quiet)
cp "$released/issuer.mjs" test/*.mjs ../../static/js/moony-auth.js "$tmp/"
cp "$released/out/edge.js" "$tmp/previous.mjs"
echo "594285e9c2e1aab2fbebd0111ee702d6c316937364d12c2fffb778e68c875395  $tmp/previous.mjs" | sha256sum -c --quiet
node build.mjs "$tmp/service"
(
  cd "$tmp"
  ln -s "$(realpath "$released/node_modules")" service/node_modules
  export WRANGLER_SEND_METRICS=false WRANGLER_LOG_PATH="$tmp/wrangler.log"
  test "$(wrangler --version)" = 4.111.0
  wrangler deploy --dry-run --outdir=out --name moony01-auth --compatibility-date=2026-07-17 --compatibility-flags=nodejs_compat --no-bundle=false service/edge.mjs >/dev/null
  cp out/edge.js edge.mjs
  unlink service/node_modules
  sha256sum edge.mjs
)
cp ../../static/js/moony-face-results.js "$tmp/"
(cd "$tmp"; sha256sum moony-*.js service/*.mjs service/profile.js)
sha256sum migration.sql worker.patch test/results.test.mjs
base=(docker run --pull never --read-only --cap-drop ALL --security-opt no-new-privileges --log-driver=none --ulimit core=0:0)
db=$("${base[@]}" -d --network none --label sgt.qa.disposable=161-db --tmpfs /tmp:rw,nosuid,nodev,mode=1777 --user postgres --entrypoint bash \
  sha256:b3bfedb107413abb3b8cb0d0874b0414a1dceb3d55bc0c778de6ad22d1f7dc86 -ec '
    export LC_ALL=C
    mkdir -m 700 /tmp/pg
    initdb -D /tmp/pg/db --auth=trust --username=postgres --encoding=UTF8 --no-sync >/dev/null
    exec postgres -D /tmp/pg/db -c listen_addresses=127.0.0.1 -k /tmp/pg -c log_min_error_statement=panic
  ')
for ((t=0;t<60;t++)); do
 if docker exec "$db" pg_isready -q -h /tmp/pg; then break; fi
 sleep .2
done
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$db")" = none
psql_local(){ docker exec -i "$db" psql -XqAt -h /tmp/pg -U postgres -v ON_ERROR_STOP=1 -f -; }
if [[ -n ${review:-} ]]; then
  (cd "$review/tests/member84"; sed 's/84-db/161-db/g;s|/tmp/sgt-test|/tmp/pg|g' isolated.py | python3 -u - "$db" init)
  echo "insert into moony84_private.bridges(scope,digest) values ('live',sha256('isolated')),('qa',sha256('unused'));" | psql_local
  grep -E '^(CREATE TABLE auth.identities|INSERT INTO )' test/fixture.sql | psql_local
else
  psql_local <test/fixture.sql
fi
psql_local <"$schema/install.sql"
sed "s/__BRIDGE_HASH__/$(printf '%043d' 0 | sha256sum | cut -c1-64)/" "$schema/bridge.sql" | psql_local
psql_local <"$schema/lock.sql"
if [[ -n ${review:-} ]]; then
  for stage in install cutover member; do
    psql_local <"$review/db_schema/member95/$stage.sql"
  done
  echo "insert into moony84_private.comments(scope,app,id,nickname,content,owner_id) values ('qa','sgt',9999,'fixture','synthetic owned comment',md5('fixture')::uuid);" | psql_local
  before=$(psql_local <test/comments.sql)
  echo "comments before (including owner and routes)"
  echo "$before"
  signature=$(psql_local <test/schema.sql)
  echo "90/95 schema $signature"
  test "$signature" = '965953d8e27e16a9ea38d4f0d1400435|0c86c4673c23b8f7de1f3669f5c7c15a|a181b1bc36444069c74dfcbce44a6bc8'
fi
sed 's/^COMMIT;$/ROLLBACK;/' migration.sql | psql_local
test "$(echo "select to_regclass('home89.face_results') is null and to_regclass('home89.face_receipts') is null" | psql_local)" = t
test "$(echo "select to_regprocedure('public.moony121_face(text,text,text,jsonb,text)') is null and not has_table_privilege('home89_owner','home89.gateway_secret','SELECT')" | psql_local)" = t
psql_local <migration.sql
echo 'PASS rollback removed both tables, RPC and grant; migration retry succeeded'
api=$("${base[@]}" -d --network "container:$db" \
  -e PGRST_DB_URI=postgresql://authenticator@127.0.0.1/postgres -e PGRST_DB_ANON_ROLE=anon \
  -e PGRST_DB_SCHEMAS=public -e PGRST_SERVER_HOST=127.0.0.1  \
  sha256:b574528fe109c8343c1247155734d03df8c34b462f342dca0ccc20244fc36ef9)
for ((t=0;t<50;t++)); do
 if docker exec "$db" curl -fs -o /dev/null http://127.0.0.1:3000/; then break; fi
 sleep .2
done
mkdir "$tmp/observations"
sandbox=(-v "$tmp/observations:/observations:rw" --network "container:$db" --user "$(id -u):$(id -g)" \
  -w /candidate -v "$tmp:/candidate:ro" -v "$(realpath "$released/node_modules"):/candidate/node_modules:ro" \
  -v "$dom:/dom/node_modules:ro" -v "$(command -v node):/usr/local/bin/node:ro"  \
  sha256:8f693eaa7e0a8e71560c9a82b55fd54c2ae920a2ba5d2cde28bac7d1c01c9ba5)
"${base[@]}" --rm "${sandbox[@]}" \
  node --test --test-concurrency=1 --test-reporter=tap results.test.mjs 2>&1 |
  awk -v expected="$expected" '/^(ok |not ok |# (EVIDENCE|tests|pass|fail|cancelled|skipped|todo|duration_ms))/{print}
 /^(not ok |# (fail|cancelled|skipped|todo) [^0])/{bad++}
 /^ok /{ok++}
 /candidate\/.*:[0-9]+/ {if(match($0,/candidate\/[a-z./-]+:[0-9:]+/))print substr($0,RSTART,RLENGTH)}
 /ERR_|Error:|Error\047/{if(match($0,/([a-zA-Z]+Error|ERR_[A-Z_]+)/))print substr($0,RSTART,RLENGTH)}
 END {if(ok!=expected||bad) exit 1}'
if [[ -n ${review:-} ]]; then
  after=$(psql_local <test/comments.sql)
  echo "comments after (including owner and routes)"
  echo "$after"
  test "$before" = "$after"
  test "$(psql_local <test/schema.sql)" = "$signature"
  echo 'PASS existing schema, legacy comments, member comments, ownership and routes unchanged'
fi
if [[ -n ${EVIDENCE_DIR:-} ]]; then
  # Export only to a fresh directory, after all tests and comparisons pass.
  mkdir -- "$EVIDENCE_DIR"
  cp "$tmp/edge.mjs" "$tmp/service/profile.js" migration.sql "$tmp/observations/"*.html "$EVIDENCE_DIR/"
fi
