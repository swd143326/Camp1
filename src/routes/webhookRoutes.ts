import { Router } from "express";
import { verifyTapWebhookSignature } from "../services/tapService";
import { confirmBookingPayment } from "../services/bookingService";
import {
  sendBookingConfirmationEmail,
  sendAdminNewBookingAlertEmail,
} from "../services/emailService";
import { prisma } from "../config/prisma";

export const webhookRouter = Router();

webhookRouter.post("/tap", async (req, res) => {
  const signature = req.headers["hashstring"] as string | undefined;
  const rawBody = (req as any).rawBody as string;

  const isValid = verifyTapWebhookSignature(rawBody, signature);
  if (!isValid) {
    return res.status(401).json({ error: "توقيع الويبهوك غير صالح" });
  }

  const event = JSON.parse(rawBody);

  const bookingId: string | undefined = event?.reference?.transaction;
  const tapStatus: string | undefined = event?.status;

  if (!bookingId || !tapStatus) {
    return res.status(400).json({ error: "بيانات الحدث غير مكتملة" });
  }

  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking) {
    return res.status(200).json({ received: true, note: "booking not found" });
  }

  const { booking: updated, isNewlyConfirmed } = await confirmBookingPayment({
    bookingId: booking.id,
    tapChargeId: event.id,
    tapStatus,
    rawPayload: event,
  });

  if (isNewlyConfirmed) {
    Promise.all([
      sendBookingConfirmationEmail(updated),
      sendAdminNewBookingAlertEmail(updated),
    ]).catch((err) => console.error("[email] فشل إرسال إيميلات التأكيد:", err));
  }

  res.status(200).json({ received: true });
});
