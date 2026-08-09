import dotenv from "dotenv";
dotenv.config();

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`متغير البيئة مفقود: ${name}. تأكد من ضبطه في ملف .env`);
  }
  return value;
}

export const env = {
  PORT: Number(process.env.PORT || 4000),
  DATABASE_URL: required("DATABASE_URL"),

  TAP_SECRET_KEY: required("TAP_SECRET_KEY"),
  TAP_PUBLIC_KEY: process.env.TAP_PUBLIC_KEY || "",
  TAP_WEBHOOK_SECRET: process.env.TAP_WEBHOOK_SECRET || "",
  TAP_BASE_URL: process.env.TAP_BASE_URL || "https://api.tap.company/v2",

  APP_BASE_URL: process.env.APP_BASE_URL || "http://localhost:3000",
  FRONTEND_ORIGIN: process.env.FRONTEND_ORIGIN || "http://localhost:3000",

  JWT_SECRET: process.env.JWT_SECRET || "change-me-in-production",

  SMTP_HOST: process.env.SMTP_HOST || "smtp.sendgrid.net",
  SMTP_PORT: Number(process.env.SMTP_PORT || 587),
  SMTP_USER: process.env.SMTP_USER || "",
  SMTP_PASSWORD: process.env.SMTP_PASSWORD || "",
  MAIL_FROM: process.env.MAIL_FROM || "no-reply@wahad-camp.com",
  ADMIN_ALERT_EMAIL: process.env.ADMIN_ALERT_EMAIL || "",
};
