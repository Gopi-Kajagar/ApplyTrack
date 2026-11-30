/* =========================================================
   SmartApply – Job Application Tracker (Vanilla JavaScript)
   ========================================================= */

// ---------- 1. Constants and app state ----------
const STORAGE_KEY = "smartapply_applications";
// Recruitment rounds, in the order a student moves through them
const STATUSES = ["Not Applied", "Applied", "Online Assessment", "Technical Interview", "HR Interview", "Final Interview", "Selected", "Rejected", "Withdrawn"];
const STATUS_COLORS = { "Not Applied": "#64748b", Applied: "#2563eb", "Online Assessment": "#d97706", "Technical Interview": "#7c3aed", "HR Interview": "#9333ea", "Final Interview": "#c026d3", Selected: "#059669", Rejected: "#dc2626", Withdrawn: "#94a3b8" };
const FINISHED_STATUSES = ["Selected", "Rejected", "Withdrawn"]; // no more reminders for these

// Reminder choices: the number is "minutes before the deadline"
const REMINDER_LABELS = { 1440: "1 day before", 360: "6 hours before", 180: "3 hours before", 60: "1 hour before", 30: "30 minutes before" };
const DEFAULT_REMINDERS = [1440, 60];      // pre-ticked for a new application
const ROUND_REMINDERS = [1440, 60];        // interviews/assessments are reminded 1 day and 1 hour before

// Extra LocalStorage keys (the notified list is what prevents duplicate alerts)
const NOTIFIED_KEY = "applytrack_notified";
const NOTIFICATIONS_KEY = "applytrack_notifications";

// Used only to show a small visual identifier. It does not imply any partnership.
const KNOWN_COMPANY_DOMAINS = { amazon: "amazon.com", google: "google.com", microsoft: "microsoft.com", infosys: "infosys.com", tcs: "tcs.com", wipro: "wipro.com", accenture: "accenture.com", paypal: "paypal.com", "johnson controls": "johnsoncontrols.com" };

let formRounds = []; // rounds being edited inside the open form

let applications = loadApplications(); // the single source of truth (array of objects)
let editingId = null;                  // null = adding, otherwise the id being edited

// ---------- 2. Small helper functions ----------
// Convert a Date to "YYYY-MM-DD" using LOCAL time (toISOString would use UTC and can be off by a day)
function toISODate(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return date.getFullYear() + "-" + month + "-" + day;
}

// Return a "YYYY-MM-DD" string for today +/- some days (used for realistic sample data)
function dateFromToday(offsetDays) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return toISODate(date);
}

// Turn "2026-03-14" into "14 Mar 2026"
function formatDate(isoString) {
  if (!isoString) return "—";
  return new Date(isoString + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

// NEW: "15:00" -> "3:00 PM"
function formatTime(timeString) {
  if (!timeString) return "";
  const parts = timeString.split(":").map(Number);
  const suffix = parts[0] >= 12 ? "PM" : "AM";
  return (parts[0] % 12 || 12) + ":" + String(parts[1]).padStart(2, "0") + " " + suffix;
}

// NEW: combine a date ("2026-12-01") and time ("15:00") into a Date in the user's LOCAL time zone
function makeDateTime(dateString, timeString) {
  return new Date(dateString + "T" + (timeString || "23:59") + ":00");
}

// NEW: milliseconds -> "1d 2h left" / "5h 20m left" / "12m left"
function formatCountdown(milliseconds) {
  if (milliseconds <= 0) return "Expired";
  const totalMinutes = Math.floor(milliseconds / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return days + "d " + hours + "h left";
  if (hours > 0) return hours + "h " + minutes + "m left";
  return Math.max(minutes, 1) + "m left";
}

// NEW: only allow http/https links (blocks javascript: links)
function safeUrl(url) {
  return /^https?:\/\//i.test((url || "").trim()) ? url.trim() : "";
}

// NEW: "now + N hours" as {date, time} (used for realistic sample data)
function inHours(hours) {
  const when = new Date(Date.now() + hours * 3600000);
  return { date: toISODate(when), time: String(when.getHours()).padStart(2, "0") + ":" + String(when.getMinutes()).padStart(2, "0") };
}

// How many days from today until the given date? (0 = today, 1 = tomorrow)
function daysUntil(isoString) {
  const today = new Date(toISODate(new Date()) + "T00:00:00");
  const target = new Date(isoString + "T00:00:00");
  return Math.round((target - today) / 86400000);
}

// Escape user text before putting it into innerHTML (prevents HTML injection)
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// ---------- 3. LocalStorage: load and save ----------
function makeRound(name, hoursFromNow, mode, place, prep) {
  const when = inHours(hoursFromNow);
  return { id: Math.random(), name: name, date: when.date, time: when.time, mode: mode, place: place, prep: prep };
}

function getSampleApplications() {
  const base = { applyLink: "", reminders: [], rounds: [], logoUrl: "", eligibility: "", recruiter: "", jdLink: "", notes: "" };
  const deadline = (hours) => { const when = inHours(hours); return { deadlineDate: when.date, deadlineTime: when.time }; };
  return [
    { ...base, id: 1, company: "Johnson Controls", role: "IT Intern", location: "Pune", appliedDate: "", status: "Not Applied", ...deadline(26), reminders: [1440, 60], applyLink: "https://www.johnsoncontrols.com/careers", eligibility: "BE/BTech CSE/IT, 7.0+ CGPA", recruiter: "College placement officer", notes: "Shared on the placement WhatsApp group." },
    { ...base, id: 2, company: "Accenture", role: "Associate Software Engineer", location: "Bengaluru", appliedDate: "", status: "Not Applied", ...deadline(2.5), reminders: [180, 60, 30] },
    { ...base, id: 3, company: "PayPal", role: "Frontend Intern", location: "Chennai", appliedDate: "", status: "Not Applied", ...deadline(10), reminders: [360, 60] },
    { ...base, id: 4, company: "Wipro", role: "Project Engineer", location: "Hyderabad", appliedDate: "", status: "Not Applied", ...deadline(-3), reminders: [60] },
    { ...base, id: 5, company: "Google", role: "Software Engineer", location: "Bengaluru", appliedDate: dateFromToday(-12), status: "Technical Interview",
      rounds: [makeRound("Online Assessment", -120, "Online", "", "Done"), makeRound("Technical Interview", 30, "Online", "https://meet.example.com/abc", "Revise DSA: trees, graphs, DP")] },
    { ...base, id: 6, company: "Microsoft", role: "Frontend Developer", location: "Hyderabad", appliedDate: dateFromToday(-20), status: "Online Assessment",
      rounds: [makeRound("Online Assessment", 50, "Online", "", "Practice JavaScript and CSS questions")] },
    { ...base, id: 7, company: "Infosys", role: "Systems Engineer", location: "Mysuru", appliedDate: dateFromToday(-30), status: "Selected",
      rounds: [makeRound("HR Interview", -200, "Offline", "Mysuru campus", "")] },
    { ...base, id: 8, company: "Amazon", role: "Web Developer", location: "Chennai", appliedDate: dateFromToday(-25), status: "Rejected" }
  ];
}

// NEW: make older saved data compatible with the new fields (migration)
function normalizeApplication(raw) {
  const oldStatusNames = { Assessment: "Online Assessment", Interview: "Technical Interview" };
  const status = oldStatusNames[raw.status] || raw.status;
  const app = {
    id: raw.id, company: raw.company, role: raw.role, location: raw.location || "", appliedDate: raw.appliedDate || "",
    status: STATUSES.includes(status) ? status : "Applied",
    deadlineDate: raw.deadlineDate || "", deadlineTime: raw.deadlineTime || "", applyLink: raw.applyLink || "",
    reminders: Array.isArray(raw.reminders) ? raw.reminders : [], rounds: Array.isArray(raw.rounds) ? raw.rounds : [],
    logoUrl: raw.logoUrl || "", eligibility: raw.eligibility || "", recruiter: raw.recruiter || "", jdLink: raw.jdLink || "", notes: raw.notes || ""
  };
  // The first version stored a single interviewDate. Convert it into a round.
  if (raw.interviewDate && app.rounds.length === 0) {
    app.rounds.push({ id: Math.random(), name: status === "Assessment" ? "Online Assessment" : "Interview", date: raw.interviewDate, time: "10:00", mode: "Online", place: "", prep: "" });
  }
  return app;
}

function loadApplications() {
  const savedText = localStorage.getItem(STORAGE_KEY);
  if (savedText === null) {
    // First visit ever: start with sample data so the demo looks alive
    const samples = getSampleApplications();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(samples));
    return samples;
  }
  try {
    return JSON.parse(savedText).map(normalizeApplication); // migrate old data if needed
  } catch (error) {
    return []; // saved data was corrupted, start fresh
  }
}

function saveApplications() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(applications));
}

