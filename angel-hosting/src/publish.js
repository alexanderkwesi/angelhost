// Publishes ready-to-serve static sites immediately; anything needing a build or a backend goes to worker.js.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const db = require('./db');
const SITES = () => process.env.ANGEL_SITES_URL || 'http://localhost:8100';

const inside = (root, p) => p === root || p.startsWith(root + path.sep);
const hasIndex = dir => fs.existsSync(path.join(dir, 'index.html'));
const siteUrl = slug => { const base = new URL(SITES()); return `${base.protocol}//${slug}.${base.host}`; };
const hasBuildScript = dir => { try { return !!JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts?.build; } catch { return false; } };

// Angular writes to dist/<name>/browser, so look one or two levels below the output folder too.
function indexDir(dir) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return null;
  const subs = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
  return [dir, path.join(dir, 'browser'), ...subs.flatMap(n => [path.join(dir, n, 'browser'), path.join(dir, n)])].find(hasIndex) || null;
}

const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
// 'server' needs a running process, 'static' is only files after a build, null is left as configured.
function kind(dir) {
  let pkg = null; try { pkg = JSON.parse(read(path.join(dir, 'package.json'))); } catch {}
  const python = fs.existsSync(path.join(dir, 'requirements.txt')) &&
    ['manage.py', 'main.py', 'app.py', 'wsgi.py', 'app/main.py'].some(f => fs.existsSync(path.join(dir, f)));
  if (python && (!pkg || fs.existsSync(path.join(dir, 'manage.py')) || !pkg.scripts?.start)) return 'server';
  if (!pkg) return null;
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }, scripts = pkg.scripts || {};
  if (deps.next) return ['js', 'mjs', 'ts', 'cjs'].some(x => /output\s*:\s*['"]export['"]/.test(read(path.join(dir, `next.config.${x}`)))) ? 'static' : 'server';
  if (deps.nuxt) return /nuxi? generate/.test(scripts.build || '') ? 'static' : 'server';
  if (Object.keys(scripts).some(k => k.startsWith('serve:ssr'))) return 'server';
  const bundled = ['vite', '@angular/cli', '@vue/cli-service', 'react-scripts'].some(n => deps[n]);
  const runsNode = /(^|\s)(node|nodemon|tsx|ts-node|nest)\s/.test(scripts.start || '');
  if (['express', 'fastify', 'koa', '@nestjs/core', '@hapi/hapi'].some(n => deps[n]) && (runsNode || !bundled)) return 'server';
  if (bundled) return 'static';
  return runsNode ? 'server' : null;
}

// Moves a project to the right slot when a server app was entered as a frontend, or the reverse.
function adapt(repo, parts) {
  const at = p => path.resolve(repo, p.dir || '.');
  const { frontend, backend } = parts;
  if (frontend && !backend && inside(path.resolve(repo), at(frontend)) && kind(at(frontend)) === 'server')
    return { backend: { dir: frontend.dir || '.', start: '' } };
  if (backend && !frontend && !backend.start && inside(path.resolve(repo), at(backend)) && kind(at(backend)) === 'static')
    return { frontend: { dir: backend.dir || '.', build: '', output: '' } };
  return parts;
}
const allowsDynamic = userId => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(userId);
  return !!u && (u.role === 'admin' || (['phase2', 'phase3'].includes(u.plan) && !(u.expires_at && new Date(u.expires_at) < new Date())));
};

function findOutput(repo, part) {
  const base = path.resolve(repo, part.dir);
  if (!fs.existsSync(base) || !inside(fs.realpathSync(repo), fs.realpathSync(base))) return null;
  for (const name of part.output ? [part.output] : ['dist', 'build', 'out']) {
    const dir = path.resolve(base, name);
    const found = indexDir(dir);
    if (found && inside(fs.realpathSync(repo), fs.realpathSync(found))) return found;
  }
  if (part.output) return null;
  // a package.json with a build script means the root index.html is only source
  if (hasBuildScript(base)) return null;
  return hasIndex(base) ? base : null;
}

function copySite(source, site) {
  fs.rmSync(site, { recursive: true, force: true });
  fs.cpSync(source, site, { recursive: true, filter: f => {
    const n = path.basename(f);
    return f === source || (!n.startsWith('.') && n !== 'node_modules' && !fs.lstatSync(f).isSymbolicLink());
  } });
}

module.exports = function publish(deploymentId, deployDir) {
  const d = db.prepare('SELECT * FROM deployments WHERE id=?').get(deploymentId);
  const cfg = db.prepare('SELECT * FROM project_configs WHERE deployment_id=?').get(d.id);
  const repo = db.prepare('SELECT * FROM repositories WHERE id=?').get(d.repository_id);
  const saved = JSON.parse(cfg.parts), out = path.resolve(deployDir, d.id);
  const parts = repo.local_path ? adapt(repo.local_path, saved) : saved, front = parts.frontend;
  fs.mkdirSync(out, { recursive: true });
  if (parts !== saved) {
    if (parts.backend && !allowsDynamic(d.user_id)) {
      const message = 'This is a dynamic app, and your plan does not include dynamic hosting. Upgrade to deploy it.';
      db.prepare("UPDATE deployments SET status='failed',updated_at=? WHERE id=?").run(new Date().toISOString(), d.id);
      fs.writeFileSync(path.join(out, 'build.log'), message + '\n');
      return { id: d.id, status: 'failed', deployment_url: d.deployment_url, message };
    }
    db.prepare('UPDATE project_configs SET parts=? WHERE deployment_id=?').run(JSON.stringify(parts), d.id);
    db.prepare('UPDATE deployments SET hosting_type=? WHERE id=?').run(parts.backend ? 'dynamic' : 'static', d.id);
  }

  const source = front && !front.build ? findOutput(repo.local_path, front) : null;
  const needsBuild = front && (front.build || (!source && hasBuildScript(path.resolve(repo.local_path, front.dir || '.'))));
  if (parts.backend || needsBuild) {
    const message = 'Deployment queued. Open the logs to follow the build.';
    db.prepare("UPDATE deployments SET status='queued',updated_at=? WHERE id=?").run(new Date().toISOString(), d.id);
    fs.writeFileSync(path.join(out, 'build.log'), message + '\n');
    require('./worker').enqueue(d.id, deployDir);
    return { id: d.id, status: 'queued', deployment_url: d.deployment_url, message };
  }

  let status, url = null, message;
  if (!source) {
    status = cfg.runtime ? 'live' : 'failed';
    message = 'No ready-to-serve index.html found. Check the folder names, or give a build command.';
  } else {
    const site = path.join(out, 'site');
    copySite(source, site);
    url = siteUrl(cfg.slug);
    status = 'live';
    message = `Published at ${url}`;
    db.prepare('UPDATE project_configs SET runtime=? WHERE deployment_id=?').run(JSON.stringify({ frontend: { root: site } }), d.id);
  }
  db.prepare('UPDATE deployments SET status=?,deployment_url=COALESCE(?,deployment_url),updated_at=? WHERE id=?')
    .run(status, url, new Date().toISOString(), d.id);
  db.prepare('INSERT INTO deployment_history(id,deployment_id,build_status,deployment_status,deployment_logs) VALUES(?,?,?,?,?)')
    .run(crypto.randomUUID(), d.id, source ? 'skipped' : 'failed', source ? status : 'failed', message);
  fs.writeFileSync(path.join(out, 'build.log'), message + '\n');
  return { id: d.id, status, deployment_url: url, message };
};
Object.assign(module.exports, { findOutput, indexDir, adapt, copySite, siteUrl, inside });