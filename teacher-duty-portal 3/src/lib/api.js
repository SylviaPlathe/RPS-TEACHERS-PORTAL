// Supabase adapter for the school's EXISTING profiles-based database.
// UI IDs stay as teacher_id strings; database relationships use profiles.id UUIDs.
import { supabase, AUTH_EMAIL_DOMAIN } from "./supabaseClient.js";
import { DAYS, periodTime, toISODate, dayKeyFromISO } from "./shared.js";

export const EMPTY_DB = {
  teachers: [], timetables: {}, substitutions: [], examDuties: [], notices: [], queries: [],
};

const ADMIN_EMAILS = {
  IPSADMIN01: "admiin95@example.com",
  UMGADMIN02: "admiin2@example.com",
};
const idToEmail = (id) => ADMIN_EMAILS[id.trim().toUpperCase()] || `${id.trim().toLowerCase()}@${AUTH_EMAIL_DOMAIN}`;

export function errorMessage(e) {
  const msg = (e && (e.message || e.error_description)) || String(e || "Something went wrong");
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return "Can't reach the server. Check your internet connection and try again.";
  if (/row-level security|permission denied/i.test(msg)) return "You don't have permission to do that.";
  if (/duplicate key/i.test(msg)) return "That entry already exists.";
  if (/does not exist|schema cache/i.test(msg)) return "The database setup is incomplete. Apply the supplied compatibility SQL, then reload.";
  return msg;
}
function must({ data, error }) { if (error) throw error; return data; }
const DAY_MS = 86400000;
const timeToSQL = (input, fallback) => {
  const m = String(input || "").match(/(\d{1,2}):(\d{2})/);
  return m ? `${String(m[1]).padStart(2,"0")}:${m[2]}:00` : fallback;
};
const timeLabel = (start, end) => `${String(start || "").slice(0,5)} – ${String(end || "").slice(0,5)}`;
const asDay = (v) => {
  const n = Number(v);
  // School day_of_week convention: 1=Mon ... 6=Sat (also tolerate 0=Mon ... 5=Sat).
  return n >= 1 && n <= 6 ? DAYS[n - 1] : n >= 0 && n <= 5 ? DAYS[n] : null;
};
const dayNumber = (day) => DAYS.indexOf(day) + 1;

async function getProfile(userId) {
  return must(await supabase.from("profiles")
    .select("id,teacher_id,full_name,role,subject,department,is_active,must_change_password")
    .eq("id", userId).maybeSingle());
}
function mapProfile(p) {
  if (!p || !p.is_active) return null;
  if (String(p.role).toLowerCase() === "admin") {
    return { role: "admin", admin: { id: p.teacher_id, name: p.full_name, role: "Administrator", teacherId: null } };
  }
  if (String(p.role).toLowerCase() === "teacher") {
    return { role: "teacher", teacher: { id: p.teacher_id, name: p.full_name, subject: p.subject || "", department: p.department || "" } };
  }
  return null;
}
export async function signIn(id, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email: idToEmail(id), password });
  if (error) {
    if (/invalid login credentials/i.test(error.message)) throw new Error("Incorrect ID or password. Please try again.");
    throw error;
  }
  try {
    const profile = mapProfile(await getProfile(data.user.id));
    if (!profile) throw new Error("This account has no active portal profile. Contact the school administrator.");
    return profile;
  } catch (e) {
    await supabase.auth.signOut();
    throw e;
  }
}
export async function getSessionProfile() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  const profile = mapProfile(await getProfile(data.session.user.id));
  if (!profile) await supabase.auth.signOut();
  return profile;
}
export async function signOut() { await supabase.auth.signOut(); }

