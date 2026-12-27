// Client for Angel SQLite connection strings: sqlite://USER:PASSWORD@host/database?sslmode=require
// Needs Node.js 18 or newer. No packages required.

function connect(connectionString) {
  const u = new URL(connectionString);
  if (u.protocol !== "sqlite:" || !u.username || !u.password || !u.host)
    throw new Error("Expected sqlite://USER:PASSWORD@host/database");
  // Always HTTPS, with certificate checking.
  const endpoint = `https://${u.host}/api/external/sqlite/query`;
  const login = `${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`;
  const authorization = `Basic ${Buffer.from(login).toString("base64")}`;

  return {
    // Resolves to an array of row objects for queries, or the number of changed rows.
    async execute(sql, params = []) {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: authorization },
        body: JSON.stringify({ sql, params }),
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      });
      const text = await response.text();
      if (!response.ok) throw new Error(`${response.status}: ${text}`);
      const result = JSON.parse(text);
      if (!result.columns) return result.changes;
      return result.rows.map(row => Object.fromEntries(result.columns.map((c, i) => [c, row[i]])));
    },
  };
}

module.exports = { connect };