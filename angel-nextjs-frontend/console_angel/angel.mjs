// Angel console for cmd or PowerShell: node angel.mjs   (Node 18.17+)
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, relative, isAbsolute, join } from 'node:path';

const BASE = (process.env.ANGEL_API_URL || 'http://localhost:8000').replace(/\/$/, '');
let cookie = '', current = '', hidden = false;
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const write = rl._writeToOutput.bind(rl);
rl._writeToOutput = s => { if (!hidden) write(s); };
const ask = q => new Promise(r => rl.question(q, r));

async function api(path, method = 'GET', body) {
  const res = await fetch(BASE + '/api' + path, { method, body: body && JSON.stringify(body),
    headers: { cookie, ...(body && { 'content-type': 'application/json' }) } });
  const set = res.headers.getSetCookie();
  if (set.length) cookie = set.map(c => c.split(';')[0]).join('; ');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Error(data.detail || `Request failed (${res.status})`);
  return data;
}

async function login() {
  const email = await ask('Email: ');
  process.stdout.write('Password: ');
  hidden = true;
  const password = await ask('');
  hidden = false;
  console.log();
  await api('/auth/login', 'POST', { email, password });
  console.log('Signed in. Type help.');
}

async function project() {
  const list = await api('/settings/deployments');
  const d = current ? list.find(x => x.id === current) : list.find(x => !['live', 'failed'].includes(x.status)) || list[0];
  if (!d) throw Error('No deployment found');
  current = d.id;
  return d;
}

async function watch(id) {
  for (let seen = ''; ;) {
    const x = await api(`/deployments/${id}/logs`);
    if (x.logs !== seen) process.stdout.write(x.logs.startsWith(seen) ? x.logs.slice(seen.length) : x.logs);
    seen = x.logs;
    if (['live', 'failed'].includes(x.status)) return console.log(`\nFinished: ${x.status}`);
    await new Promise(r => setTimeout(r, 3000));
  }
}

// Local backend servers. Commands and the database connection are remembered in .angel.json.
const FILE = resolve('.angel.json'); // stays put after cd
const WIN = process.platform === 'win32';
let ps = false;
const saved = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { run: [], db: '' };
const save = () => writeFileSync(FILE, JSON.stringify(saved, null, 2));
const servers = new Map();

