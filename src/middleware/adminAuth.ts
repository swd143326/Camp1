import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";

export interface AuthedRequest extends Request {
  admin?: { id: string; email: string; role: string };
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "غير مصرح - يجب تسجيل الدخول كأدمن" });
  }

  const token = header.slice("Bearer ".length);
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as AuthedRequest["admin"];
    req.admin = payload;
    next();
  } catch {
    return res.status(401).json({ error: "جلسة منتهية أو رمز دخول غير صالح" });
  }
}