// ---------- 4. Rendering ----------
function renderStats() {
  const countStatus = (status) => applications.filter((app) => app.status === status).length;
  document.getElementById("statTotal").textContent = applications.length;
  document.getElementById("statInterview").textContent = applications.filter((app) => app.status.includes("Interview")).length;
  document.getElementById("statOffer").textContent = countStatus("Selected");
  document.getElementById("statReject").textContent = countStatus("Rejected");
}

// Upcoming assessments and interviews: every future round of every active application, soonest first
function renderReminders() {
  const list = document.getElementById("reminderList");
  const now = Date.now();
  const upcoming = [];
  applications.forEach((app) => {
    if (FINISHED_STATUSES.includes(app.status)) return;
    app.rounds.forEach((round) => {
      const startsAt = makeDateTime(round.date, round.time).getTime();
      if (startsAt >= now) upcoming.push({ app: app, round: round, startsAt: startsAt });
    });
  });
  upcoming.sort((a, b) => a.startsAt - b.startsAt);

  if (upcoming.length === 0) {
    list.innerHTML = '<li style="border-left-color:var(--line)">No upcoming assessments or interviews. Add a round to an application to see it here.</li>';
    return;
  }
  list.innerHTML = upcoming.map((item) => {
    const msLeft = item.startsAt - now;
    return '<li>' + logoHtml(item.app) + '<div class="li-main"><strong>' + escapeHtml(item.app.company) + '</strong> – ' + escapeHtml(item.round.name) +
      '<small>' + escapeHtml(item.app.role) + ' · ' + formatDate(item.round.date) + ', ' + formatTime(item.round.time) + ' · ' + item.round.mode + placeHtml(item.round) + '</small></div>' +
      '<span class="when' + (msLeft < 86400000 ? " soon" : "") + '">' + formatCountdown(msLeft) + '</span></li>';
  }).join("");
}

// A meeting link becomes a clickable link; a venue is shown as plain text
function placeHtml(round) {
  if (!round.place) return "";
  if (safeUrl(round.place)) return ' · <a href="' + escapeHtml(safeUrl(round.place)) + '" target="_blank" rel="noopener noreferrer">Join link</a>';
  return " · " + escapeHtml(round.place);
}

// Return the applications that match the search box AND the status filter
function getVisibleApplications() {
  const searchText = document.getElementById("searchInput").value.trim().toLowerCase();
  const chosenStatus = document.getElementById("filterSelect").value;
  return applications.filter((app) => {
    const matchesSearch = app.company.toLowerCase().includes(searchText) || app.role.toLowerCase().includes(searchText);
    const matchesStatus = chosenStatus === "All" || app.status === chosenStatus;
    return matchesSearch && matchesStatus;
  });
}

