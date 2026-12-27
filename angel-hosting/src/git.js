// Git access for repository deployments: tidies pasted addresses, finds the right branch, explains failures.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

// Resolve the git executable. Services often run with a minimal PATH that does not
// include Git's install directory, so try the usual locations before falling back to PATH.
const GIT_BIN = (() => {
  if (process.env.GIT_BIN) return process.env.GIT_BIN;
  const candidates = [
    'C:\\Program Files\\Git\\cmd\\git.exe',
    'C:\\Program Files (x86)\\Git\\cmd\\git.exe',
    'C:\\Program Files\\Git\\bin\\git.exe',
    '/usr/bin/git',
    '/usr/local/bin/git',
    '/opt/homebrew/bin/git',
  ];
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return p; } catch {}
  }
  return 'git'; // last resort: rely on PATH
})();

// Accepts what people usually paste: browser page addresses, "git@host:owner/repo" and addresses without https.
function normalizeUrl(value) {
  let v = String(value || '').trim().replace(/^git clone\s+/i, '');
  // Strip optional flags people may have pasted along with the clone command (e.g. "git clone --depth 1 <url>").
  v = v.replace(/^git\s+clone\s+(?:-\S+\s+)*/i, '');
  v = v.replace(/^(?:ssh:\/\/)?git@(github\.com|gitlab\.com|bitbucket\.org)[:/]/i, 'https://$1/');
  if (/^(www\.)?(github\.com|gitlab\.com|bitbucket\.org)\//i.test(v)) v = 'https://' + v;
  let u; try { u = new URL(v); } catch { return v; }
  const host = u.hostname.replace(/^www\./, '');
  if (!['github.com', 'gitlab.com', 'bitbucket.org'].includes(host)) return v;
  u.hostname = host; u.search = ''; u.hash = '';
  let parts = u.pathname.split('/').filter(Boolean);
  if (host === 'gitlab.com') { const i = parts.indexOf('-'); if (i > 1) parts = parts.slice(0, i); }
  else parts = parts.slice(0, 2);
  // Keep the ".git" suffix that clone URLs normally carry so the remote accepts the address.
  if (parts.length === 2 && !/\.git$/i.test(parts[1])) parts[1] += '.git';
  u.pathname = '/' + parts.join('/');
  return u.href;
}

function explain(e, stderr) {
  if (e.code === 'ENOENT') return 'Git is not installed on the Angel server (or is not on its PATH). Install Git and restart the API.';
  if (e.killed) return 'Cloning took too long and was stopped. The repository may be too large or the connection too slow.';
  if (/repository .*not found|authentication failed|could not read username|terminal prompts disabled|access denied|returned error: 40[134]/i.test(stderr))
    return 'Repository not found or private. Check the address; only public repositories can be connected.';
  if (/could not resolve host|failed to connect|connection (timed out|reset|refused)|ssl|certificate/i.test(stderr))
    return 'The Angel server could not reach the Git provider. Check its internet, proxy and certificate settings.';
  if (/filename too long/i.test(stderr)) return 'File paths in this repository are too long for the server. Use a shorter repository folder.';
  const line = stderr.trim().split('\n').filter(Boolean).pop() || e.message;
  return `Could not clone the repository: ${line.slice(0, 200)}`;
}

function git(args, timeout) {
  return new Promise((ok, no) => execFile(GIT_BIN, args, { timeout, maxBuffer: 1e7,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C' } },
    (e, out, err) => e ? no(Error(explain(e, String(err)))) : ok(out)));
}

// Branch names on the remote, and which one is its default.
async function remoteBranches(url) {
  const out = await git(['ls-remote', '--symref', '--', url], 30000);
  return {
    branches: out.split('\n').map(l => l.split('\trefs/heads/')[1]).filter(Boolean),
    head: /^ref: refs\/heads\/(.+)\tHEAD$/m.exec(out)?.[1],
  };
}

// Shallow clone into dir. Returns the branch that was actually cloned.
async function clone(url, branch, dir, timeout) {
  const { branches, head } = await remoteBranches(url);
  if (!branches.length) throw Error('This repository is empty. Push a commit, then deploy again.');
  if (!branches.includes(branch)) {
    // "main" and "master" are usually just the assumed default, so use the repository's real one.
    if (!['main', 'master'].includes(branch) || !head)
      throw Error(`Branch "${branch}" does not exist. Available: ${branches.slice(0, 10).join(', ')}`);
    branch = head;
  }
  await git(['-c', 'core.symlinks=false', '-c', 'core.longpaths=true', 'clone', '--depth', '1', '--single-branch', '--branch', branch, '--', url, dir], timeout);
  return branch;
}

module.exports = { normalizeUrl, clone, remoteBranches };