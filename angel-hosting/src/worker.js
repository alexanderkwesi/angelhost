// Deployment worker: builds frontends and starts backend runtimes concurrently for full-stack projects.
// Projects that are already built are published by publish.js and never reach this file.
const fs = require('fs'), path = require('path'), os = require('os'), net = require('net'), crypto = require('crypto');
const { spawn } = require('child_process');
const db = require('./db');
const publish = require('./publish');

const DOCKER = () => process.env.ANGEL_DOCKER_BIN || 'docker';
const NODE_IMAGE = process.env.ANGEL_NODE_IMAGE || 'node:22-bookworm-slim';
const PYTHON_IMAGE = process.env.ANGEL_PYTHON_IMAGE || 'python:3.12-slim';
const SQLITE = () => path.resolve(process.env.ANGEL_SQLITE_DIR || path.join(__dirname, '..', 'sqlite_databases'));
// Path of the SQLite folder as the Docker host sees it (differs when the API itself runs in a container).
const SQLITE_HOST = () => process.env.ANGEL_SQLITE_HOST_DIR || SQLITE();
const MINUTE = 60000;

// Runs docker, appending its output to the build log.
function docker(args, { log, timeout = 0, quiet = false } = {}) {
  return new Promise((ok, no) => {
    let out = '', err = '', done = false, timer = null;
    const child = spawn(DOCKER(), args, { windowsHide: true });
    const finish = e => { if (done) return; done = true; clearTimeout(timer); e ? no(e) : ok(out.trim()); };
    child.stdout.on('data', b => { out = (out + b).slice(-100000); if (log && !quiet) log(String(b)); });
    child.stderr.on('data', b => { err = (err + b).slice(-4000); if (log && !quiet) log(String(b)); });
    if (timeout) timer = setTimeout(() => { child.kill('SIGKILL'); finish(Error(`Timed out after ${timeout / MINUTE} minutes`)); }, timeout);
    child.on('error', e => finish(Error(e.code === 'ENOENT' ? 'Docker is not available on this server, so builds and backend apps cannot run.' : e.message)));
    child.on('close', code => finish(code === 0 ? null : Error(err.trim().split('\n').pop() || `docker ${args[0]} exited with code ${code}`)));
  });
}
const quietly = args => docker(args, { quiet: true }).catch(() => '');

// Same format as the PUT /env route: 0x80 | time(8) | iv(16) | ciphertext | hmac(32).
function envFor(deploymentId) {
  const rows = db.prepare('SELECT variable_name n,encrypted_variable_value v FROM environment_variables WHERE deployment_id=?').all(deploymentId);
  if (!rows.length) return {};
  const key = Buffer.from(process.env.ANGEL_ENCRYPTION_KEY || '', 'base64');
  if (key.length !== 32) throw Error('ANGEL_ENCRYPTION_KEY is missing or invalid; cannot read environment variables');
  return Object.fromEntries(rows.map(({ n, v }) => {
    const blob = Buffer.from(v, 'base64url'), body = blob.subarray(0, -32);
    const mac = crypto.createHmac('sha256', key.subarray(0, 16)).update(body).digest();
    if (!crypto.timingSafeEqual(mac, blob.subarray(-32))) throw Error(`Environment variable ${n} could not be decrypted`);
    const d = crypto.createDecipheriv('aes-128-cbc', key.subarray(16, 32), body.subarray(9, 25));
    return [n, Buffer.concat([d.update(body.subarray(25)), d.final()]).toString('utf8')];
  }));
}
const envArgs = env => Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]);

// Copies project files, leaving out symlinks, dependencies and git data.
function copyTree(from, to) {
  fs.cpSync(from, to, { recursive: true, filter: f => f === from ||
    (!['node_modules', '.git', '__pycache__', '.venv'].includes(path.basename(f)) && !fs.lstatSync(f).isSymbolicLink()) });
}
function folder(root, dir) {
  const p = path.resolve(root, dir || '.');
  if (!publish.inside(root, p) || !fs.existsSync(p) || !fs.statSync(p).isDirectory()) throw Error(`Folder "${dir}" was not found in the project`);
  return p;
}
const readPackage = dir => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { return null; } };
const has = (dir, name) => fs.existsSync(path.join(dir, name));

function installCommand(dir) {
  if (has(dir, 'pnpm-lock.yaml')) return 'corepack enable && pnpm install --frozen-lockfile';
  if (has(dir, 'yarn.lock')) return 'corepack enable && yarn install';
  if (has(dir, 'package-lock.json')) return 'npm ci';
  return 'npm install';
}