function start(command, shell = true) {
  if (servers.has(command)) return console.log(`Already running: ${command}`);
  const env = { ...process.env, PYTHONUNBUFFERED: '1', ...(saved.db && { DATABASE_URL: saved.db }),
    ...(saved.merge && { ANGEL_BACKEND: saved.merge.backend, ANGEL_FRONTEND: saved.merge.dist }) };
  const child = spawn(command, { shell, env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  servers.set(command, child);
  child.stdout.pipe(process.stdout, { end: false });
  child.stderr.pipe(process.stdout, { end: false });
  child.on('exit', code => { if (servers.get(command) === child) { servers.delete(command); console.log(`\nStopped (${code}): ${command}`); } });
}

function stop() {
  for (const [command, child] of servers) {
    servers.delete(command);
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    else try { process.kill(-child.pid); } catch {}
  }
}
process.on('exit', stop);
rl.on('SIGINT', () => process.exit());

function connect(target) {
  saved.db = target === 'off' ? '' : target.includes('://') ? target : `sqlite:///${target.replaceAll('\\', '/')}`;
  save();
  console.log(saved.db ? 'Database connection saved.' : 'Database connection removed.');
  const running = [...servers.keys()];
  stop();
  // Give the old process time to release its port.
  if (running.length) setTimeout(() => running.forEach(start), 1500);
}

const BRIDGE = `# Written by angel.mjs: lets the backend serve the built frontend.
import importlib, os
from pathlib import Path
from fastapi.responses import FileResponse

module, _, name = os.environ["ANGEL_BACKEND"].partition(":")
app = getattr(importlib.import_module(module), name or "app")
dist = Path(os.environ["ANGEL_FRONTEND"]).resolve()
RESERVED = ("api", "docs", "redoc", "openapi.json")

@app.middleware("http")
async def frontend(request, call_next):
    path = request.url.path.strip("/")
    page = request.method in ("GET", "HEAD") and path.split("/")[0] not in RESERVED
    if page:
        for option in (path, f"{path}.html", f"{path}/index.html".lstrip("/")):
            file = (dist / option).resolve()
            if file.is_relative_to(dist) and file.is_file():
                return FileResponse(file)
    response = await call_next(request)
    if page and response.status_code == 404 and "text/html" in request.headers.get("accept", ""):
        return FileResponse(dist / "index.html")
    return response
`;

// Run one step to completion and report whether it worked.
const step = (command, cwd) => new Promise(r => spawn(command, { cwd, shell: true, stdio: ['ignore', 'inherit', 'inherit'] }).on('exit', code => r(code === 0)));

// Build the frontend and have the backend serve it. Both must belong to the same project.
async function merge(folder, backend = 'pm_agent.api:app') {
  if (!folder) return console.log('Usage: merge <frontend folder> [module:app]');
  const dir = resolve(folder), inside = relative(process.cwd(), dir);
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) return console.log('The frontend must be inside this project folder, so both are the same app.');
  if (!existsSync(join(dir, 'package.json'))) return console.log(`No package.json in ${dir}`);
  if (!existsSync(backend.split(':')[0].split('.')[0])) return console.log(`Backend ${backend} is not in this folder.`);
  if (!await step('npm install', dir) || !await step('npm run build', dir)) return console.log('Frontend build failed.');
  const dist = ['out', 'dist', 'build'].map(x => join(dir, x)).find(x => existsSync(join(x, 'index.html')));
  if (!dist) return console.log("No built index.html found. For Next.js, add output: 'export' to next.config.");
  writeFileSync('angel_serve.py', BRIDGE);
  saved.merge = { backend, dist };
  save();
  stop();
  console.log('Merged. Open http://localhost:8000');
  setTimeout(serve, 1500);
}

// pip rejects a package listed twice, so install from a copy that keeps only the last entry for each.
// requirements.txt itself is never changed.
function uniqueRequirements() {
  const raw = readFileSync('requirements.txt');
  // PowerShell's > writes UTF-16.
  const text = raw.toString(raw[0] === 0xff && raw[1] === 0xfe ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '');
  const seen = new Map();
  text.replace(/\\\r?\n/g, ' ').split(/\r?\n/).forEach((entry, i) => {
    const line = entry.replace(/(^|\s)#.*$/, '').trim();
    if (!line) return;
    const name = line.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?=$|[[<>=!~;@])/)?.[1];
    // Same package with a different platform marker is not a duplicate. Options and URLs are kept as written.
    const key = name ? name.toLowerCase().replace(/[-_.]+/g, '-') + (line.split(';')[1] || '').replace(/\s/g, '') : `line ${i}`;
    if (seen.has(key)) console.log(`Duplicate requirement: using "${line}" instead of "${seen.get(key)}".`);
    seen.set(key, line);
  });
  writeFileSync('.angel-requirements.txt', [...seen.values()].join('\n') + '\n');
  return '.angel-requirements.txt';
}

// Install the Python requirements, then start the API.
async function serve() {
  if (!existsSync('pm_agent')) return console.log('pm_agent is not in this folder. Use cd <project folder> first.');
  const python = WIN ? 'python' : 'python3';
  if (existsSync('requirements.txt')) {
    console.log('Installing requirements...');
    const code = await new Promise(r => spawn(`${python} -m pip install -r ${uniqueRequirements()}`, { shell: true, stdio: ['ignore', 'inherit', 'inherit'] }).on('exit', r));
    if (code !== 0) return console.log('Install failed, so the server was not started.');
  }
  start(`${python} -m uvicorn ${saved.merge ? 'angel_serve' : 'pm_agent.api'}:app --reload --port 8000`);
}

async function run(line) {
  line = line.trim().replace(/^(PS [^>]*>|angel>)\s*/, ''); // ignore a pasted prompt
  const [cmd, arg, ...rest] = line.split(' ');
  if (!cmd) return;
  if (cmd === 'ps') { ps = arg !== 'off'; return; }
  if (cmd === 'cd') return process.chdir([arg, ...rest].join(' ').replace(/^["']|["']$/g, '') || '.');
  if (cmd === 'serve') return serve();
  if (cmd === 'merge') return merge(arg, rest[0]);
  if (cmd === 'unmerge') { stop(); delete saved.merge; return save(); }
  if (ps && cmd === 'exit') { ps = false; return; }
  if (ps && cmd === 'run') return start([arg, ...rest].join(' '), WIN ? 'powershell.exe' : true);
  if (ps && cmd !== 'stop') return start(line, WIN ? 'powershell.exe' : true);
  if (/^(python3?|py|pip3?|uvicorn|npm|npx|node)$/.test(cmd)) return start(line);
  if (cmd === 'help') return console.log('login, list, use <id>, status, logs, watch, history, env, set NAME value, redeploy, exit\n' +
    'ps, ps off, cd <folder>, serve, merge <frontend folder>, unmerge\n' +
    'run [command], stop, db <file|url|off>, forget, databases, attach <database-id>');
  if (cmd === 'login') return login();
  if (cmd === 'run') {
    const command = [arg, ...rest].join(' ').trim();
    if (command && !saved.run.includes(command)) { saved.run.push(command); save(); }
    if (!command && !saved.run.length) return console.log('Usage: run <command>');
    return (command ? [command] : saved.run).forEach(start);
  }
  if (cmd === 'stop') return stop();
  if (cmd === 'db') return arg ? connect([arg, ...rest].join(' ')) : console.log(saved.db ? 'A database is connected.' : 'No database connected.');
  if (cmd === 'forget') { stop(); saved.run = []; saved.db = ''; delete saved.merge; return save(); }
  if (cmd === 'databases') return console.table(await api('/sqlite'), ['id', 'status', 'name']);
  if (cmd === 'list') return console.table(await api('/settings/deployments'), ['id', 'status', 'name']);
  if (cmd === 'use') { current = arg; return console.log(`Using ${(await project()).name}`); }
  if (!['status', 'logs', 'watch', 'history', 'env', 'set', 'redeploy', 'attach'].includes(cmd)) return console.log('Unknown command. Type help.');
  const d = await project(), path = `/deployments/${d.id}`;
  if (cmd === 'status') console.log(`${d.name}: ${d.status} ${d.url || ''}`);
  if (cmd === 'logs') console.log((await api(`${path}/logs`)).logs);
  if (cmd === 'history' || cmd === 'env') console.log(await api(`${path}/${cmd}`));
  if (cmd === 'set') {
    if (!arg || !rest.length) return console.log('Usage: set NAME value');
    await api(`${path}/env`, 'PUT', { name: arg, value: rest.join(' ') });
    console.log(`Saved ${arg}`);
  }
  if (cmd === 'attach') {
    if (!arg) return console.log('Usage: attach <database-id>');
    await api(`${path}/database`, 'PUT', { database_id: arg });
    console.log(`Database attached to ${d.name}. Redeploying...`);
  }
  if (cmd === 'redeploy' || cmd === 'attach') await api(`${path}/redeploy`, 'POST');
  if (['redeploy', 'attach', 'watch'].includes(cmd)) await watch(d.id);
}

const report = e => { hidden = false; console.log(e.message); };
// Only ask to sign in when the API is already running.
if (await fetch(BASE).then(() => true, () => false)) await login().catch(report);
else console.log('The API is not running. Type serve to start it, then login.');
for (;;) {
  const line = await ask(ps ? `PS ${process.cwd()}> ` : 'angel> ');
  if (!ps && line.trim() === 'exit') { stop(); break; }
  await run(line).catch(report);
}
rl.close();