function renderTable() {
  const visible = sortApplications(getVisibleApplications());
  const emptyMessage = document.getElementById("emptyMessage");

  document.getElementById("appTableBody").innerHTML = visible.map((app) =>
    '<tr>' +
      '<td class="company" data-label="Company"><div class="company-cell">' + logoHtml(app) + '<span>' + escapeHtml(app.company) + '</span></div></td>' +
      '<td data-label="Role"><span>' + escapeHtml(app.role) + deadlineHint(app) + '</span></td>' +
      '<td data-label="Location">' + escapeHtml(app.location) + '</td>' +
      '<td data-label="Applied">' + formatDate(app.appliedDate) + '</td>' +
      '<td data-label="Status"><span class="badge" style="--s:' + STATUS_COLORS[app.status] + '">' + app.status + '</span></td>' +
      '<td data-label="Actions"><div class="row-actions">' +
        '<button class="icon-btn" data-action="details" data-id="' + app.id + '">Details</button>' +
        '<button class="icon-btn" data-action="edit" data-id="' + app.id + '">Edit</button>' +
        '<button class="icon-btn delete" data-action="delete" data-id="' + app.id + '">Delete</button>' +
      '</div></td>' +
    '</tr>'
  ).join("");

  // Show a helpful message when there is nothing to display
  emptyMessage.hidden = visible.length > 0;
  if (visible.length === 0) {
    emptyMessage.textContent = applications.length === 0
      ? "No applications yet. Click “Add application” to track your first one."
      : "No applications match your search or filter.";
  }
}

// Analytics: a CSS conic-gradient donut + one progress bar per status
function renderAnalytics() {
  const total = applications.length;
  let startPercent = 0;
  const gradientParts = [];

  document.getElementById("statusBars").innerHTML = STATUSES.map((status) => {
    const count = applications.filter((app) => app.status === status).length;
    const percent = total === 0 ? 0 : (count / total) * 100;
    if (count > 0) {
      gradientParts.push(STATUS_COLORS[status] + " " + startPercent + "% " + (startPercent + percent) + "%");
      startPercent += percent;
    }
    return '<div><div class="bar-head"><span>' + status + '</span><span>' + count + ' (' + Math.round(percent) + '%)</span></div>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + percent + '%;background:' + STATUS_COLORS[status] + '"></div></div></div>';
  }).join("");

  document.getElementById("donut").style.background = total === 0 ? "var(--line)" : "conic-gradient(" + gradientParts.join(", ") + ")";
  document.getElementById("donutTotal").textContent = total;
}

function renderAll() {
  renderStats();
  renderDeadlines();
  renderReminders();
  renderTable();
  renderAnalytics();
  renderNotificationUI();
}

// ---------- 5. Navigation (sidebar) ----------
function showView(viewName) {
  document.querySelectorAll(".view").forEach((view) => view.classList.toggle("active", view.id === "view-" + viewName));
  document.querySelectorAll(".nav-link").forEach((link) => link.classList.toggle("active", link.dataset.view === viewName));
  document.getElementById("pageTitle").textContent = viewName.charAt(0).toUpperCase() + viewName.slice(1);
  closeSidebar();
}

function openSidebar() {
  document.getElementById("sidebar").classList.add("open");
  document.getElementById("backdrop").classList.add("show");
}
function closeSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("backdrop").classList.remove("show");
}

// ---------- 6. Toast message ----------
let toastTimer;
function showToast(message, duration = 2400) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), duration);
}

// ---------- 7. Modal form: add and edit ----------
const modal = document.getElementById("modal");
const byId = (id) => document.getElementById(id);
const fields = {
  company: byId("companyInput"), role: byId("roleInput"), location: byId("locationInput"),
  date: byId("dateInput"), status: byId("statusInput"),
  deadlineDate: byId("deadlineDateInput"), deadlineTime: byId("deadlineTimeInput"), applyLink: byId("applyLinkInput"),
  logo: byId("logoInput"), recruiter: byId("recruiterInput"), jdLink: byId("jdLinkInput"),
  eligibility: byId("eligibilityInput"), notes: byId("notesInput")
};
// The small "add a round" mini-form inside the modal
const roundFields = { name: byId("roundNameInput"), date: byId("roundDateInput"), time: byId("roundTimeInput"), mode: byId("roundModeInput"), place: byId("roundPlaceInput"), prep: byId("roundPrepInput") };

function clearErrors() {
  document.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
  Object.values(fields).forEach((input) => input.classList.remove("invalid"));
}

function clearRoundFields() {
  Object.values(roundFields).forEach((input) => { if (input.tagName !== "SELECT") input.value = ""; });
  roundFields.mode.value = "Online";
}

function openModal(application) {
  clearErrors();
  editingId = application ? application.id : null;
  byId("modalTitle").textContent = application ? "Edit application" : "Add application";
  // Fill the form: existing values when editing, blank defaults when adding
  fields.company.value = application ? application.company : "";
  fields.role.value = application ? application.role : "";
  fields.location.value = application ? application.location : "";
  fields.date.value = application ? application.appliedDate : toISODate(new Date());
  fields.status.value = application ? application.status : "Applied";
  fields.deadlineDate.value = application ? application.deadlineDate : "";
  fields.deadlineTime.value = application ? application.deadlineTime : "";
  fields.applyLink.value = application ? application.applyLink : "";
  fields.logo.value = application ? application.logoUrl : "";
  fields.recruiter.value = application ? application.recruiter : "";
  fields.jdLink.value = application ? application.jdLink : "";
  fields.eligibility.value = application ? application.eligibility : "";
  fields.notes.value = application ? application.notes : "";
  // Tick the saved reminder choices (or the defaults for a new application)
  const chosenReminders = application ? application.reminders : DEFAULT_REMINDERS;
  document.querySelectorAll(".reminder-check").forEach((box) => (box.checked = chosenReminders.includes(Number(box.value))));
  // Work on a COPY of the rounds, so Cancel does not change saved data
  formRounds = application ? application.rounds.map((round) => ({ ...round })) : [];
  clearRoundFields();
  renderRoundList();
  modal.classList.add("open");
  fields.company.focus();
}