async function buildFrontend({ dir, part, env, limits, stage, name, log, timeout }) {
  const pkg = readPackage(dir);
  if (!pkg && !part.build) throw Error('The frontend folder has no package.json and no build command was given');
  // The frontend gets a clean dependency install before its production build.
  const script = [pkg && 'npm install', part.build || 'npm run build'].filter(Boolean).join(' && ');
  log(`\n== Building frontend: ${script}\n`);
  try {
    const buildLimits = limits.length ? ['--memory', process.env.ANGEL_BUILD_MEMORY || '2g', ...limits.slice(2)] : [];
    await docker(['create', '--name', name, '-w', '/app', '--security-opt', 'no-new-privileges', ...buildLimits, ...envArgs(env), NODE_IMAGE, 'sh', '-c', script], { quiet: true });
    await docker(['cp', dir + path.sep + '.', `${name}:/app`], { quiet: true });
    await docker(['start', '-a', name], { log, timeout });
    for (const output of part.output ? [part.output] : ['dist', 'build', 'out']) {
      const dest = path.join(stage, '_output');
      fs.rmSync(dest, { recursive: true, force: true });
      try { await docker(['cp', `${name}:/app/${output}`, dest], { quiet: true }); } catch { continue; }
      const found = fs.lstatSync(dest).isDirectory() && publish.indexDir(dest);
      if (found) return found;
    }
    throw Error(`The build finished but no index.html was found in ${part.output || 'dist/, build/ or out/'}`);
  } finally { await quietly(['rm', '-f', name]); }
}

