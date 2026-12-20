// Dependency-free A4 "PDF" export: opens a clean printable page and the browser's print dialog
// (choose "Save as PDF"). Used for the timetable and the exam duty slip.

import { DAYS, DAY_FULL, periodTime, formatDateLabel } from "./shared.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function openPrintable(title, body, landscape) {
  const w = window.open("", "_blank");
  if (!w) throw new Error("Please allow pop-ups for this site to download the PDF.");
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { size: A4 ${landscape ? "landscape" : "portrait"}; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: Inter, Arial, sans-serif; color: #111827; margin: 0; }
    .bar { height: 8px; background: linear-gradient(90deg, #1E4E8C, #F59E0B, #F97316); border-radius: 4px; }
    h1 { font-size: 18px; margin: 12px 0 2px; } h2 { font-size: 13px; margin: 0 0 12px; color: #6B7280; font-weight: 500; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #D1D5DB; padding: 6px; text-align: center; vertical-align: middle; }
    th { background: #E8F1FF; } td.free { background: #F3F4F6; color: #6B7280; }
    .slip td { text-align: left; font-size: 13px; padding: 9px 10px; } .slip td:first-child { width: 32%; color: #6B7280; }
    .foot { margin-top: 18px; font-size: 10px; color: #9CA3AF; }
  </style></head><body>
    <div class="bar"></div><h1>Ramanujan Public School</h1>${body}
    <div class="foot">Generated from the Ramanujan Teacher Portal</div>
  </body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

export function printTimetable(teacher, timetable) {
  const head = Array.from({ length: 8 }, (_, i) => `<th>P${i + 1}<br><span style="font-weight:400">${esc(periodTime(i + 1))}</span></th>`).join("");
  const rows = DAYS.map((d) => {
    const cells = (timetable[d] || Array(8).fill(null)).map((s) =>
      s ? `<td>${esc(s.class)}<br>${esc(s.subject)}</td>` : `<td class="free">Free</td>`).join("");
    return `<tr><th>${esc(DAY_FULL[d])}</th>${cells}</tr>`;
  }).join("");
  openPrintable(`${teacher.name} – Timetable`,
    `<h2>${esc(teacher.name)} · ${esc(teacher.id)} · Weekly Timetable</h2><table><tr><th></th>${head}</tr>${rows}</table>`, true);
}

export function printDutySlip(teacher, duty) {
  const row = (k, v) => `<tr><td>${esc(k)}</td><td><b>${esc(v || "—")}</b></td></tr>`;
  openPrintable(`Exam duty slip – ${teacher.name}`,
    `<h2>Exam Duty Slip</h2><table class="slip">
      ${row("Teacher", `${teacher.name} (${teacher.id})`)}${row("Exam", duty.examName)}${row("Date", formatDateLabel(duty.date))}
      ${row("Time", duty.time)}${row("Room", duty.room)}${row("Class", duty.class)}${row("Subject", duty.subject)}${row("Duty type", duty.dutyType)}
    </table>`, false);
}