function closeModal() {
  modal.classList.remove("open");
}

function setError(fieldName, message) {
  byId(fieldName + "Error").textContent = message;
  fields[fieldName].classList.add("invalid");
}

// ----- Rounds inside the form -----
function renderRoundList() {
  formRounds.sort((a, b) => makeDateTime(a.date, a.time) - makeDateTime(b.date, b.time));
  byId("roundList").innerHTML = formRounds.map((round) =>
    '<li><div><strong>' + escapeHtml(round.name) + '</strong><small>' + formatDate(round.date) + ', ' + formatTime(round.time) + ' · ' + round.mode +
    (round.place ? ' · ' + escapeHtml(round.place) : '') + (round.prep ? '<br>Prep: ' + escapeHtml(round.prep) : '') + '</small></div>' +
    '<button type="button" class="icon-btn delete" data-round-id="' + round.id + '">Remove</button></li>'
  ).join("");
}

function addRound() {
  const errorBox = byId("roundError");
  const name = roundFields.name.value.trim();
  const place = roundFields.place.value.trim();
  errorBox.textContent = "";
  if (name.length < 2) { errorBox.textContent = "Enter a round name, e.g. “Technical Interview”."; return; }
  if (!roundFields.date.value || !roundFields.time.value) { errorBox.textContent = "Choose the round date and exact time."; return; }
  if (roundFields.mode.value === "Online" && place && !safeUrl(place)) { errorBox.textContent = "For online rounds, enter a link starting with http:// or https://, or leave it empty."; return; }
  formRounds.push({ id: Date.now(), name: name, date: roundFields.date.value, time: roundFields.time.value, mode: roundFields.mode.value, place: place, prep: roundFields.prep.value.trim() });
  clearRoundFields();
  renderRoundList();
}

// Check every input. Returns true only when everything is valid.
function validateForm() {
  clearErrors();
  let isValid = true;
  const notApplied = fields.status.value === "Not Applied";

  if (fields.company.value.trim().length < 2) { setError("company", "Enter a company name (at least 2 characters)."); isValid = false; }
  if (fields.role.value.trim().length < 2) { setError("role", "Enter a job role (at least 2 characters)."); isValid = false; }
  if (fields.location.value.trim().length < 2) { setError("location", "Enter a location, or “Remote”."); isValid = false; }

  // The application date is only needed once you have actually applied
  if (!fields.date.value) {
    if (!notApplied) { setError("date", "Choose the application date."); isValid = false; }
  } else if (fields.date.value > toISODate(new Date())) {
    setError("date", "Application date cannot be in the future."); isValid = false;
  }

  // The deadline needs BOTH a date and an exact time
  if (fields.deadlineDate.value && !fields.deadlineTime.value) { setError("deadlineTime", "Enter the exact deadline time."); isValid = false; }
  if (!fields.deadlineDate.value && fields.deadlineTime.value) { setError("deadlineDate", "Choose the last date to apply."); isValid = false; }

  // Optional links must be real http/https links
  ["applyLink", "jdLink", "logo"].forEach((name) => {
    const value = fields[name].value.trim();
    if (value && !safeUrl(value)) { setError(name, "Enter a full link starting with http:// or https://"); isValid = false; }
  });

  // Typed a round but forgot to press "Add round"?
  if (roundFields.name.value.trim() || roundFields.place.value.trim() || roundFields.prep.value.trim()) {
    byId("roundError").textContent = "Click “Add round” to keep this round, or clear its fields."; isValid = false;
  }
  return isValid;
}

// Save: creates a new application, or updates the one being edited
function handleFormSubmit(event) {
  event.preventDefault(); // stop the page from reloading
  if (!validateForm()) return;

  const formData = {
    company: fields.company.value.trim(),
    role: fields.role.value.trim(),
    location: fields.location.value.trim(),
    appliedDate: fields.date.value,
    status: fields.status.value,
    deadlineDate: fields.deadlineDate.value,
    deadlineTime: fields.deadlineDate.value ? fields.deadlineTime.value : "",
    applyLink: fields.applyLink.value.trim(),
    // Reminder choices only matter when a deadline exists
    reminders: fields.deadlineDate.value ? Array.from(document.querySelectorAll(".reminder-check:checked")).map((box) => Number(box.value)) : [],
    rounds: formRounds,
    logoUrl: fields.logo.value.trim(),
    recruiter: fields.recruiter.value.trim(),
    jdLink: fields.jdLink.value.trim(),
    eligibility: fields.eligibility.value.trim(),
    notes: fields.notes.value.trim()
  };

  if (editingId === null) {
    applications.push({ id: Date.now(), ...formData }); // Date.now() gives a unique id
    showToast("Application added");
  } else {
    applications = applications.map((app) => (app.id === editingId ? { ...app, ...formData } : app));
    showToast("Application updated");
  }
  saveApplications();
  renderAll();
  checkReminders(); // a reminder may already be due for the new deadline
  closeModal();
}

// ---------- 8. Delete and data actions ----------
function deleteApplication(id) {
  const app = applications.find((item) => item.id === id);
  if (!app || !confirm("Delete your application to " + app.company + "?")) return;
  applications = applications.filter((item) => item.id !== id); // keep everything except this one
  saveApplications();
  renderAll();
  showToast("Application deleted");
}

