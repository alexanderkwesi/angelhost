// Account, project, repository and database settings.
const gitSource = require('./git');
const db = require('./db'), publish = require('./publish');
try { db.exec('ALTER TABLE users ADD COLUMN name TEXT'); } catch {} // already added

module.exports = (app, { auth, fail, getOwned, listOwned, verify, hash, cloneUrl, validBranch, DEPLOYS }) => {
  const text = (v, max) => typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null;

  app.get('/api/settings/account', auth, (q, s) => s.json({ email: q.user.email, name: q.user.name || '', role: q.user.role }));
  app.patch('/api/settings/account', auth, (q, s) => {
    const { name = '', current_password, new_password } = q.body || {};
    if (new_password) {
      if (new_password.length < 10 || new_password.length > 128) return fail(s, 422, 'New password must be 10 to 128 characters');
      if (!verify(current_password || '', q.user.password)) return fail(s, 400, 'Current password is wrong');
      db.prepare('UPDATE users SET password=? WHERE id=?').run(hash(new_password), q.user.id);
    }
    db.prepare('UPDATE users SET name=? WHERE id=?').run(String(name).slice(0, 80), q.user.id);
    s.json({ saved: true });
  });

  app.get('/api/settings/projects', auth, (q, s) => s.json(listOwned('deployments', q.user).map(d => {
    const c = db.prepare('SELECT * FROM project_configs WHERE deployment_id=?').get(d.id);
    return { id: d.id, name: d.deployment_name, public: !!c?.public, parts: JSON.parse(c?.parts || '{}'),
      variables: db.prepare('SELECT variable_name n FROM environment_variables WHERE deployment_id=?').all(d.id).map(x => x.n) };
  })));
  app.patch('/api/settings/projects/:id', auth, (q, s) => {
    const d = getOwned('deployments', q.params.id, q.user);
    const c = d && db.prepare('SELECT * FROM project_configs WHERE deployment_id=?').get(d.id);
    if (!c) return fail(s, 404, 'Project not found');
    const b = q.body || {}, name = text(b.name, 120), parts = JSON.parse(c.parts), before = JSON.stringify(parts);
    if (!name) return fail(s, 422, 'Project name is required');
    if (parts.frontend) {
      const out = String(b.frontend_output || '');
      if (out.startsWith('/') || out.includes(':') || out.split(/[\\/]/).includes('..')) return fail(s, 422, 'Invalid output folder');
      Object.assign(parts.frontend, { build: String(b.frontend_build || ''), output: out });
    }
    if (parts.backend) parts.backend.start = String(b.backend_start || '');
    db.prepare('UPDATE deployments SET deployment_name=? WHERE id=?').run(name, d.id);
    db.prepare('UPDATE project_configs SET public=?,parts=? WHERE deployment_id=?').run(b.public ? 1 : 0, JSON.stringify(parts), d.id);
    if (before !== JSON.stringify(parts)) publish(d.id, DEPLOYS);
    s.json({ saved: true });
  });
  app.delete('/api/settings/projects/:id/env/:name', auth, (q, s) => {
    const d = getOwned('deployments', q.params.id, q.user);
    if (!d) return fail(s, 404, 'Project not found');
    db.prepare('DELETE FROM environment_variables WHERE deployment_id=? AND variable_name=?').run(d.id, q.params.name);
    if (d.hosting_type === 'dynamic') publish(d.id, DEPLOYS);
    s.json({ deleted: true });
  });

  app.patch('/api/settings/repositories/:id', auth, (q, s) => {
    const r = getOwned('repositories', q.params.id, q.user);
    if (!r || r.provider === 'upload') return fail(s, 404, 'Repository not found');
    const name = text(q.body.name, 120), branch = q.body.default_branch || 'main';
    if (!name || !validBranch(branch)) return fail(s, 422, 'Enter a name and a valid branch');
    let url; try { url = cloneUrl(q.body.clone_url, q.user); } catch (e) { return fail(s, 422, e.message); }
    db.prepare('UPDATE repositories SET name=?,clone_url=?,default_branch=? WHERE id=?').run(name, url, branch, r.id);
    s.json({ saved: true });
  });
  app.get('/api/repositories/:id/branches', auth, (q, s) => {
    const r = getOwned('repositories', q.params.id, q.user);
    if (!r) return fail(s, 404, 'Repository not found');
    let url; try { url = cloneUrl(r.clone_url, q.user); } catch (e) { return fail(s, 422, e.message); }
    gitSource.remoteBranches(url).then(x => s.json(x.branches), e => fail(s, 400, e.message));
  });


  // Deployment and domain settings are separate from project settings so users can
  // inspect each resource without exposing encrypted environment-variable values.
  app.get('/api/settings/deployments', auth, (q, s) => s.json(listOwned('deployments', q.user, 'ORDER BY t.created_at DESC').map(d => {
    const cfg = db.prepare('SELECT database_id,public,parts FROM project_configs WHERE deployment_id=?').get(d.id);
    return { id:d.id, name:d.deployment_name, status:d.status, hosting_type:d.hosting_type, url:d.deployment_url,
      created_at:d.created_at, updated_at:d.updated_at, database_id:cfg?.database_id || null, public:!!cfg?.public };
  })));
  app.get('/api/settings/domains', auth, (q, s) => {
    const sql = 'SELECT c.id,c.domain_name,c.verification_status,c.ssl_status,c.deployment_id,d.deployment_name FROM custom_domains c JOIN deployments d ON d.id=c.deployment_id';
    s.json((q.user.role === 'admin' ? db.prepare(sql+' ORDER BY c.created_at DESC').all() : db.prepare(sql+' WHERE d.user_id=? ORDER BY c.created_at DESC').all(q.user.id)));
  });
  app.patch('/api/settings/domains/:id', auth, (q, s) => {
    const sql = 'SELECT c.*,d.user_id FROM custom_domains c JOIN deployments d ON d.id=c.deployment_id WHERE c.id=?';
    const d = q.user.role === 'admin' ? db.prepare(sql).get(q.params.id) : db.prepare(sql+' AND d.user_id=?').get(q.params.id,q.user.id);
    if (!d) return fail(s,404,'Domain not found');
    const name = String(q.body?.domain_name || '').trim().toLowerCase().replace(/\.$/,'');
    if (name.length > 253 || !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(name)) return fail(s,422,'Enter a valid fully-qualified domain name');
    try { db.prepare("UPDATE custom_domains SET domain_name=?,verification_status='pending',ssl_status='pending' WHERE id=?").run(name,d.id); }
    catch { return fail(s,409,'That domain is already connected'); }
    s.json({saved:true,verification_status:'pending',ssl_status:'pending'});
  });

  app.patch('/api/settings/sqlite/:id', auth, (q, s) => {
    const r = getOwned('hosted_sqlite_databases', q.params.id, q.user), name = text(q.body.name, 80);
    if (!r) return fail(s, 404, 'Database not found');
    if (!name) return fail(s, 422, 'Name must be 1 to 80 characters');
    db.prepare('UPDATE hosted_sqlite_databases SET name=? WHERE id=?').run(name, r.id);
    s.json({ saved: true });
  });
};
