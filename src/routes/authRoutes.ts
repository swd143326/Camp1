import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { env } from "../config/env";

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const failedAttempts = new Map<string, { count: number; lockedUntil: number | null }>();
const MAX_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

function isLocked(email: string): boolean {
  const entry = failedAttempts.get(email);
  if (!entry?.lockedUntil) return false;
  if (Date.now() > entry.lockedUntil) {
    failedAttempts.delete(email);
    return false;
  }
  return true;
}

function registerFailedAttempt(email: string) {
  const entry = failedAttempts.get(email) || { count: 0, lockedUntil: null };
  entry.count += 1;
  if (entry.count >= MAX_ATTEMPTS) {
    entry.lockedUntil = Date.now() + LOCK_DURATION_MS;
  }
  failedAttempts.set(email, entry);
}

function clearFailedAttempts(email: string) {
  failedAttempts.delete(email);
}

authRouter.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات دخول غير صحيحة", details: parsed.error.issues });
  }

  const { email, password } = parsed.data;

  if (isLocked(email)) {
    return res.status(429).json({
      error: "تم إيقاف الدخول مؤقتاً بسبب محاولات فاشلة متكررة. حاول لاحقاً بعد 15 دقيقة.",
    });
  }

  const admin = await prisma.adminUser.findUnique({ where: { email } });
  if (!admin) {
    registerFailedAttempt(email);
    return res.status(401).json({ error: "بريد إلكتروني أو كلمة مرور خاطئة" });
  }

  const validPassword = await bcrypt.compare(password, admin.passwordHash);
  if (!validPassword) {
    registerFailedAttempt(email);
    return res.status(401).json({ error: "بريد إلكتروني أو كلمة مرور خاطئة" });
  }

  clearFailedAttempts(email);

  const token = jwt.sign(
    { id: admin.id, email: admin.email, role: admin.role },
    env.JWT_SECRET,
    { expiresIn: "12h" }
  );

  res.json({ token, admin: { id: admin.id, email: admin.email, role: admin.role } });
});

const changePasswordSchema = z.object({
  email: z.string().email(),
  currentPassword: z.string().min(6),
  newPassword: z.string().min(8),
});

authRouter.post("/change-password", async (req, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  }

  const { email, currentPassword, newPassword } = parsed.data;
  const admin = await prisma.adminUser.findUnique({ where: { email } });
  if (!admin) return res.status(401).json({ error: "بيانات غير صحيحة" });

  const validPassword = await bcrypt.compare(currentPassword, admin.passwordHash);
  if (!validPassword) return res.status(401).json({ error: "كلمة المرور الحالية غير صحيحة" });

  const newHash = await bcrypt.hash(newPassword, 10);
  await prisma.adminUser.update({ where: { id: admin.id }, data: { passwordHash: newHash } });

  res.json({ success: true });
});