async function fetchAll(buildQuery, pageSize = 1000) {
  const out = [];
  for (let from = 0; ; from += pageSize) {
    const rows = must(await buildQuery().range(from, from + pageSize - 1));
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out;
}
async function profileMaps() {
  const rows = await fetchAll(() => supabase.from("profiles")
    .select("id,teacher_id,full_name,role,subject,department,is_active")
    .eq("is_active", true).order("teacher_id"));
  const active = rows.filter(p => p.teacher_id && ["teacher","admin"].includes(String(p.role).toLowerCase()));
  return {
    rows: active,
    byUUID: new Map(active.map(p => [p.id, p])),
    byTeacherID: new Map(active.map(p => [p.teacher_id, p])),
  };
}
export async function loadAll() {
  const { rows: profiles, byUUID, byTeacherID } = await profileMaps();
  const teachers = profiles.filter(p => String(p.role).toLowerCase() === "teacher").map(p => ({
    id: p.teacher_id, name: p.full_name, subject: p.subject || "", department: p.department || "",
  }));
  const [ttRows, subs, duties, notices, queries] = await Promise.all([
    fetchAll(() => supabase.from("timetable_entries")
      .select("teacher_id,day_of_week,period,class_name,subject,room")
      .order("teacher_id").order("day_of_week").order("period")),
    fetchAll(() => supabase.from("substitutions")
      .select("id,sub_date,absent_teacher_id,substitute_teacher_id,class_name,period,subject,note,created_at")
      .order("sub_date", { ascending: false }).order("created_at", { ascending: false })),
    fetchAll(() => supabase.from("exam_duties")
      .select("id,teacher_id,duty_date,start_time,end_time,exam_name,room,notes,class_name,subject,duty_type")
      .order("duty_date", { ascending: false })),
    fetchAll(() => supabase.from("notices")
      .select("id,title,body,priority,is_important,created_at,expires_on")
      .order("created_at", { ascending: false })),
    fetchAll(() => supabase.from("queries")
      .select("id,teacher_id,subject,message,status,admin_reply,created_at,replied_at")
      .order("created_at", { ascending: false })),
  ]);

  const timetables = {};
  for (const r of ttRows) {
    const p = byUUID.get(r.teacher_id);
    const day = asDay(r.day_of_week);
    if (!p || !day || r.period < 1 || r.period > 8) continue;
    const week = (timetables[p.teacher_id] ||= Object.fromEntries(DAYS.map(d => [d, Array(8).fill(null)])));
    week[day][r.period - 1] = { class: r.class_name, subject: r.subject, room: r.room || "", time: periodTime(r.period) };
  }
  return {
    teachers, timetables,
    substitutions: subs.map(s => ({
      id: s.id, date: s.sub_date, day: dayKeyFromISO(s.sub_date), period: s.period,
      class: s.class_name, absentTeacherId: byUUID.get(s.absent_teacher_id)?.teacher_id || "",
      replacementTeacherId: byUUID.get(s.substitute_teacher_id)?.teacher_id || "",
      isNew: Date.now() - new Date(s.created_at).getTime() < DAY_MS,
    })),
    examDuties: duties.map(e => ({
      id: e.id, teacherId: byUUID.get(e.teacher_id)?.teacher_id || "", examName: e.exam_name,
      date: e.duty_date, time: timeLabel(e.start_time, e.end_time), room: e.room || "",
      class: e.class_name || "", subject: e.subject || "", dutyType: e.duty_type || "Invigilation",
    })),
    notices: notices.map(n => ({
      id: n.id, title: n.title || n.body, priority: n.priority || (n.is_important ? "Important" : "Normal"),
      date: toISODate(new Date(n.created_at)),
    })),
    queries: queries.map(q => ({
      id: q.id, teacherId: byUUID.get(q.teacher_id)?.teacher_id || "", message: q.message,
      resolved: !["open","pending"].includes(String(q.status).toLowerCase()),
      replies: q.admin_reply ? [{ from: "Admin", text: q.admin_reply }] : [],
    })),
  };
}
export function subscribeToChanges(onChange) {
  const channel = supabase.channel("portal-changes");
  for (const table of ["profiles","timetable_entries","substitutions","exam_duties","notices","queries"]) {
    channel.on("postgres_changes", { event: "*", schema: "public", table }, onChange);
  }
  channel.subscribe();
  return () => { supabase.removeChannel(channel); };
}
async function teacherUUID(teacherId) {
  const p = must(await supabase.from("profiles").select("id").eq("teacher_id", teacherId).eq("role","teacher").eq("is_active",true).maybeSingle());
  if (!p) throw new Error(`Teacher ${teacherId} was not found or is inactive.`);
  return p.id;
}
export async function createSubstitution({ date, period, class: cls, absentTeacherId, replacementTeacherId }) {
  const [absent, replacement] = await Promise.all([teacherUUID(absentTeacherId), teacherUUID(replacementTeacherId)]);
  const { data: rep } = await supabase.from("profiles").select("subject").eq("id", replacement).maybeSingle();
  must(await supabase.from("substitutions").insert({
    sub_date: date, period, class_name: cls, absent_teacher_id: absent,
    substitute_teacher_id: replacement, subject: rep?.subject || null,
  }));
}
export async function deleteSubstitution(id) { must(await supabase.from("substitutions").delete().eq("id", id)); }

export async function createExamDuty({ teacherId, examName, date, time, room, class: cls, subject, dutyType }) {
  const uuid = await teacherUUID(teacherId);
  const start_time = timeToSQL(time, "09:00:00");
  const matches = String(time || "").match(/(\d{1,2}):(\d{2})\D+(\d{1,2}):(\d{2})/);
  const end_time = matches ? `${String(matches[3]).padStart(2,"0")}:${matches[4]}:00` : "12:00:00";
  must(await supabase.from("exam_duties").insert({
    teacher_id: uuid, exam_name: examName, duty_date: date, start_time, end_time,
    room: room?.trim() || "To be assigned", class_name: cls, subject: subject || null,
    duty_type: dutyType || "Invigilation",
  }));
}
export async function deleteExamDuty(id) { must(await supabase.from("exam_duties").delete().eq("id", id)); }

export async function createNotice({ title, priority }) {
  must(await supabase.from("notices").insert({
    title, body: title, priority, is_important: priority !== "Normal",
  }));
}
export async function deleteNotice(id) { must(await supabase.from("notices").delete().eq("id", id)); }

export async function createQuery({ teacherId, message }) {
  const uuid = await teacherUUID(teacherId);
  must(await supabase.from("queries").insert({ teacher_id: uuid, subject: "General", message, status: "open" }));
}
export async function addReply(queryId, text) {
  const { data: { user } } = await supabase.auth.getUser();
  must(await supabase.from("queries").update({
    admin_reply: text, replied_at: new Date().toISOString(), replied_by: user?.id || null, status: "resolved",
  }).eq("id", queryId));
}
export async function setQueryResolved(queryId, resolved) {
  must(await supabase.from("queries").update({ status: resolved ? "resolved" : "open" }).eq("id", queryId));
}
export async function updateTeacher(id, { name, subject, department }) {
  must(await supabase.from("profiles").update({ full_name: name, subject, department }).eq("teacher_id", id).eq("role","teacher"));
}
export async function saveTimetableSlot(teacherId, day, period, { class: cls, subject }) {
  const uuid = await teacherUUID(teacherId);
  must(await supabase.from("timetable_entries").upsert({
    teacher_id: uuid, day_of_week: dayNumber(day), period, class_name: cls, subject,
  }, { onConflict: "teacher_id,day_of_week,period" }));
}
export async function clearTimetableSlot(teacherId, day, period) {
  const uuid = await teacherUUID(teacherId);
  must(await supabase.from("timetable_entries").delete().eq("teacher_id", uuid).eq("day_of_week", dayNumber(day)).eq("period", period));
}

async function callAdminFunction(body) {
  const { data, error } = await supabase.functions.invoke("admin-teachers", { body });
  if (error) {
    let msg = error.message;
    try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch {}
    if (error.name === "FunctionsFetchError") msg = "Couldn't reach the admin-teachers function. Deploy the updated function in Supabase.";
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
export const createTeacher = ({ name, subject, department }) => callAdminFunction({ action: "create", name, subject, department });
export const resetTeacherPassword = (teacherId) => callAdminFunction({ action: "reset_password", teacherId });
export const removeTeacher = (teacherId) => callAdminFunction({ action: "remove", teacherId });
