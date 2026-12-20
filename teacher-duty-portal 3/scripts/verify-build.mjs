// Run after `npm run build`:   npm run verify:build
// Checks the production files in ./dist before you deploy. Exits with an error if something is wrong.
import fs from "node:fs";
import path from "node:path";

const dist = path.resolve("dist");
let failed = 0;
const pass = (m) => console.log("PASS ", m);
const warn = (m) => console.log("WARN ", m);
const fail = (m) => { failed++; console.log("FAIL ", m); };

if (!fs.existsSync(path.join(dist, "index.html"))) { console.log("FAIL  dist/index.html not found — run `npm run build` first."); process.exit(1); }

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
const files = walk(dist);
const textFiles = files.filter((f) => /\.(html|js|css|json|map|txt|webmanifest)$/.test(f));

// 1. required PWA files
for (const f of ["index.html", "manifest.json", "service-worker.js"]) fs.existsSync(path.join(dist, f)) ? pass(`${f} present`) : fail(`${f} missing from dist`);
try {
  const manifest = JSON.parse(fs.readFileSync(path.join(dist, "manifest.json"), "utf8"));
  const missing = (manifest.icons || []).filter((i) => !fs.existsSync(path.join(dist, i.src)));
  missing.length ? fail("manifest icons missing: " + missing.map((i) => i.src).join(", ")) : pass(`manifest icons present (${(manifest.icons || []).length})`);
  if (manifest.display !== "standalone") fail("manifest display is not standalone");
} catch (e) { fail("manifest.json unreadable: " + e.message); }

// 2. index.html references real, hashed files
const html = fs.readFileSync(path.join(dist, "index.html"), "utf8");
const refs = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
refs.length ? pass(`index.html references ${refs.length} built file(s)`) : fail("index.html references no /assets files");
for (const r of refs) if (!fs.existsSync(path.join(dist, r))) fail(`index.html points to missing ${r}`);
if (!/rel="manifest"/.test(html)) fail("index.html has no manifest link");

// 3. NO secrets in the shipped files
let secretHits = 0;
for (const f of textFiles) {
  const c = fs.readFileSync(f, "utf8");
  for (const m of c.matchAll(/eyJ[A-Za-z0-9_-]{8,}\.([A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}/g)) {
    try {
      const payload = JSON.parse(Buffer.from(m[1], "base64url").toString("utf8"));
      if (payload.role === "service_role") { secretHits++; fail(`SERVICE-ROLE KEY found in ${path.relative(dist, f)} — remove it and rotate the key in Supabase now`); }
    } catch { /* not a JWT */ }
  }
  if (/sb_secret_[A-Za-z0-9_-]{10,}/.test(c)) { secretHits++; fail(`Supabase secret key (sb_secret_…) found in ${path.relative(dist, f)}`); }
  if (/service_role/.test(c) && !/\.map$/.test(f)) warn(`the text "service_role" appears in ${path.relative(dist, f)} (check it is only a comment/string, not a key)`);
  if (/admin123|teacher123/.test(c)) fail(`old demo password text found in ${path.relative(dist, f)}`);
}
if (!secretHits) pass("no service-role/secret keys in the build");

// 4. Supabase settings were baked in at build time
// (Render provides the variables as real environment variables; locally they come from .env)
const env = { ...process.env };
if (fs.existsSync(".env")) for (const line of fs.readFileSync(".env", "utf8").split(/\r?\n/)) { const m = line.match(/^\s*(VITE_[A-Z_]+)\s*=\s*(.*)\s*$/); if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
const js = textFiles.filter((f) => f.endsWith(".js") && f.includes(`${path.sep}assets${path.sep}`)).map((f) => fs.readFileSync(f, "utf8")).join("\n");
const url = (env.VITE_SUPABASE_URL || "").trim();
const anon = (env.VITE_SUPABASE_ANON_KEY || "").trim();
if (url) {
  js.includes(url) ? pass("your Supabase project URL is inside the build") : fail("the build does not contain VITE_SUPABASE_URL — on Render use Manual Deploy → Clear build cache & deploy");
} else {
  /https:\/\/[a-z0-9-]+\.supabase\.co/.test(js)
    ? warn("VITE_SUPABASE_URL is not set in this shell, so only a generic Supabase URL check was possible")
    : fail("no Supabase URL inside the build — VITE_SUPABASE_URL was not set when building (on Render: set it, then Clear build cache & deploy)");
}
if (anon) {
  let role = null;
  try { role = JSON.parse(Buffer.from(anon.split(".")[1], "base64url").toString("utf8")).role; } catch { /* new-style key, not a JWT */ }
  if (role === "service_role" || anon.startsWith("sb_secret_")) fail("VITE_SUPABASE_ANON_KEY is a SECRET key. Use the public anon/publishable key, and rotate the secret key in Supabase now.");
  else js.includes(anon) ? pass("public (anon) key is inside the build") : fail("the build does not contain VITE_SUPABASE_ANON_KEY");
}

console.log(failed ? `\n${failed} problem(s) found.` : "\nBuild looks good.");
process.exit(failed ? 1 : 0);