function clearAllData() {
  if (applications.length === 0) { showToast("There is no data to clear"); return; }
  if (!confirm("Remove all applications? This cannot be undone.")) return;
  applications = [];
  resetNotificationData();
  saveApplications();
  renderAll();
  showToast("All data cleared");
}

function loadSampleData() {
  if (applications.length > 0 && !confirm("This replaces your current applications with sample data. Continue?")) return;
  applications = getSampleApplications();
  resetNotificationData();
  saveApplications();
  renderAll();
  showToast("Sample data loaded");
}

// =========================================================
// NEW FEATURES (ApplyTrack)
// =========================================================

// ---------- A. Logos ----------
// A custom logo URL wins. Otherwise a few well-known company names get a small icon.
function getLogoUrl(app) {
  const custom = safeUrl(app.logoUrl);
  if (custom) return custom;
  const domain = KNOWN_COMPANY_DOMAINS[app.company.trim().toLowerCase()];
  return domain ? "https://www.google.com/s2/favicons?domain=" + domain + "&sz=64" : "";
}

function getInitials(name) {
  const words = name.trim().split(/\s+/);
  return (words[0][0] + (words[1] ? words[1][0] : "")).toUpperCase();
}

function logoHtml(app) {
  const initials = escapeHtml(getInitials(app.company));
  const url = getLogoUrl(app);
  if (!url) return '<span class="logo logo-fallback">' + initials + '</span>';
  return '<span class="logo"><img src="' + escapeHtml(url) + '" alt="" loading="lazy" data-initials="' + initials + '"></span>';
}

// If a logo fails to load, replace it with the company initials. (Image "error" events do not bubble, so we listen in the capture phase.)
document.addEventListener("error", (event) => {
  const image = event.target;
  if (image.tagName === "IMG" && image.dataset.initials) {
    image.parentElement.classList.add("logo-fallback");
    image.parentElement.textContent = image.dataset.initials;
  }
}, true);

// ---------- B. Deadlines ----------
function getDeadlineTime(app) {
  return makeDateTime(app.deadlineDate, app.deadlineTime).getTime();
}

// Green: > 24h, Orange: < 24h, Red: < 3h, Grey: expired
function getDeadlineColor(msLeft) {
  if (msLeft <= 0) return "grey";
  if (msLeft < 3 * 3600000) return "red";
  if (msLeft < 24 * 3600000) return "orange";
  return "green";
}

function deadlineHint(app) {
  if (!app.deadlineDate) return "";
  return '<small class="muted-line">Deadline: ' + formatDate(app.deadlineDate) + ', ' + formatTime(app.deadlineTime) + '</small>';
}

// Dashboard list: applications that still need to be submitted. Nearest first, expired ones last.
function renderDeadlines() {
  const now = Date.now();
  const items = applications
    .filter((app) => app.deadlineDate && app.status === "Not Applied")
    .map((app) => ({ app: app, at: getDeadlineTime(app) }))
    .sort((a, b) => ((a.at < now) - (b.at < now)) || (a.at - b.at));

  byId("deadlineList").innerHTML = items.length === 0
    ? '<li class="notif-empty">No pending deadlines. Add “Last date to apply” to an application and it will appear here.</li>'
    : items.map((item) => {
        const msLeft = item.at - now;
        const link = safeUrl(item.app.applyLink);
        return '<li class="deadline-item dl-' + getDeadlineColor(msLeft) + '">' + logoHtml(item.app) +
          '<div class="dl-main"><strong>' + escapeHtml(item.app.company) + '</strong> – ' + escapeHtml(item.app.role) +
          '<small>' + formatDate(item.app.deadlineDate) + ', ' + formatTime(item.app.deadlineTime) + '</small></div>' +
          '<span class="badge" style="--s:' + STATUS_COLORS[item.app.status] + '">' + item.app.status + '</span>' +
          '<span class="countdown">' + formatCountdown(msLeft) + '</span>' +
          '<div class="dl-actions">' + (link ? '<a class="icon-btn" href="' + escapeHtml(link) + '" target="_blank" rel="noopener noreferrer">Apply</a>' : '') +
          '<button class="icon-btn" data-action="submit" data-id="' + item.app.id + '">Mark submitted</button></div></li>';
      }).join("");
}

// "Mark as submitted": the student has applied, so reminders stop
function markSubmitted(id) {
  const app = applications.find((item) => item.id === id);
  if (!app || app.status !== "Not Applied") return;
  app.status = "Applied";
  if (!app.appliedDate) app.appliedDate = toISODate(new Date());
  saveApplications();
  renderAll();
  if (byId("detailsModal").classList.contains("open")) showDetails(id);
  showToast("Marked as submitted: " + app.company);
}

function updateStatus(id, newStatus) {
  const app = applications.find((item) => item.id === id);
  if (!app) return;
  app.status = newStatus;
  if (newStatus !== "Not Applied" && !app.appliedDate) app.appliedDate = toISODate(new Date());
  saveApplications();
  renderAll();
  showDetails(id);
  showToast("Status updated to " + newStatus);
}

// ---------- C. Reminder engine ----------
function loadList(key) {
  try { return JSON.parse(localStorage.getItem(key)) || []; } catch (error) { return []; }
}
function saveList(key, list) {
  localStorage.setItem(key, JSON.stringify(list));
}
function resetNotificationData() {
  localStorage.removeItem(NOTIFIED_KEY);
  localStorage.removeItem(NOTIFICATIONS_KEY);
}

// Interview or assessment? (guessed from the round name)
function roundKind(name) {
  return /assess|test|online|coding|aptitude/i.test(name) ? "Assessment" : "Interview";
}

