// POST /api/deployments/zip  (npm i multer yauzl)
// In server.js, after app, auth, db, DATA, DEPLOYS, PLANS, plan, id, makeSlug and publish exist:
//   require('./zip_deployment')(app, { auth, db, DATA, DEPLOYS, PLANS, plan, id, makeSlug, publish });
const express = require("express");
const multer = require("multer");
const yauzl = require("yauzl");
const fs = require("fs");
const path = require("path");

const MAX_ZIP = 500 * 1024 * 1024;       // uploads must be smaller than this
const MAX_UNZIPPED = 2 * 1024 ** 3;      // zip-bomb guard
const MAX_ENTRIES = 50000;

// manifest file -> technology. Package names must use the same ids.
const MANIFESTS = {
  "package.json": "node", "requirements.txt": "python", "pyproject.toml": "python",
  "composer.json": "php", "index.php": "php", "Gemfile": "ruby", "go.mod": "go",
  "pom.xml": "java", "build.gradle": "java", "Dockerfile": "docker",
  "Cargo.toml": "rust",
};
const DATABASES = {
  pg: "postgresql", psycopg2: "postgresql", "psycopg2-binary": "postgresql",
  mysql: "mysql", mysql2: "mysql", pymysql: "mysql",
  mongodb: "mongodb", mongoose: "mongodb", pymongo: "mongodb",
  redis: "redis", ioredis: "redis",
};

const fail = (status, message) => Object.assign(new Error(message), { status });

function readText(zip, entry) {
  return new Promise((resolve, reject) => {
    if (entry.uncompressedSize > 1024 * 1024) return resolve("");
    zip.openReadStream(entry, (err, stream) => {
      if (err) return reject(err);
      const chunks = [];
      stream.on("data", c => chunks.push(c));
      stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      stream.on("error", reject);
    });
  });
}

function dependencies(file, text) {
  if (file === "package.json") {
    try { return Object.keys(JSON.parse(text).dependencies || {}); }
    catch { throw fail(400, "package.json is not valid JSON."); }
  }
  if (file === "requirements.txt")
    return text.split("\n").map(l => l.trim().split(/[=<>~!\[; ]/)[0].toLowerCase());
  return [];
}

// Validates the archive and detects its stack without extracting it.
function inspectZip(zipPath) {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (openErr, zip) => {
      if (openErr) return reject(fail(400, "That file is not a readable ZIP."));
      const found = new Set();
      let total = 0, count = 0;
      const stop = e => { zip.close(); reject(e.status ? e : fail(400, "Unsafe or damaged ZIP.")); };
      zip.on("error", stop);
      zip.on("end", () => found.size
        ? resolve([...found])
        : reject(fail(400, "No supported app or index.html found in the ZIP.")));
      zip.on("entry", async entry => {
        try {
          total += entry.uncompressedSize;
          if (++count > MAX_ENTRIES || total > MAX_UNZIPPED) throw fail(413, "ZIP contents are too large.");
          if (((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000)
            throw fail(400, "ZIP files containing symbolic links are not allowed.");
          const parts = entry.fileName.split("/");
          const file = parts[parts.length - 1];
          // look at the root and two folders down (e.g. app/frontend, app/backend)
          if (parts.length <= 3 && !parts.includes("node_modules")) {
            if (file === "index.html") found.add("static");
            if (file.endsWith(".csproj")) found.add("dotnet");
            if (MANIFESTS[file]) {
              found.add(MANIFESTS[file]);
              if (file === "package.json" || file === "requirements.txt")
                for (const dep of dependencies(file, await readText(zip, entry)))
                  if (DATABASES[dep]) found.add(DATABASES[dep]);
            }
          }
          zip.readEntry();
        } catch (e) { stop(e); }
      });
      zip.readEntry();
    });
  });
}

module.exports = function registerZipDeployments(app, deps) {
  const { auth, db, DATA, DEPLOYS, PLANS, plan, id, makeSlug, publish } = deps;
  const uploadDir = path.join(DATA, "zip_uploads");
  fs.mkdirSync(uploadDir, { recursive: true });
  const upload = multer({
    dest: uploadDir,
    limits: { fileSize: MAX_ZIP - 1, files: 1, fields: 5 },
  }).single("file");

  function checkPackage(user, technologies) {
    if (user.role === "admin") return;
    const pkg = PLANS[plan(user)];
    if (!pkg) throw fail(403, "You need an active hosting package.");
    const allowed = new Set(["static", ...pkg.features]);
    if (pkg.features.includes("dynamic"))
      ["node", "python", "php", "ruby", "go", "java", "docker", "rust", "dotnet"].forEach(t => allowed.add(t));
    const missing = technologies.filter(t => !allowed.has(t));
    if (missing.length) throw fail(403, `Your package does not include: ${missing.join(", ")}.`);
  }

  function save(userId, name, framework, archivePath) {
    const repoId = id();
    const deploymentId = id();
    db.exec("BEGIN");
    try {
      db.prepare("INSERT INTO repositories(id,user_id,name,provider,clone_url,local_path) VALUES(?,?,?,?,?,?)")
        .run(repoId, userId, name, "zip", "zip:" + archivePath, null);
      db.prepare("INSERT INTO deployments(id,user_id,repository_id,deployment_name,hosting_type,framework,status) VALUES(?,?,?,?,?,?,?)")
        .run(deploymentId, userId, repoId, name, "dynamic", framework, "queued");
      db.prepare("INSERT INTO project_configs(deployment_id,slug,parts,public) VALUES(?,?,?,1)")
        .run(deploymentId, makeSlug(name), JSON.stringify({ frontend: { dir: ".", build: "", output: "" } }));
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    return deploymentId;
  }

  app.post("/api/deployments/zip", auth, (req, res) => {
    upload(req, res, async uploadErr => {
      let saved = false;
      try {
        if (uploadErr) throw uploadErr.code === "LIMIT_FILE_SIZE"
          ? fail(413, "The ZIP file must be smaller than 500 MB.")
          : fail(400, "Upload failed.");
        const name = String(req.body?.name || "").trim();
        if (!req.file || !name) throw fail(400, "A project name and ZIP file are required.");
        if (path.extname(req.file.originalname).toLowerCase() !== ".zip")
          throw fail(400, "The file must be a .zip archive.");

        const technologies = await inspectZip(req.file.path);
        checkPackage(req.user, technologies);
        const deploymentId = save(req.user.id, name, req.body.framework || null, path.resolve(req.file.path));
        saved = true;

        try {
          await publish(deploymentId, DEPLOYS);
        } catch (e) {
          console.error("zip publish", e);
          db.prepare("UPDATE deployments SET status=? WHERE id=?").run("failed", deploymentId);
          throw fail(500, "The ZIP was saved, but publishing failed.");
        }
        const row = db.prepare("SELECT status FROM deployments WHERE id=?").get(deploymentId);
        res.status(201).json({ id: deploymentId, status: row.status, technologies });
      } catch (err) {
        if (req.file && !saved) fs.rmSync(req.file.path, { force: true });
        if (!err.status) console.error(err);
        res.status(err.status || 500).json({ error: err.status ? err.message : "Could not create deployment." });
      }
    });
  });
};