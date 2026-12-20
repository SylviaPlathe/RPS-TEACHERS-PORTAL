// Supabase Edge Function: admin-teachers — profiles-based database version.
// Deploy as `admin-teachers` with Verify JWT ON.
// Required platform secrets: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (provided by Supabase).
// Optional: AUTH_EMAIL_DOMAIN (default rps-portal.example.com).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const EMAIL_DOMAIN = Deno.env.get("AUTH_EMAIL_DOMAIN") ?? "rps-portal.example.com";
const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map(s => s.trim()).filter(Boolean);
const reply = (req: Request, body: unknown, status = 200) => {
  const origin = req.headers.get("Origin") ?? "";
  const cors: Record<string,string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
  };
  if (!ALLOWED.length) cors["Access-Control-Allow-Origin"] = "*";
  else if (ALLOWED.includes(origin)) cors["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
};
const idToEmail = (id: string) => `${id.toLowerCase()}@${EMAIL_DOMAIN}`;
const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
function makePassword(length = 12) {
  const values = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(values, v => chars[v % chars.length]).join("");
}
function clean(v: unknown, max: number) {
  const s = String(v ?? "").replace(/\s+/g," ").trim();
  return s && s.length <= max ? s : null;
}
class UserError extends Error { status: number; constructor(message: string, status=400) { super(message); this.status=status; } }

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { "Access-Control-Allow-Origin": ALLOWED.length ? (ALLOWED.includes(req.headers.get("Origin") ?? "") ? req.headers.get("Origin")! : "null") : "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" } });
  if (req.method !== "POST") return reply(req, { error: "Use POST." }, 405);
  if (ALLOWED.length && !ALLOWED.includes(req.headers.get("Origin") ?? "")) return reply(req, { error: "This site is not allowed to use this function." }, 403);

  const adminClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession:false, autoRefreshToken:false } });
  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i,"");
    const { data: ud, error: ue } = await adminClient.auth.getUser(token);
    if (ue || !ud.user) throw new UserError("You are not signed in.",401);
    const { data: caller, error: ce } = await adminClient.from("profiles")
      .select("id,role,is_active").eq("id",ud.user.id).maybeSingle();
    if (ce) throw ce;
    if (!caller || !caller.is_active || String(caller.role).toLowerCase() !== "admin")
      throw new UserError("Only active administrators can manage teacher accounts.",403);

    let body: Record<string,unknown>;
    try { body = await req.json(); } catch { throw new UserError("Invalid request."); }
    const action = String(body.action ?? "");

    if (action === "create") {
      const name = clean(body.name,80), subject = clean(body.subject,60), department = clean(body.department,60);
      if (!name || !subject || !department) throw new UserError("Name, subject and department are required.");
      const { data: existing, error: listError } = await adminClient.from("profiles")
        .select("teacher_id").like("teacher_id","TCH%").order("teacher_id");
      if (listError) throw listError;
      const nums = (existing ?? []).map((r: {teacher_id:string}) => Number(r.teacher_id.replace(/\D/g,""))).filter(Number.isFinite);
      let id = `TCH${Math.max(100,...nums)+1}`;
      let authUser: any = null;
      let password = "";
      for (let attempt=0; attempt<5; attempt++) {
        password = makePassword();
        const { data, error } = await adminClient.auth.admin.createUser({ email:idToEmail(id), password, email_confirm:true });
        if (!error) { authUser=data.user; break; }
        if (/already|registered|exists/i.test(error.message)) { id=`TCH${Math.max(100,...nums)+2+attempt}`; continue; }
        throw error;
      }
      if (!authUser) throw new UserError("Could not create the teacher login. Try again.",409);
      const { error: pe } = await adminClient.from("profiles").insert({
        id: authUser.id, teacher_id:id, full_name:name, role:"teacher", subject, department,
        is_active:true, must_change_password:true,
      });
      if (pe) { await adminClient.auth.admin.deleteUser(authUser.id); throw pe; }
      return reply(req,{ id, name, subject, department, password });
    }

    const teacherId = String(body.teacherId ?? "").trim();
    if (!/^TCH\d{1,8}$/.test(teacherId)) throw new UserError("A valid Teacher ID is required.");
    const { data: teacher, error: te } = await adminClient.from("profiles")
      .select("id,teacher_id,full_name,role").eq("teacher_id",teacherId).eq("role","teacher").maybeSingle();
    if (te) throw te;
    if (!teacher) throw new UserError("Teacher not found.",404);
    if (action === "reset_password") {
      const password = makePassword();
      const { error } = await adminClient.auth.admin.updateUserById(teacher.id,{password});
      if (error) throw error;
      await adminClient.from("profiles").update({must_change_password:true}).eq("id",teacher.id);
      return reply(req,{id:teacher.teacher_id,name:teacher.full_name,password});
    }
    if (action === "remove") {
      for (const table of ["absences","timetable_entries","substitutions","exam_duties","queries"]) {
        const col = table === "substitutions" ? "absent_teacher_id" : "teacher_id";
        const { error } = await adminClient.from(table).delete().eq(col,teacher.id);
        if (error && table !== "substitutions") throw error;
      }
      const { error: subError } = await adminClient.from("substitutions").delete().eq("substitute_teacher_id",teacher.id);
      if (subError) throw subError;
      const { error: delProfile } = await adminClient.from("profiles").delete().eq("id",teacher.id);
      if (delProfile) throw delProfile;
      const { error: delAuth } = await adminClient.auth.admin.deleteUser(teacher.id);
      if (delAuth) throw delAuth;
      return reply(req,{ok:true});
    }
    throw new UserError("Unknown action.");
  } catch (e) {
    if (e instanceof UserError) return reply(req,{error:e.message},e.status);
    console.error("admin-teachers failed:",e);
    return reply(req,{error:"Something went wrong. Check the admin-teachers function logs."},500);
  }
});
