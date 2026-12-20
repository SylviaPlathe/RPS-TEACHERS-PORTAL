// Run against your live site:   npm run verify:deploy -- https://YOUR-SITE.onrender.com
// Checks what the public URL really serves (routing, PWA files, caching headers, no secrets).
const base = (process.argv[2] || "").replace(/\/+$/, "");
if (!/^https?:\/\//.test(base)) { console.log("Usage: npm run verify:deploy -- https://your-site.onrender.com"); process.exit(1); }
let failed = 0;
const pass = (m) => console.log("PASS ", m);
const warn = (m) => console.log("WARN ", m);
const fail = (m) => { failed++; console.log("FAIL ", m); };
const get = async (p, init) => { try { return await fetch(base + p, { redirect: "follow", ...init }); } catch (e) { fail(`${p}: could not connect (${e.cause?.code || e.message})`); return null; } };

if (!base.startsWith("https://") && !/localhost|127\.0\.0\.1/.test(base)) fail("site is not HTTPS — the PWA cannot be installed without HTTPS");

const home = await get("/");
let html = "";
if (home) {
  html = await home.text();
  home.status === 200 && /id="root"/.test(html) ? pass("/ serves the app") : fail(`/ did not serve the app (status ${home.status})`);
  const cc = home.headers.get("cache-control") || "";
  /no-cache|no-store|max-age=0|must-revalidate/.test(cc) ? pass(`index.html revalidates (cache-control: ${cc})`) : warn(`index.html cache-control is "${cc || "none"}" — a stale page could be served after a deploy`);
}

const deep = await get("/some/deep/link");
deep && deep.status === 200 && /id="root"/.test(await deep.text()) ? pass("unknown paths fall back to the app (SPA rewrite works)") : fail("unknown path did not return the app — add the Rewrite rule /* → /index.html");

const mf = await get("/manifest.json");
if (mf) {
  try {
    const m = await mf.json(); pass("manifest.json is valid JSON");
    for (const i of m.icons || []) { const r = await get(i.src); r && r.status === 200 && /image\/png/.test(r.headers.get("content-type") || "") ? pass(`icon ${i.src} loads`) : fail(`icon ${i.src} does not load as a PNG`); }
  } catch { fail("manifest.json is not valid JSON (the rewrite rule may be returning index.html instead — the file is missing)"); }
}

const sw = await get("/service-worker.js");
if (sw) {
  const body = await sw.text(); const cc = sw.headers.get("cache-control") || "";
  sw.status === 200 && /javascript/.test(sw.headers.get("content-type") || "") ? pass("service-worker.js is served as JavaScript") : fail("service-worker.js is not served as JavaScript");
  /rps-portal-/.test(body) ? pass("service worker is the new versioned one") : fail("service worker is an OLD version (no versioned cache) — redeploy");
  /no-cache|no-store|max-age=0/.test(cc) ? pass(`service-worker.js is never cached (${cc})`) : fail(`service-worker.js cache-control is "${cc || "none"}" — browsers could keep an old worker. Add the no-cache header.`);
}

const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
if (!assets.length) fail("no /assets/*.js referenced by the page");
for (const a of assets) {
  const r = await get(a);
  if (!r) continue;
  const body = await r.text();
  r.status === 200 ? pass(`${a} loads`) : fail(`${a} returned ${r.status}`);
  /immutable|max-age=31536000/.test(r.headers.get("cache-control") || "") ? pass("hashed assets are cached long-term") : warn("hashed assets lack a long cache header (works, just slower repeat visits)");
  /https:\/\/[a-z0-9-]+\.supabase\.co/.test(body) ? pass("app is built with a Supabase URL") : fail("no Supabase URL in the live bundle — VITE_SUPABASE_URL was missing at build time");
  for (const m of body.matchAll(/eyJ[A-Za-z0-9_-]{8,}\.([A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}/g)) {
    try { if (JSON.parse(Buffer.from(m[1], "base64url").toString()).role === "service_role") fail("SERVICE-ROLE KEY is exposed in the live app — rotate it in Supabase immediately"); } catch { /* not a JWT */ }
  }
}

console.log(failed ? `\n${failed} problem(s) found.` : "\nAll checks passed. (Still log in once and try each role by hand — see TESTING_REPORT.md.)");
process.exit(failed ? 1 : 0);
