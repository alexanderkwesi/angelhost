const express = require("express");
const Database = require("better-sqlite3");
const fs = require("fs");

const q = n => `"${String(n).replace(/"/g, '""')}"`;
const fail = m => { throw new Error(m); };
const TYPES = ["TEXT", "INTEGER", "REAL", "NUMERIC", "BLOB"];
const enc = v => typeof v === "bigint" ? (Number.isSafeInteger(Number(v)) ? Number(v) : { int: String(v) })
  : Buffer.isBuffer(v) ? { blob: v.length, hex: v.toString("hex") } : v;
const dec = v => v && typeof v === "object" ? (v.int ? BigInt(v.int) : Buffer.from(v.hex, "hex"))
  : Number.isSafeInteger(v) ? BigInt(v) : v;

function schema(db) {
  return db.pragma("table_list").filter(t => t.schema === "main" && t.type === "table" && !t.name.startsWith("sqlite_")).map(t => {
    const columns = db.pragma(`table_xinfo(${q(t.name)})`).filter(c => c.hidden !== 1)
      .map(c => ({ name: c.name, type: c.type, pk: c.pk, notnull: c.notnull, generated: c.hidden > 1 }));
    const fks = {};
    for (const f of db.pragma(`foreign_key_list(${q(t.name)})`)) {
      const fk = fks[f.id] ||= { id: f.id, table: f.table, columns: [], refColumns: [] };
      fk.columns.push(f.from);
      fk.refColumns.push(f.to);
    }
    // A foreign key with no named column points at the primary key.
    for (const fk of Object.values(fks)) if (fk.refColumns[0] === null)
      fk.refColumns = db.pragma(`table_info(${q(fk.table)})`).filter(c => c.pk).sort((a, b) => a.pk - b.pk).map(c => c.name);
    return { name: t.name, columns, foreignKeys: Object.values(fks), withoutRowid: !!t.wr };
  });
}
const find = (db, name) => schema(db).find(t => t.name === name) || fail("Table not found");
const has = (t, c) => t.columns.some(x => x.name === c) ? c : fail("Column not found");
const keyNames = t => t.withoutRowid
  ? t.columns.filter(c => c.pk).map(c => c.name)
  : [["rowid", "_rowid_", "oid"].find(a => !t.columns.some(c => c.name.toLowerCase() === a)) || fail("Table cannot be edited")];

// Split the body of CREATE TABLE at top-level commas, ignoring quotes, brackets and comments.
function split(sql) {
  const re = /'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\/|[(),]/g;
  let depth = 0, start, last, m; const parts = [];
  while ((m = re.exec(sql))) {
    if (m[0] === "(") { if (!depth++) start = last = m.index + 1; }
    else if (m[0] === ")") { if (!--depth) { parts.push(sql.slice(last, m.index)); return { head: sql.slice(0, start), parts, tail: sql.slice(m.index) }; } }
    else if (m[0] === "," && depth === 1) { parts.push(sql.slice(last, m.index)); last = m.index + 1; }
  }
  fail("Could not read the table definition");
}

