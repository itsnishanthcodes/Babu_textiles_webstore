/**
 * Stops a test script from writing to a hosted database by accident.
 *
 * The verify_phase*.js scripts create orders, customers and admin accounts through the API and the
 * database named in backend/.env. They run only when that database is on this computer, or when
 * ALLOW_REMOTE_DB=yes is set on purpose (for example for a throwaway staging database).
 */
const fs = require('fs');
const path = require('path');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function readEnvFiles() {
  const files = [
    path.join(__dirname, '../.env'),
    path.join(__dirname, '../../.env'),
    path.join(process.cwd(), '.env'),
    path.join(process.cwd(), 'backend/.env'),
  ];
  const values = [];
  for (const file of new Set(files)) {
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*(DATABASE_URL|DATABASE_DIRECT_URL|SUPABASE_URL)\s*=\s*(.+?)\s*$/);
      if (match) values.push(match[2].replace(/^["']|["']$/g, ''));
    }
  }
  return values;
}

/** Host of a postgres:// address; passwords may contain any character, so use the last "@". */
function databaseHost(url) {
  if (!/^postgres(ql)?:\/\//.test(url)) return null;
  const afterAuth = url.slice(url.lastIndexOf('@') + 1).replace(/^postgres(ql)?:\/\//, '');
  return afterAuth.replace(/[/?].*$/, '').replace(/:\d+$/, '').toLowerCase();
}

function remoteHosts(urls) {
  return [...new Set(urls.map(databaseHost).filter((host) => host !== null && !LOCAL_HOSTS.has(host)))];
}

module.exports = { databaseHost, remoteHosts };

if (process.env.ALLOW_REMOTE_DB !== 'yes') {
  const { DATABASE_URL = '', DATABASE_DIRECT_URL = '', SUPABASE_URL = '' } = process.env;
  if (remoteHosts([...readEnvFiles(), DATABASE_URL, DATABASE_DIRECT_URL, SUPABASE_URL]).length > 0) {
    console.error(
      'Stopped: the configured database is not on this computer, and this script writes test data.\n' +
        'Point backend/.env at a local database, or set ALLOW_REMOTE_DB=yes if this database is disposable.',
    );
    process.exit(1);
  }
}