// Everything that can trigger a reminder: pending deadlines and future rounds
function getReminderTargets() {
  const targets = [];
  applications.forEach((app) => {
    if (app.deadlineDate && app.status === "Not Applied") {
      const at = getDeadlineTime(app);
      targets.push({ app: app, kind: "Deadline", at: at, minutesList: app.reminders, keyBase: "d|" + app.id + "|" + at, text: "Application deadline" });
    }
    if (!FINISHED_STATUSES.includes(app.status)) {
      app.rounds.forEach((round) => {
        const at = makeDateTime(round.date, round.time).getTime();
        targets.push({ app: app, kind: roundKind(round.name), at: at, minutesList: ROUND_REMINDERS, keyBase: "r|" + round.id + "|" + at, text: round.name });
      });
    }
  });
  return targets;
}

// Runs on page load and every 30 seconds while the app is open.
function checkReminders() {
  const now = Date.now();
  const notified = loadList(NOTIFIED_KEY);
  let somethingNew = false;

  getReminderTargets().forEach((target) => {
    if (target.at <= now) return; // already passed
    // Reminders whose time has arrived and that we have NOT shown yet
    const due = target.minutesList.filter((minutes) => now >= target.at - minutes * 60000 && !notified.includes(target.keyBase + "|" + minutes));
    if (due.length === 0) return;
    due.forEach((minutes) => notified.push(target.keyBase + "|" + minutes)); // remember them: no duplicates
    showReminder(target, Math.min(...due), now);
    somethingNew = true;
  });

  if (somethingNew) {
    saveList(NOTIFIED_KEY, notified);
    renderNotificationUI();
  }
}

function showReminder(target, minutes, now) {
  const when = target.at === 0 ? "" : formatDate(toISODate(new Date(target.at))) + ", " + formatTime(String(new Date(target.at).getHours()).padStart(2, "0") + ":" + String(new Date(target.at).getMinutes()).padStart(2, "0"));
  const title = target.app.company + " – " + target.app.role;
  const body = target.text + " · " + formatCountdown(target.at - now) + " (" + when + ")";

  // 1) Save it in the notification center
  const list = loadList(NOTIFICATIONS_KEY);
  list.unshift({ id: Date.now() + Math.random(), appId: target.app.id, kind: target.kind, title: title, body: body, createdAt: now, read: false });
  saveList(NOTIFICATIONS_KEY, list.slice(0, 50));

  // 2) Show an in-app toast
  showToast("⏰ " + title + " · " + body, 7000);

  // 3) Show a browser notification if the user allowed it
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      const popup = new Notification(title, { body: body, tag: target.keyBase + "|" + minutes });
      popup.onclick = () => { window.focus(); popup.close(); };
    } catch (error) { /* some mobile browsers block this; the in-app alert still works */ }
  }
}

// ---------- D. Notification center ----------
function renderNotificationUI() {
  const list = loadList(NOTIFICATIONS_KEY);
  const unread = list.filter((item) => !item.read).length;
  byId("bellCount").textContent = unread;
  byId("bellCount").hidden = unread === 0;

  byId("notifList").innerHTML = list.length === 0 ? '<li class="notif-empty">No reminders yet.</li>' : list.map((item) => {
    const app = applications.find((a) => a.id === item.appId);
    const canSubmit = item.kind === "Deadline" && app && app.status === "Not Applied";
    return '<li class="notif-item' + (item.read ? '' : ' unread') + '"><span class="tag">' + item.kind + '</span><strong>' + escapeHtml(item.title) + '</strong>' +
      '<small>' + escapeHtml(item.body) + '</small><div class="notif-actions">' +
      (item.read ? '' : '<button class="link-btn" data-action="read" data-id="' + item.id + '">Mark read</button>') +
      (canSubmit ? '<button class="link-btn" data-action="submit" data-id="' + app.id + '">Mark submitted</button>' : '') + '</div></li>';
  }).join("");

  // "Coming up": live list of the next 7 days
  const now = Date.now();
  const soon = getReminderTargets().filter((t) => t.at > now && t.at - now < 7 * 86400000).sort((a, b) => a.at - b.at);
  byId("comingUpList").innerHTML = soon.length === 0 ? '<li class="notif-empty">Nothing in the next 7 days.</li>' : soon.map((t) =>
    '<li class="notif-item"><span class="tag">' + t.kind + '</span><strong>' + escapeHtml(t.app.company) + '</strong><small>' + escapeHtml(t.text) + ' · ' + formatCountdown(t.at - now) + '</small></li>').join("");

  // Permission box: browsers only allow asking after a click, so we use a button
  let permissionHtml;
  if (!("Notification" in window)) permissionHtml = "This browser does not support desktop notifications. In-app alerts still work.";
  else if (Notification.permission === "granted") permissionHtml = "✅ Browser notifications are on.";
  else if (Notification.permission === "denied") permissionHtml = "Browser notifications are blocked. Allow them in your browser’s site settings to turn them on.";
  else permissionHtml = '<button class="btn primary small" data-action="enable-notif">Enable browser notifications</button>';
  byId("permissionBox").innerHTML = permissionHtml + "<p>Reminders are checked while ApplyTrack is open in a browser tab. They cannot be shown when the browser is completely closed.</p>";
}

function markNotificationRead(id) {
  const list = loadList(NOTIFICATIONS_KEY);
  list.forEach((item) => { if (String(item.id) === String(id)) item.read = true; });
  saveList(NOTIFICATIONS_KEY, list);
  renderNotificationUI();
}

function markAllRead() {
  const list = loadList(NOTIFICATIONS_KEY);
  list.forEach((item) => (item.read = true));
  saveList(NOTIFICATIONS_KEY, list);
  renderNotificationUI();
}

