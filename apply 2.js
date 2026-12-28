// Vercel serverless function: sends a confirmation email to the applicant
// and a notification email to the LeadNetworkMedia team, using Gmail SMTP.
// Required environment variables (Vercel > Settings > Environment Variables):
//   GMAIL_USER          leadnetworkmedia@gmail.com
//   GMAIL_APP_PASSWORD  a Google "App password" (16 characters), NOT your normal password
// Optional: SITE_URL (where agreement.html lives), CRM_URL (CRM login), TEAM_EMAIL
const nodemailer = require("nodemailer");

const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (s, n) => String(s == null ? "" : s).replace(/[\r\n]+/g, " ").trim().slice(0, n);
const clipBlock = (s, n) => String(s == null ? "" : s).trim().slice(0, n);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  let b = req.body;
  try { if (typeof b === "string") b = JSON.parse(b || "{}"); } catch (_) { b = {}; }
  b = b || {};

  if (b.hp) return res.status(200).json({ ok: true }); // honeypot: bots fill this field

  const type = ["publisher", "offer", "meeting"].includes(b.type) ? b.type : "publisher";
  const name = clip(b.name, 120);
  const email = clip(b.email, 200).toLowerCase();
  if (!name || !EMAIL_RE.test(email)) return res.status(400).json({ error: "Name and a valid email are required." });

  const user = process.env.GMAIL_USER, pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) return res.status(500).json({ error: "Email is not configured." });

  const SITE = (process.env.SITE_URL || "https://leadnetworkmedia.app").replace(/\/$/, "");
  const CRM = process.env.CRM_URL || "https://leadnetworkmedia.app";
  const TEAM = process.env.TEAM_EMAIL || user;
  const agreementUrl = `${SITE}/agreement.html?name=${encodeURIComponent(name)}&email=${encodeURIComponent(email)}`;

  const offer = clip(b.offer, 160);
  const when = clip(b.when, 120);
  const fields = {
    publisher: [["Traffic source", clip(b.traffic, 80)], ["Phone", clip(b.phone, 40)], ["Website / business", clip(b.website, 200)], ["About their traffic", clipBlock(b.about, 2000)]],
    offer: [["Offer", offer]],
    meeting: [["Requested time", when]],
  }[type];

  const subjects = {
    publisher: "We received your publisher application | LeadNetworkMedia",
    offer: `We received your application${offer ? " for " + offer : ""} | LeadNetworkMedia`,
    meeting: "We received your meeting request | LeadNetworkMedia",
  };
  const intro = {
    publisher: "Thank you for applying to the LeadNetworkMedia pay-per-call network. We have received your application and our team will review it and email you.",
    offer: `Thank you for applying${offer ? " for <strong>" + esc(offer) + "</strong>" : ""}. We have received your application and our team will review it and email you.`,
    meeting: `We have received your meeting request${when ? " for <strong>" + esc(when) + "</strong>" : ""}. This time is a request, not a confirmed booking. Our team will confirm by email.`,
  }[type];

  const agreementBlock = type === "meeting" ? "" :
    `<p><strong>While you wait</strong></p>
     <p>Please read our Master Publisher Agreement: <a href="${esc(agreementUrl)}">${esc(agreementUrl.split("?")[0])}</a></p>
     <p>Publisher login: <a href="${esc(CRM)}">${esc(CRM)}</a></p>`;

  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1b2b45;max-width:560px">
    <p>Hi ${esc(name)},</p><p>${intro}</p>${agreementBlock}
    <p>Questions? Reply to this email or call +1 (888) 913-9421.</p>
    <p>LeadNetworkMedia LLC<br>30 N Gould St, Ste R, Sheridan, WY 82801, USA</p></div>`;
  const text = `Hi ${name},\n\n${intro.replace(/<[^>]+>/g, "")}\n\n` +
    (type === "meeting" ? "" : `Master Publisher Agreement: ${agreementUrl}\nPublisher login: ${CRM}\n\n`) +
    `Questions? Reply to this email or call +1 (888) 913-9421.\n\nLeadNetworkMedia LLC`;

  const rows = [["Type", type], ["Name", name], ["Email", email], ...fields].filter(r => r[1]);
  const teamHtml = `<table cellpadding="6" style="font-family:Arial,sans-serif;font-size:14px;border-collapse:collapse">${rows.map(r => `<tr><td style="color:#667;vertical-align:top"><strong>${esc(r[0])}</strong></td><td>${esc(r[1]).replace(/\n/g, "<br>")}</td></tr>`).join("")}</table>`;

  const transporter = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
  const from = `"LeadNetworkMedia" <${user}>`;

  const [toApplicant, toTeam] = await Promise.allSettled([
    transporter.sendMail({ from, to: email, replyTo: TEAM, subject: subjects[type], html, text }),
    transporter.sendMail({ from, to: TEAM, replyTo: email, subject: `New ${type} request: ${name}`, html: teamHtml }),
  ]);
  if (toApplicant.status === "rejected") console.error("applicant mail failed", toApplicant.reason && toApplicant.reason.message);
  if (toTeam.status === "rejected") console.error("team mail failed", toTeam.reason && toTeam.reason.message);

  if (toTeam.status === "rejected" && toApplicant.status === "rejected") return res.status(502).json({ error: "Could not send email." });
  return res.status(200).json({ ok: true, confirmation_sent: toApplicant.status === "fulfilled" });
};