const ID = `("(?:[^"]|"")*"|\`[^\`]*\`|\\[[^\\]]*\\]|[^\\s(,]+)`;
const REF = new RegExp(`(\\bCONSTRAINT\\s+${ID}\\s+)?\\bREFERENCES\\s+${ID}(\\s*\\([^)]*\\))?(\\s+ON\\s+(DELETE|UPDATE)\\s+(SET\\s+NULL|SET\\s+DEFAULT|CASCADE|RESTRICT|NO\\s+ACTION)|\\s+MATCH\\s+\\w+|\\s+(NOT\\s+)?DEFERRABLE(\\s+INITIALLY\\s+\\w+)?)*`, "i");
const bare = s => s.trim().replace(/^["`\[]|["`\]]$/g, "").toLowerCase();

function removeForeignKey(parts, fk) {
  const want = fk.columns.join().toLowerCase();
  let done = false;
  const out = parts.map(p => {
    if (done || !REF.test(p)) return p;
    const tableLevel = p.match(/FOREIGN\s+KEY\s*\(([^)]*)\)/i);
    const cols = tableLevel ? tableLevel[1].split(",").map(bare).join() : bare(p.trim().match(new RegExp("^" + ID))[1]);
    if (cols !== want || bare(p.match(REF)[3]) !== fk.table.toLowerCase()) return p;
    done = true;
    return tableLevel ? null : p.replace(REF, "");
  }).filter(p => p !== null);
  return done ? out : fail("Could not remove this relationship");
}

// SQLite cannot alter foreign keys, so the table is rebuilt from its own definition.
function rebuild(db, t, change) {
  const { sql } = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(t.name);
  const extras = db.prepare("SELECT sql FROM sqlite_master WHERE tbl_name=? AND type IN ('index','trigger') AND sql IS NOT NULL").all(t.name);
  const { parts, tail } = split(sql);
  const temp = `_rebuild_${Date.now()}`;
  const cols = t.columns.filter(c => !c.generated).map(c => q(c.name));
  const pks = t.columns.filter(c => c.pk);
  if (!t.withoutRowid && !(pks.length === 1 && /^integer$/i.test(pks[0].type))) cols.unshift(keyNames(t)[0]);
  const auto = /\bAUTOINCREMENT\b/i.test(sql) && db.prepare("SELECT seq FROM sqlite_sequence WHERE name=?").get(t.name);
  db.exec(`CREATE TABLE ${q(temp)} (${change(parts).join(",")}\n${tail}`);
  db.exec(`INSERT INTO ${q(temp)} (${cols}) SELECT ${cols} FROM ${q(t.name)}; DROP TABLE ${q(t.name)}; ALTER TABLE ${q(temp)} RENAME TO ${q(t.name)}`);
  extras.forEach(e => db.exec(e.sql));
  if (auto) db.prepare("UPDATE sqlite_sequence SET seq=? WHERE name=?").run(auto.seq, t.name);
  if (db.pragma(`foreign_key_check(${q(t.name)})`).length) fail("Existing rows do not match this relationship. Fix them first.");
}

function alter(db, b) {
  const newName = n => typeof n === "string" && n.trim() && !n.startsWith("sqlite_") ? q(n.trim()) : fail("Enter a valid name");
  const type = () => TYPES.includes(b.type) ? b.type : fail("Unsupported column type");
  if (b.action === "createTable") return db.exec(`CREATE TABLE ${newName(b.table)} (id INTEGER PRIMARY KEY)`);
  const t = find(db, b.table), T = q(t.name);
  if (b.action === "renameTable") db.exec(`ALTER TABLE ${T} RENAME TO ${newName(b.name)}`);
  else if (b.action === "dropTable") {
    if (schema(db).some(x => x.name !== t.name && x.foreignKeys.some(f => f.table === t.name))) fail("Remove the relationships pointing to this table first");
    db.exec(`DROP TABLE ${T}`);
  }
  else if (b.action === "addColumn") db.exec(`ALTER TABLE ${T} ADD COLUMN ${newName(b.column)} ${type()}`);
  else if (b.action === "renameColumn") db.exec(`ALTER TABLE ${T} RENAME COLUMN ${q(has(t, b.column))} TO ${newName(b.name)}`);
  else if (b.action === "dropColumn") db.exec(`ALTER TABLE ${T} DROP COLUMN ${q(has(t, b.column))}`);
  else if (b.action === "addForeignKey") {
    const ref = find(db, b.refTable);
    const clause = `\n FOREIGN KEY (${q(has(t, b.column))}) REFERENCES ${q(ref.name)} (${q(has(ref, b.refColumn))})`;
    // Table constraints must come after all column definitions, so append at the end.
    rebuild(db, t, parts => [...parts, clause]);
  } else if (b.action === "dropForeignKey") {
    const fk = t.foreignKeys.find(f => f.id === b.fkId) || fail("Relationship not found");
    rebuild(db, t, parts => removeForeignKey(parts, fk));
  } else fail("Unknown action");
}

// resolveDbPath(req, id) must check that this user may access the database, then return its file path (or null).
module.exports = function sqliteBrowser(resolveDbPath) {
  const router = express.Router();
  router.use(express.json());
  const handle = work => async (req, res) => {
    let db;
    try {
      const file = await resolveDbPath(req, req.params.id);
      if (!file) return res.status(404).json({ detail: "Database not found" });
      db = new Database(file, { fileMustExist: true, timeout: 5000 });
      db.pragma("trusted_schema = OFF");
      db.pragma("foreign_keys = ON");
      res.json(work(db, req, file) || { ok: true });
    } catch (e) {
      res.status(400).json({ detail: e.message });
    } finally { db?.close(); }
  };
  const where = (t, key) => {
    const names = keyNames(t);
    return { sql: names.map(n => `${q(n)} IS ?`).join(" AND "), args: names.map(n => dec(key?.[n] ?? null)) };
  };
  const one = r => r.changes === 1 ? null : fail("That row changed or no longer exists. Reload and try again.");

  router.get("/:id/schema", handle(db => ({ tables: schema(db) })));
  router.get("/:id/rows", handle((db, req) => {
    const t = find(db, req.query.table), keys = keyNames(t);
    const select = [...keys, ...t.columns.map(c => c.name)].map(q);
    const data = db.prepare(`SELECT ${select} FROM ${q(t.name)} ORDER BY ${keys.map(q)} LIMIT 50 OFFSET ?`)
      .safeIntegers().raw().all(Math.max(0, parseInt(req.query.offset) || 0));
    return {
      total: db.prepare(`SELECT COUNT(*) FROM ${q(t.name)}`).pluck().get(),
      rows: data.map(r => ({ key: Object.fromEntries(keys.map((k, i) => [k, enc(r[i])])), values: r.slice(keys.length).map(enc) })),
    };
  }));
  router.post("/:id/rows", handle((db, { body }) => {
    const t = find(db, body.table), names = Object.keys(body.values || {}).map(c => has(t, c));
    db.prepare(`INSERT INTO ${q(t.name)} ${names.length ? `(${names.map(q)}) VALUES (${names.map(() => "?")})` : "DEFAULT VALUES"}`)
      .run(names.map(n => dec(body.values[n])));
  }));
  router.patch("/:id/rows", handle((db, { body }) => {
    const t = find(db, body.table), names = Object.keys(body.values || {}).map(c => has(t, c)), w = where(t, body.key);
    if (!names.length) return;
    db.transaction(() => one(db.prepare(`UPDATE ${q(t.name)} SET ${names.map(n => `${q(n)}=?`)} WHERE ${w.sql}`)
      .run(...names.map(n => dec(body.values[n])), ...w.args)))();
  }));
  router.delete("/:id/rows", handle((db, { body }) => {
    const t = find(db, body.table), w = where(t, body.key);
    db.transaction(() => one(db.prepare(`DELETE FROM ${q(t.name)} WHERE ${w.sql}`).run(...w.args)))();
  }));
  router.post("/:id/schema", handle((db, { body }, file) => {
    // Keep one backup of the database as it was before the latest structure change.
    fs.rmSync(`${file}.bak`, { force: true });
    db.prepare("VACUUM INTO ?").run(`${file}.bak`);
    // Required for a safe table rebuild; must be set outside the transaction.
    const rebuilding = /ForeignKey$/.test(body.action);
    if (rebuilding) { db.pragma("foreign_keys = OFF"); db.pragma("legacy_alter_table = ON"); }
    db.transaction(() => alter(db, body)).immediate();
  }));
  return router;
};

// External access. SQLite has no network protocol, so clients send SQL over HTTPS.
// Sessions are saved to disk and last until they expire or are revoked. Only password hashes are stored.
module.exports.external = function external(auth, resolveDbPath) {
  const crypto = require("crypto");
  const scrypt = require("util").promisify(crypto.scrypt);
  const router = express.Router();
  const sessions = new Map();
  const MAX_HOURS = 5 * 365 * 24;
  const path = require("path");
  const store = new Database(process.env.ANGEL_SESSIONS_FILE || path.join(__dirname, "angel_sessions.sqlite3"));
  store.exec("CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, dbId TEXT, userId TEXT, salt BLOB, hash BLOB, expires INTEGER)");
  store.prepare("DELETE FROM sessions WHERE expires<?").run(Date.now());
  for (const row of store.prepare("SELECT * FROM sessions").all()) sessions.set(row.id, { ...row, failures: 0, lockedUntil: 0 });
  const forget = id => { store.prepare("DELETE FROM sessions WHERE id=?").run(id); sessions.delete(id); };
  const secure = req => req.secure || (process.env.TRUST_PROXY === "1" && req.get("x-forwarded-proto") === "https");
  const deny = (res, status, detail) => res.status(status).json({ detail });
  const https = (req, res, next) => secure(req) ? next() : deny(res, 403, "SSL (HTTPS) is required");
  // Lets you create sessions while developing on your own machine. Queries still require HTTPS.
  const local = req => ["localhost", "127.0.0.1"].includes(req.hostname) && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress) && !req.get("x-forwarded-for");
  const httpsOrLocal = (req, res, next) => local(req) ? next() : https(req, res, next);
  const revoke = match => { for (const [k, v] of sessions) if (match(v)) forget(k); };
  // ATTACH, VACUUM, PRAGMA and virtual tables could reach outside this database.
  const ALLOWED = /^(SELECT|INSERT|UPDATE|DELETE|REPLACE|WITH|CREATE|DROP|ALTER)\b/i;

  router.post("/api/sqlite/:id/sessions", httpsOrLocal, auth, async (req, res) => {
    try {
      const { password, hours = 1 } = req.body || {};
      if (typeof password !== "string" || password.length < 12 || password.length > 200) return deny(res, 422, "Use a password of 12 to 200 characters");
      if (!(hours > 0 && hours <= MAX_HOURS)) return deny(res, 422, "Duration must be up to 5 years");
      if (!await resolveDbPath(req.user, req.params.id)) return deny(res, 404, "Database not found");
      revoke(v => v.expires < Date.now());
      const id = "s_" + crypto.randomBytes(16).toString("hex"), salt = crypto.randomBytes(16);
      const expires = Date.now() + hours * 3600000;
      const session = { dbId: req.params.id, userId: req.user.id, salt, hash: await scrypt(password, salt, 32), expires: Math.round(expires), failures: 0, lockedUntil: 0 };
      store.prepare("INSERT INTO sessions VALUES(?,?,?,?,?,?)").run(id, session.dbId, session.userId, salt, session.hash, session.expires);
      sessions.set(id, session);
      const url = new URL(process.env.ANGEL_PUBLIC_API_URL || `https://${req.get("host")}`);
      res.status(201).json({ connection_string: `sqlite://${id}:YOUR_PASSWORD@${url.host}/${req.params.id}?sslmode=require`, expires_at: new Date(expires).toISOString() });
    } catch (e) { deny(res, 400, e.message); }
  });

  router.delete("/api/sqlite/:id/sessions", auth, async (req, res) => {
    if (!await resolveDbPath(req.user, req.params.id)) return deny(res, 404, "Database not found");
    revoke(v => v.dbId === req.params.id);
    res.status(204).end();
  });

  router.post("/api/external/sqlite/query", https, async (req, res) => {
    let db;
    try {
      const basic = Buffer.from((req.get("authorization") || "").replace(/^Basic /i, ""), "base64").toString();
      const cut = basic.indexOf(":"), id = basic.slice(0, cut), session = sessions.get(id);
      if (!session || session.expires < Date.now()) return deny(res, 401, "Invalid or expired session");
      // Count the attempt before hashing so parallel guesses cannot pass the limit.
      // Lock for 15 minutes rather than destroying a long-lived session.
      if (session.lockedUntil > Date.now()) return deny(res, 429, "Too many attempts. Try again in 15 minutes.");
      if (++session.failures > 5) { session.failures = 0; session.lockedUntil = Date.now() + 900000; return deny(res, 429, "Too many attempts. Try again in 15 minutes."); }
      if (!crypto.timingSafeEqual(await scrypt(basic.slice(cut + 1), session.salt, 32), session.hash)) return deny(res, 401, "Invalid password");
      session.failures = 0;
      const file = await resolveDbPath({ id: session.userId }, session.dbId);
      if (!file) return deny(res, 404, "Database not found");
      const { sql, params = [] } = req.body || {};
      const start = String(sql || "").replace(/^(\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)+/, "");
      if (!ALLOWED.test(start) || /^CREATE\s+VIRTUAL\b/i.test(start)) return deny(res, 400, "That statement is not allowed");
      db = new Database(file, { fileMustExist: true, timeout: 5000 });
      db.pragma("trusted_schema = OFF");
      db.pragma("foreign_keys = ON");
      const statement = db.prepare(sql).safeIntegers(); // prepare() rejects multiple statements
      const args = Array.isArray(params) ? params.map(dec) : fail("params must be an array");
      if (!statement.reader) return res.json({ changes: statement.run(...args).changes });
      const columns = statement.columns().map(c => c.name), rows = [];
      for (const row of statement.raw().iterate(...args)) {
        rows.push(row.map(enc));
        if (rows.length === 1000) break;
      }
      res.json({ columns, rows });
    } catch (e) { deny(res, 400, e.message); }
    finally { db?.close(); }
  });
  return router;
};