function enableBrowserNotifications() {
  if (!("Notification" in window)) return;
  Notification.requestPermission().then(renderNotificationUI); // the browser shows its own permission prompt
}

// ---------- E. Progress timeline and details ----------
// Which stage has the application reached? 0 Applied, 1 Assessment, 2 Interview, 3 Selected, -1 not applied
function getProgressIndex(app) {
  const status = app.status;
  if (status === "Not Applied") return -1;
  if (status === "Applied") return 0;
  if (status === "Online Assessment") return 1;
  if (status.includes("Interview")) return 2;
  if (status === "Selected") return 3;
  // Rejected / Withdrawn: look at the rounds to see how far it got
  let stage = 0;
  app.rounds.forEach((round) => { stage = Math.max(stage, roundKind(round.name) === "Interview" ? 2 : 1); });
  return stage;
}

function renderTimeline(app) {
  const reached = getProgressIndex(app);
  const ended = FINISHED_STATUSES.includes(app.status);
  const steps = ["Applied", "Assessment", "Interview"].map((label, index) => {
    let css = "";
    if (index < reached) css = "done";
    else if (index === reached) css = ended && app.status !== "Selected" ? "done" : "current";
    return '<li class="step ' + css + '"><span class="dot"></span>' + label + '</li>';
  });
  const finalCss = { Selected: "done selected", Rejected: "rejected", Withdrawn: "withdrawn" }[app.status] || "";
  steps.push('<li class="step ' + finalCss + '"><span class="dot"></span>' + (ended ? app.status : "Selected") + '</li>');
  return '<ol class="timeline">' + steps.join("") + '</ol>';
}

function noteBlock(title, text) {
  return text ? '<div class="note-block"><b>' + title + '</b><p>' + escapeHtml(text) + '</p></div>' : "";
}

function showDetails(id) {
  const app = applications.find((item) => item.id === id);
  if (!app) return;
  const now = Date.now();
  let deadlineText = "Not set";
  if (app.deadlineDate) {
    const msLeft = getDeadlineTime(app) - now;
    deadlineText = formatDate(app.deadlineDate) + ", " + formatTime(app.deadlineTime) +
      (app.status === "Not Applied" ? ' <span class="countdown dl-' + getDeadlineColor(msLeft) + '">' + formatCountdown(msLeft) + '</span>' : "");
  }
  const applyLink = safeUrl(app.applyLink);
  const jdLink = safeUrl(app.jdLink);
  const rounds = [...app.rounds].sort((a, b) => makeDateTime(a.date, a.time) - makeDateTime(b.date, b.time));
  const roundsHtml = rounds.length === 0 ? '<p class="notif-empty">No rounds scheduled yet. Use Edit to add one.</p>' :
    '<ul class="round-list">' + rounds.map((round) => {
      const msLeft = makeDateTime(round.date, round.time).getTime() - now;
      return '<li><div><strong>' + escapeHtml(round.name) + '</strong><small>' + formatDate(round.date) + ', ' + formatTime(round.time) + ' · ' + round.mode + placeHtml(round) +
        (round.prep ? '<br>Prep: ' + escapeHtml(round.prep) : '') + '</small></div><span class="when' + (msLeft > 0 && msLeft < 86400000 ? " soon" : "") + '">' + (msLeft > 0 ? formatCountdown(msLeft) : "Completed") + '</span></li>';
    }).join("") + '</ul>';

  byId("detailsBody").innerHTML =
    '<div class="detail-head">' + logoHtml(app) + '<div><h2>' + escapeHtml(app.company) + '</h2><small>' + escapeHtml(app.role) + ' · ' + escapeHtml(app.location) + '</small></div></div>' +
    '<h3 class="form-section">Recruitment progress</h3>' + renderTimeline(app) +
    '<div class="detail-grid detail-body"><div><span>Status</span><select id="detailsStatus" data-id="' + app.id + '">' +
      STATUSES.map((s) => '<option' + (s === app.status ? ' selected' : '') + '>' + s + '</option>').join("") + '</select></div>' +
    '<div><span>Applied on</span>' + formatDate(app.appliedDate) + '</div>' +
    '<div><span>Application deadline</span>' + deadlineText + '</div>' +
    '<div><span>Application link</span>' + (applyLink ? '<a href="' + escapeHtml(applyLink) + '" target="_blank" rel="noopener noreferrer">Open link</a>' : "—") + '</div></div>' +
    '<h3 class="form-section">Assessments &amp; interviews</h3>' + roundsHtml +
    '<h3 class="form-section">Notes</h3>' +
    noteBlock("Eligibility criteria", app.eligibility) + noteBlock("Recruiter information", app.recruiter) +
    (jdLink ? '<div class="note-block detail-body"><b>Job description</b><a href="' + escapeHtml(jdLink) + '" target="_blank" rel="noopener noreferrer">Open job description</a></div>' : "") +
    noteBlock("Personal notes", app.notes) +
    '<div class="modal-actions">' +
      (app.status === "Not Applied" ? '<button class="btn" data-action="submit" data-id="' + app.id + '">Mark submitted</button>' : "") +
      '<button class="btn" data-action="edit-from-details" data-id="' + app.id + '">Edit</button>' +
      '<button class="btn primary" data-action="close-details">Close</button></div>';
  byId("detailsModal").classList.add("open");
}

function closeDetails() {
  byId("detailsModal").classList.remove("open");
}