// Writes a Dockerfile for a Node or Python backend. The app must listen on 0.0.0.0:8000.
function dockerfile(dir, part, env) {
  const run = cmd => `CMD ${JSON.stringify(['sh', '-c', cmd])}\n`;
  // Variables that bundlers read at build time.
  const args = Object.keys(env).filter(k => /^(NEXT_PUBLIC_|VITE_|REACT_APP_|PUBLIC_)/.test(k))
    .map(k => `ARG ${k}\n`).join('');
  const pkg = readPackage(dir);
  // Django and similar projects often carry a package.json only for their CSS or JavaScript tools.
  const python = has(dir, 'requirements.txt') && (!pkg || has(dir, 'manage.py') || !pkg.scripts?.start);
  if (pkg && !python) {
    const deps = { ...pkg.dependencies, ...pkg.devDependencies }, scripts = pkg.scripts || {};
    const main = ['server.js', 'index.js', 'app.js', 'server.mjs', 'index.mjs', pkg.main].find(f => f && has(dir, f));
    const ts = ['server.ts', 'index.ts', 'app.ts', 'src/server.ts', 'src/index.ts'].find(f => has(dir, f));
    const ssr = Object.keys(scripts).find(k => k.startsWith('serve:ssr'));
    let start = part.start, tools = '';
    // "next start -p 3000" and the like would ignore PORT, so Next is started directly.
    if (!start && deps.next && (!scripts.start || /^next start/.test(scripts.start))) start = 'npx next start -H 0.0.0.0 -p 8000';
    if (!start && deps.nuxt && !scripts.start) start = 'node .output/server/index.mjs';
    if (!start && ssr) start = `npm run ${ssr}`;
    if (!start && scripts.start && !/ng serve|vite(\s|$)/.test(scripts.start)) start = 'npm start';
    if (!start && scripts['start:prod']) start = 'npm run start:prod';
    if (!start && scripts.build && ts) start = 'for f in dist/server.js dist/index.js dist/main.js dist/src/index.js build/index.js; do [ -f "$f" ] && exec node "$f"; done; echo "No compiled server file found"; exit 1';
    if (!start && main) start = `node ${JSON.stringify(main)}`;
    if (!start && ts) { tools = 'RUN npm install -g tsx\n'; start = `tsx ${ts}`; }
    if (!start) throw Error('No start command found. Add a "start" script to package.json or enter a backend start command.');
    return `FROM ${NODE_IMAGE}\nWORKDIR /app\nCOPY . .\n${args}RUN ${installCommand(dir)}\n` +
      (pkg.scripts?.build ? 'RUN npm run build\n' : '') + tools + `ENV NODE_ENV=production PORT=8000 HOST=0.0.0.0\nEXPOSE 8000\n` + run(start);
  }
  if (python) {
    const reqs = fs.readFileSync(path.join(dir, 'requirements.txt'), 'utf8').toLowerCase();
    const entry = ['main.py', 'app.py', 'wsgi.py', 'app/main.py', 'src/main.py'].find(f => has(dir, f));
    const mod = entry && entry.slice(0, -3).replace(/\//g, '.');
    const code = entry ? fs.readFileSync(path.join(dir, entry), 'utf8') : '';
    const object = /^(\w+)\s*(?::\s*\w+\s*)?=\s*(?:FastAPI|Flask|Starlette)\(/m.exec(code)?.[1] || (entry === 'wsgi.py' ? 'application' : 'app');
    const factory = !/^app\s*=/m.test(code) && /^def create_app\(/m.test(code);
    const wsgi = fs.readdirSync(dir, { withFileTypes: true }).find(e => e.isDirectory() && has(path.join(dir, e.name), 'wsgi.py'));
    const django = has(dir, 'manage.py');
    let start = part.start;
    const extra = 'gunicorn uvicorn';
    if (!start && django && wsgi && /^[A-Za-z_]\w*$/.test(wsgi.name)) start = `gunicorn -b 0.0.0.0:8000 ${wsgi.name}.wsgi`;
    else if (!start && entry && /fastapi|starlette/.test(reqs)) start = `uvicorn ${mod}:${factory ? 'create_app --factory' : object} --host 0.0.0.0 --port 8000`;
    else if (!start && entry && /flask/.test(reqs)) start = `gunicorn -b 0.0.0.0:8000 ${factory ? `'${mod}:create_app()'` : `${mod}:${object}`}`;
    else if (!start && entry) start = `python ${entry}`;
    if (!start) throw Error('No start command found. Add main.py or app.py, or enter a backend start command.');
    return `FROM ${PYTHON_IMAGE}\nWORKDIR /app\nCOPY . .\nRUN pip install --no-cache-dir -r requirements.txt ${extra}\n` +
      (django ? 'RUN python manage.py collectstatic --noinput || echo "collectstatic skipped"\n' : '') +
      `ENV PORT=8000 HOST=0.0.0.0 PYTHONUNBUFFERED=1\nEXPOSE 8000\n` + run(start);
  }
  throw Error('Backend not recognised: it needs a package.json (Node) or requirements.txt (Python)');
}

const freePort = () => new Promise((ok, no) => {
  const s = net.createServer().on('error', no).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});

async function waitUntilListening(name, runtime, log) {
  const node = "const s=require('net').connect(8000,require('os').hostname());s.on('connect',()=>process.exit(0));s.on('error',()=>process.exit(1))";
  const py = "import socket;socket.create_connection((socket.gethostname(),8000),2)";
  const probe = runtime === 'node' ? ['node', '-e', node] : runtime === 'python' ? ['python', '-c', py] : null;
  const tries = Number(process.env.ANGEL_START_TRIES || 60), pause = Number(process.env.ANGEL_START_PAUSE_MS || 1000);
  for (let i = 0; i < tries; i++) {
    await new Promise(r => setTimeout(r, pause));
    const state = await quietly(['inspect', '-f', '{{.State.Running}} {{.RestartCount}}', name]);
    const [running, restarts] = state.split(' ');
    if (Number(restarts) > 1) break;
    if (running === 'true') {
      if (!probe) { if (i >= 5) return; continue; }
      try { await docker(['exec', name, ...probe], { quiet: true, timeout: 10000 }); return; } catch {}
    }
  }
  log('\n== Application output\n');
  await docker(['logs', '--tail', '100', name], { log }).catch(() => {});
  throw Error('The app did not start listening on 0.0.0.0:8000');
}

async function buildBackend({ id, release, deployment, owner, cfg, dir, part, env, limits, stage, log, timeout }) {
  const context = path.join(stage, '_backend');
  copyTree(dir, context);
  // Administrators may bring their own Dockerfile (it must serve on port 8000).
  const custom = owner.role === 'admin' && has(context, 'Dockerfile');
  if (!custom) fs.writeFileSync(path.join(context, 'Dockerfile'), dockerfile(context, part, env));
  const runtime = custom ? 'custom' : fs.readFileSync(path.join(context, 'Dockerfile'), 'utf8').startsWith(`FROM ${PYTHON_IMAGE}`) ? 'python' : 'node';
  const image = `angel-img-${id}:${release}`, name = `angel-app-${id.slice(0, 8)}-${release}`, label = `angel.deployment=${id}`;
  const buildArgs = Object.entries(env).filter(([k]) => /^(NEXT_PUBLIC_|VITE_|REACT_APP_|PUBLIC_)/.test(k)).flatMap(([k, v]) => ['--build-arg', `${k}=${v}`]);
  log(`\n== Building backend image\nRuntime start command: ${part.start || '(automatic detection from project files)'}\n`);
  await docker(['build', '--label', label, ...buildArgs, '-t', image, context], { log, timeout });

  const args = ['run', '-d', '--name', name, '--label', label, '--restart', 'unless-stopped', '--security-opt', 'no-new-privileges', ...limits];
  const appEnv = { ...env, PORT: '8000', HOST: '0.0.0.0' };
  if (cfg.database_id) {
    const database = db.prepare('SELECT * FROM hosted_sqlite_databases WHERE id=?').get(cfg.database_id);
    // The whole folder of one account is mounted (SQLite needs it for journal files), so it must be the project owner's.
    if (!database || (database.user_id !== deployment.user_id && owner.role !== 'admin')) throw Error('The connected database is not available to this project');
    args.push('-v', `${path.join(SQLITE_HOST(), database.user_id)}:/data`);
    if (process.getuid && !custom) args.push('--user', `${process.getuid()}:${process.getgid()}`);
    appEnv.DATABASE_URL = `sqlite:////data/${database.id}.sqlite3`;
    appEnv.SQLITE_PATH = `/data/${database.id}.sqlite3`;
    if (!env.HOME) appEnv.HOME = '/tmp';
  }
  let address;
  const network = process.env.ANGEL_RUNTIME_NETWORK;
  if (network) { args.push('--network', network); address = { name, port: 8000 }; }
  else { const port = await freePort(); args.push('-p', `127.0.0.1:${port}:8000`); address = { name: '127.0.0.1', port }; }
  log('\n== Starting application\n');
  try {
    await docker([...args, ...envArgs(appEnv), image], { quiet: true });
    await waitUntilListening(name, runtime, log);
  } catch (e) { await quietly(['rm', '-f', name]); await quietly(['rmi', image]); throw e; }
  return { address, name, image };
}

// Removes a project's containers and images, except the ones named in keep.
async function removeRuntime(id, keep = {}) {
  const filter = `label=angel.deployment=${id}`;
  for (const c of (await quietly(['ps', '-a', '--filter', filter, '--format', '{{.Names}}'])).split('\n'))
    if (c && c !== keep.name) await quietly(['rm', '-f', c]);
  for (const i of (await quietly(['images', '--filter', filter, '--format', '{{.Repository}}:{{.Tag}}'])).split('\n'))
    if (i && i !== keep.image) await quietly(['rmi', i]);
}

async function run(id, deployDir) {
  const d = db.prepare('SELECT * FROM deployments WHERE id=?').get(id);
  if (!d) return;
  const cfg = db.prepare('SELECT * FROM project_configs WHERE deployment_id=?').get(id);
  const repo = db.prepare('SELECT * FROM repositories WHERE id=?').get(d.repository_id);
  const owner = db.prepare('SELECT * FROM users WHERE id=?').get(d.user_id);
  const out = path.resolve(deployDir, id), logFile = path.join(out, 'build.log'), started = Date.now();
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(logFile, '== Deployment started\n');
  let secrets = [];
  const log = text => { for (const s of secrets) text = text.split(s).join('***'); fs.appendFileSync(logFile, text); };
  const release = crypto.randomBytes(4).toString('hex'), releaseDir = path.join(out, 'releases', release);
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'angel-build-'));
  const setStatus = (status, url = null) => db.prepare('UPDATE deployments SET status=?,deployment_url=COALESCE(?,deployment_url),updated_at=? WHERE id=?').run(status, url, new Date().toISOString(), id);
  const record = (build, status) => db.prepare('INSERT INTO deployment_history(id,deployment_id,build_status,deployment_status,build_duration,deployment_logs) VALUES(?,?,?,?,?,?)')
    .run(crypto.randomUUID(), id, build, status, Math.round((Date.now() - started) / 1000), fs.readFileSync(logFile, 'utf8').slice(-30000));
  let backend = null;
  try {
    setStatus('building');
    if (!repo?.local_path || !fs.existsSync(repo.local_path)) throw Error('The project source files are missing');
    const source = path.join(stage, 'source');
    copyTree(path.resolve(repo.local_path), source);
    const parts = JSON.parse(cfg.parts), env = envFor(id);
    secrets = Object.entries(env).filter(([k, v]) => v.length >= 6 && !/^(NEXT_PUBLIC_|VITE_|REACT_APP_|PUBLIC_)/.test(k)).map(([, v]) => v);
    const admin = owner.role === 'admin'; // administrators have no resource or time limits
    const limits = admin ? [] : ['--memory', process.env.ANGEL_APP_MEMORY || '1g', '--cpus', process.env.ANGEL_APP_CPUS || '1', '--pids-limit', '512'];
    const timeout = admin ? 0 : 15 * MINUTE;
    const runtime = {};
    // Resolve both source folders before starting work so a typo cannot leave a backend
    // running while the frontend path is invalid.
    const frontendDir = parts.frontend ? folder(source, parts.frontend.dir) : null;
    const backendDir = parts.backend ? folder(source, parts.backend.dir) : null;
    if (parts.frontend && parts.backend) {
      log('\n== Full-stack deployment: building frontend and backend concurrently\n');
      const [frontendResult, backendResult] = await Promise.allSettled([
        (async () => {
          const ready = !parts.frontend.build && publish.findOutput(source, parts.frontend);
          return ready || buildFrontend({ dir: frontendDir, part: parts.frontend, env, limits, stage, name: `angel-build-${id.slice(0, 8)}-${release}`, log, timeout });
        })(),
        buildBackend({ id, release, deployment: d, owner, cfg, dir: backendDir, part: parts.backend, env, limits, stage, log, timeout })
      ]);
      if (backendResult.status === 'fulfilled') backend = backendResult.value;
      if (frontendResult.status === 'rejected') throw frontendResult.reason;
      if (backendResult.status === 'rejected') throw backendResult.reason;
      const site = path.join(releaseDir, 'site');
      publish.copySite(frontendResult.value, site);
      runtime.frontend = { root: site };
      runtime.backend = backend.address;
      log('\n== Frontend build complete; backend runtime is running\n');
    } else if (parts.frontend) {
      const ready = !parts.frontend.build && publish.findOutput(source, parts.frontend);
      const built = ready || await buildFrontend({ dir: frontendDir, part: parts.frontend, env, limits, stage, name: `angel-build-${id.slice(0, 8)}-${release}`, log, timeout });
      const site = path.join(releaseDir, 'site');
      publish.copySite(built, site);
      runtime.frontend = { root: site };
    } else if (parts.backend) {
      backend = await buildBackend({ id, release, deployment: d, owner, cfg, dir: backendDir, part: parts.backend, env, limits, stage, log, timeout });
      runtime.backend = backend.address;
    }
    if (!db.prepare('SELECT 1 FROM deployments WHERE id=?').get(id)) { // deleted while building
      await removeRuntime(id);
      fs.rmSync(out, { recursive: true, force: true });
      return;
    }
    db.prepare('UPDATE project_configs SET runtime=?,release=? WHERE deployment_id=?').run(JSON.stringify(runtime), release, id);
    const url = publish.siteUrl(cfg.slug);
    setStatus('live', url);
    log(`\nPublished at ${url}\n`);
    record('success', 'live');
    await removeRuntime(id, backend || {});
    fs.rmSync(path.join(out, 'site'), { recursive: true, force: true });
    for (const old of fs.existsSync(path.join(out, 'releases')) ? fs.readdirSync(path.join(out, 'releases')) : [])
      if (old !== release) fs.rmSync(path.join(out, 'releases', old), { recursive: true, force: true });
  } catch (e) {
    console.error('Deployment', id, e.message);
    // If the backend finished while the frontend failed, remove only this new
    // release. Keep the previous live backend untouched during failed redeploys.
    if (backend) { await quietly(['rm', '-f', backend.name]); await quietly(['rmi', backend.image]); }
    fs.rmSync(releaseDir, { recursive: true, force: true });
    if (!db.prepare('SELECT 1 FROM deployments WHERE id=?').get(id)) return;
    const previous = !!db.prepare('SELECT runtime FROM project_configs WHERE deployment_id=?').get(id)?.runtime;
    log(`\nDeployment failed: ${e.message}\n${previous ? 'The previous version is still online.\n' : ''}`);
    setStatus(previous ? 'live' : 'failed');
    record('failed', 'failed');
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}

let queue = Promise.resolve();
const waiting = new Set();
function enqueue(id, deployDir) {
  if (waiting.has(id)) return; // already queued and not started: it will pick up the latest settings
  waiting.add(id);
  queue = queue.then(() => { waiting.delete(id); return run(id, deployDir); }).catch(e => console.error('Worker:', e));
}
// Restarts jobs that were waiting or half done when the server stopped.
function recover(deployDir) {
  const rows = db.prepare("SELECT d.id FROM deployments d JOIN project_configs p ON p.deployment_id=d.id WHERE d.status IN ('queued','building') ORDER BY d.created_at").all();
  for (const { id } of rows) {
    try { publish(id, deployDir); } catch (e) { console.error('Could not resume deployment', id, e.message); }
  }
}
module.exports = { enqueue, recover, removeRuntime, envFor, dockerfile };