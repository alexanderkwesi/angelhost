'use client';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

type Dep = { id: string; name: string; status: string; url?: string };
const HELP = `login <email>      then type the password
list               all deployments
use <id>           choose a project
status | logs      current project
watch              follow the build until it ends
history | env      past builds, variable names
set NAME value     save a variable
redeploy           deploy again
databases          your SQLite databases
attach <db-id>     connect a database and redeploy
clear | help`;

export default function ConsolePage() {
  const [lines, setLines] = useState<string[]>([HELP]);
  const [text, setText] = useState('');
  const [email, setEmail] = useState(''); // set while waiting for a password
  const [busy, setBusy] = useState(false);
  const current = useRef('');
  const alive = useRef(true);
  const end = useRef<HTMLDivElement>(null);
  const print = (s: string) => setLines(l => [...l.slice(-300), s]);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { end.current?.scrollIntoView(); }, [lines]);

  const all = () => api<Dep[]>('/api/settings/deployments');
  async function project(): Promise<Dep> {
    const list = await all();
    // The one still deploying comes first, otherwise the newest.
    const d = current.current ? list.find(x => x.id === current.current)
      : list.find(x => x.status !== 'live' && x.status !== 'failed') || list[0];
    if (!d) throw new Error('No deployment found');
    current.current = d.id;
    return d;
  }
  const logs = (id: string) => api<{ status: string; logs: string }>(`/api/deployments/${id}/logs`);

  async function execute(input: string) {
    const [cmd, arg = '', ...rest] = input.split(' ');
    if (cmd === 'help') return print(HELP);
    if (cmd === 'clear') return setLines([]);
    if (cmd === 'login') return arg ? (setEmail(arg), print('Password:')) : print('Usage: login <email>');
    if (cmd === 'list') return print((await all()).map(d => `${d.id}  ${d.status}  ${d.name}`).join('\n') || 'No deployments');
    if (cmd === 'use') { current.current = arg; const d = await project(); return print(`Using ${d.name}`); }
    if (cmd === 'databases') return print((await api<{ id: string; name: string }[]>('/api/sqlite')).map(x => `${x.id}  ${x.name}`).join('\n') || 'No databases');
    if (!['status', 'logs', 'watch', 'history', 'env', 'set', 'redeploy', 'attach'].includes(cmd)) return print('Unknown command. Type help.');
    const d = await project(), base = `/api/deployments/${d.id}`;
    if (cmd === 'status') print(`${d.name}: ${d.status} ${d.url || ''}`);
    if (cmd === 'logs') print((await logs(d.id)).logs);
    if (cmd === 'history' || cmd === 'env') print(JSON.stringify(await api(`${base}/${cmd}`), null, 2));
    if (cmd === 'set') {
      if (!arg || !rest.length) return print('Usage: set NAME value');
      await api(`${base}/env`, { method: 'PUT', body: JSON.stringify({ name: arg, value: rest.join(' ') }) });
      print(`Saved ${arg}`);
    }
    if (cmd === 'attach') {
      if (!arg) return print('Usage: attach <database-id>');
      await api(`${base}/database`, { method: 'PUT', body: JSON.stringify({ database_id: arg }) });
      print(`Database attached to ${d.name}. Redeploying…`);
    }
    if (cmd === 'redeploy' || cmd === 'attach') await api(`${base}/redeploy`, { method: 'POST' });
    if (cmd === 'redeploy' || cmd === 'attach' || cmd === 'watch') {
      let seen = '';
      while (alive.current) {
        const x = await logs(d.id);
        if (x.logs !== seen) print(x.logs.startsWith(seen) ? x.logs.slice(seen.length) : x.logs);
        seen = x.logs;
        if (x.status === 'live' || x.status === 'failed') return print(`Finished: ${x.status}`);
        await new Promise(r => setTimeout(r, 3000));
      }
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const input = text.trim();
    if (!input || busy) return;
    setText(''); setBusy(true);
    try {
      if (email) {
        setEmail('');
        await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password: text }) });
        print('Signed in');
      } else {
        // Variable values are not echoed.
        print(`PS angel> ${input.replace(/^(set \S+) .*/, '$1 ****')}`);
        await execute(input);
      }
    } catch (err) { print((err as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <main style={{ background: '#012456', color: '#eee', minHeight: '100vh', padding: 16, fontFamily: 'Consolas, monospace' }}>
      <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{lines.join('\n')}</pre>
      <form onSubmit={submit} style={{ display: 'flex', gap: 8 }}>
        <label htmlFor="cmd">{email ? 'Password:' : 'PS angel>'}</label>
        <input id="cmd" autoFocus autoComplete="off" type={email ? 'password' : 'text'} value={text} onChange={e => setText(e.target.value)}
          placeholder={busy ? 'Working…' : ''} style={{ flex: 1, background: 'transparent', color: 'inherit', border: 0, font: 'inherit' }} />
      </form>
      <div ref={end} />
    </main>
  );
}