// ---------- F. Sorting ----------
function sortApplications(list) {
  const choice = byId("sortSelect").value;
  const now = Date.now();
  const sorted = [...list]; // copy, so the original array keeps its order
  if (choice === "oldest") sorted.sort((a, b) => (a.appliedDate || "9999").localeCompare(b.appliedDate || "9999"));
  else if (choice === "company") sorted.sort((a, b) => a.company.localeCompare(b.company, undefined, { sensitivity: "base" }));
  else if (choice === "deadline") {
    // upcoming deadlines first, then expired ones, then applications without a deadline
    const sortKey = (app) => !app.deadlineDate ? 2e15 : getDeadlineTime(app) < now ? 1e15 + getDeadlineTime(app) : getDeadlineTime(app);
    sorted.sort((a, b) => sortKey(a) - sortKey(b));
  } else sorted.sort((a, b) => (b.appliedDate || "").localeCompare(a.appliedDate || "")); // latest first
  return sorted;
}

// ---------- G. CSV export ----------
// Wrap every value in quotes and double any quotes inside. A leading ' stops Excel from running text like =SUM() as a formula.
function csvCell(value) {
  let text = String(value === undefined || value === null ? "" : value);
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

function exportCsv() {
  if (applications.length === 0) { showToast("Nothing to export yet"); return; }
  const header = ["Company", "Role", "Location", "Status", "Application date", "Deadline date", "Deadline time", "Application link", "Reminders", "Rounds", "Eligibility", "Recruiter", "Job description link", "Personal notes"];
  const rows = applications.map((app) => [
    app.company, app.role, app.location, app.status, app.appliedDate, app.deadlineDate, formatTime(app.deadlineTime), app.applyLink,
    app.reminders.map((minutes) => REMINDER_LABELS[minutes]).join("; "),
    app.rounds.map((round) => round.name + " (" + round.date + " " + formatTime(round.time) + ", " + round.mode + (round.place ? ", " + round.place : "") + ")").join("; "),
    app.eligibility, app.recruiter, app.jdLink, app.notes
  ]);
  const csvText = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  // "\uFEFF" (BOM) makes Excel read accents and symbols correctly
  const file = new Blob(["\uFEFF" + csvText], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "applytrack-applications-" + toISODate(new Date()) + ".csv";
  link.click();
  URL.revokeObjectURL(link.href);
  showToast("CSV downloaded");
}

// ---------- H. Fill the status dropdowns (one list used everywhere) ----------
function fillStatusOptions() {
  STATUSES.forEach((status) => {
    byId("filterSelect").add(new Option(status, status));
    byId("statusInput").add(new Option(status, status));
  });
}

// ---------- 9. Event listeners ----------
document.querySelectorAll(".nav-link").forEach((link) => link.addEventListener("click", () => showView(link.dataset.view)));
document.getElementById("menuBtn").addEventListener("click", openSidebar);
document.getElementById("backdrop").addEventListener("click", closeSidebar);
document.getElementById("addBtn").addEventListener("click", () => openModal(null));
document.getElementById("cancelBtn").addEventListener("click", closeModal);
document.getElementById("appForm").addEventListener("submit", handleFormSubmit);
document.getElementById("searchInput").addEventListener("input", renderTable);
document.getElementById("filterSelect").addEventListener("change", renderTable);
document.getElementById("clearAllBtn").addEventListener("click", clearAllData);
document.getElementById("loadSampleBtn").addEventListener("click", loadSampleData);

// Click on the dark area outside the form closes the modal; Escape key too
modal.addEventListener("click", (event) => { if (event.target === modal) closeModal(); });
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") { closeModal(); closeDetails(); byId("notifPanel").hidden = true; }
});

// Event delegation: ONE listener on the table body handles every Edit/Delete button,
// including rows that are created later.
document.getElementById("appTableBody").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const id = Number(button.dataset.id);
  if (button.dataset.action === "edit") openModal(applications.find((app) => app.id === id));
  if (button.dataset.action === "delete") deleteApplication(id);
});

// ---------- 10. New listeners and start-up ----------
byId("sortSelect").addEventListener("change", renderTable);
byId("exportBtn").addEventListener("click", exportCsv);
byId("addRoundBtn").addEventListener("click", addRound);
byId("bellBtn").addEventListener("click", () => { byId("notifPanel").hidden = !byId("notifPanel").hidden; renderNotificationUI(); });
byId("detailsModal").addEventListener("click", (event) => { if (event.target === byId("detailsModal")) closeDetails(); });

// Remove a round from the form
byId("roundList").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-round-id]");
  if (!button) return;
  formRounds = formRounds.filter((round) => String(round.id) !== button.dataset.roundId);
  renderRoundList();
});

// One click listener for all new buttons (they carry a data-action attribute)
document.addEventListener("click", (event) => {
  // Clicking outside the notification panel closes it
  if (!event.target.closest(".bell-wrap")) byId("notifPanel").hidden = true;
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  const id = Number(button.dataset.id);
  if (action === "details") showDetails(id);
  if (action === "submit") markSubmitted(id);
  if (action === "close-details") closeDetails();
  if (action === "edit-from-details") { closeDetails(); openModal(applications.find((app) => app.id === id)); }
  if (action === "read") markNotificationRead(button.dataset.id);
  if (action === "read-all") markAllRead();
  if (action === "enable-notif") enableBrowserNotifications();
});

// Changing the status dropdown inside the details window
document.addEventListener("change", (event) => {
  if (event.target.id === "detailsStatus") updateStatus(Number(event.target.dataset.id), event.target.value);
});

// Start: fill dropdowns, draw everything, check reminders now and then every 30 seconds
fillStatusOptions();
renderAll();
checkReminders();
setInterval(() => { checkReminders(); renderDeadlines(); renderReminders(); renderNotificationUI(); }, 30000);
// When you return to the tab, check immediately (timers can be slowed down in background tabs)
document.addEventListener("visibilitychange", () => { if (!document.hidden) { checkReminders(); renderAll(); } });
