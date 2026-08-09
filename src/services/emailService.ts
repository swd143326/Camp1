import nodemailer from "nodemailer";
import { prisma } from "../config/prisma";
import { env } from "../config/env";
import { Booking, BookingAddOn, EmailTemplateKey } from "@prisma/client";

const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_PORT === 465,
  auth: env.SMTP_USER
    ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }
    : undefined,
});

function renderTemplate(template: string, variables: Record<string, string>): string {
  return template.replace(/{{\s*(\w+)\s*}}/g, (_match, key) => variables[key] ?? "");
}

async function getActiveTemplate(key: EmailTemplateKey) {
  const template = await prisma.emailTemplate.findUnique({ where: { key } });
  if (!template || !template.isActive) return null;
  return template;
}

async function sendMail(to: string, subject: string, html: string) {
  if (!to) return;
  await transporter.sendMail({
    from: env.MAIL_FROM,
    to,
    subject,
    html,
  });
}

function formatAddOnsListHtml(addOns: BookingAddOn[]): string {
  if (addOns.length === 0) return "<p>لا توجد إضافات مختارة.</p>";
  const rows = addOns
    .map(
      (a) =>
        `<li>${a.nameSnapshot} × ${a.quantity} = ${a.lineTotal.toString()} ريال</li>`
    )
    .join("");
  return `<ul>${rows}</ul>`;
}

function bookingToVariables(booking: Booking & { addOns: BookingAddOn[] }): Record<string, string> {
  return {
    customerName: booking.customerName,
    bookingId: booking.id,
    bookingDate: booking.date.toISOString().slice(0, 10),
    nightNetPrice: booking.nightNetPrice.toString(),
    depositAmount: booking.depositAmount.toString(),
    remainingOnArrival: booking.remainingOnArrival.toString(),
    addonsTotal: booking.addonsTotal.toString(),
    addonsListHtml: formatAddOnsListHtml(booking.addOns),
    insuranceAmount: booking.insuranceAmount.toString(),
    electronicTotal: booking.electronicTotal.toString(),
    campWebsiteUrl: env.APP_BASE_URL,
  };
}

export async function sendBookingConfirmationEmail(
  booking: Booking & { addOns: BookingAddOn[] }
) {
  const template = await getActiveTemplate("BOOKING_CONFIRMATION");
  if (!template || !booking.customerEmail) return;

  const variables = bookingToVariables(booking);
  const subject = renderTemplate(template.subject, variables);
  const html = renderTemplate(template.bodyHtml, variables);

  await sendMail(booking.customerEmail, subject, html);
}

export async function sendBookingCancellationEmail(
  booking: Booking & { addOns: BookingAddOn[] }
) {
  const template = await getActiveTemplate("BOOKING_CANCELLATION");
  if (!template || !booking.customerEmail) return;

  const variables = bookingToVariables(booking);
  const subject = renderTemplate(template.subject, variables);
  const html = renderTemplate(template.bodyHtml, variables);

  await sendMail(booking.customerEmail, subject, html);
}

export async function sendAdminNewBookingAlertEmail(
  booking: Booking & { addOns: BookingAddOn[] }
) {
  const template = await getActiveTemplate("ADMIN_NEW_BOOKING_ALERT");
  if (!template || !env.ADMIN_ALERT_EMAIL) return;

  const variables = bookingToVariables(booking);
  const subject = renderTemplate(template.subject, variables);
  const html = renderTemplate(template.bodyHtml, variables);

  await sendMail(env.ADMIN_ALERT_EMAIL, subject, html);
}
