import express from "express";
import cors from "cors";
import helmet from "helmet";
import { bookingRouter } from "./routes/bookingRoutes";
import { adminRouter } from "./routes/adminRoutes";
import { authRouter } from "./routes/authRoutes";
import { webhookRouter } from "./routes/webhookRoutes";
import { contentRouter } from "./routes/contentRoutes";
import { env } from "./config/env";

export const app = express();

app.use(helmet());

app.use(
  cors({
    origin: env.FRONTEND_ORIGIN,
    credentials: true,
  })
);

app.use(
  "/api/webhooks",
  express.raw({ type: "*/*" }),
  (req, _res, next) => {
    (req as any).rawBody = req.body?.toString("utf8") || "";
    next();
  },
  webhookRouter
);

app.use(express.json());

app.use("/api/auth", authRouter);
app.use("/api/booking", bookingRouter);
app.use("/api/admin", adminRouter);
app.use("/api/content", contentRouter);

app.get("/health", (_req, res) => res.json({ status: "ok" }));

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "حدث خطأ في السيرفر", detail: err?.message });
});
