import { Router } from "express";
import { z } from "zod";
import {
  createPendingBooking,
  DateNotAvailableError,
  InvalidAddOnError,
  getBookedDatesInRange,
  confirmBookingPayment,
} from "../services/bookingService";
import {
  calculatePricesForRange,
  calculatePriceForDate,
  getSettingsOrThrow,
} from "../services/pricingService";
import { createTapCharge, retrieveTapCharge } from "../services/tapService";
import {
  sendBookingConfirmationEmail,
  sendAdminNewBookingAlertEmail,
} from "../services/emailService";
import { prisma } from "../config/prisma";

export const bookingRouter = Router();

bookingRouter.get("/calendar", async (req, res) => {
  const { from, to } = req.query as { from: string; to: string };
  if (!from || !to) return res.status(400).json({ error: "from و to مطلوبان" });

  const [prices, bookedDates, settings] = await Promise.all([
    calculatePricesForRange(from, to),
    getBookedDatesInRange(from, to),
    getSettingsOrThrow(),
  ]);

  const bookedSet = new Set(bookedDates.map((b) => b.date.toISOString().slice(0, 10)));

  const days = prices.map((p) => ({
    date: p.date.toISOString().slice(0, 10),
    grossPrice: p.grossPrice,
    discountAmount: p.discountAmount,
    netPrice: p.netPrice,
    hasDiscount: p.hasDiscount,
    available: !bookedSet.has(p.date.toISOString().slice(0, 10)),
  }));

  res.json({
    checkInTime: settings.checkInTime,
    checkOutTime: settings.checkOutTime,
    days,
  });
});

bookingRouter.get("/price", async (req, res) => {
  const { date } = req.query as { date: string };
  if (!date) return res.status(400).json({ error: "date مطلوب" });
  const price = await calculatePriceForDate(date);
  res.json(price);
});

bookingRouter.get("/addons", async (_req, res) => {
  const addOns = await prisma.addOn.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: "asc" },
  });
  res.json(addOns);
});

const addOnSelectionSchema = z.object({
  addOnId: z.string(),
  quantity: z.number().int().positive(),
});

const createBookingSchema = z.object({
  date: z.string(),
  customerName: z.string().min(2),
  customerPhone: z.string().min(8),
  customerEmail: z.string().email().optional(),
  addOns: z.array(addOnSelectionSchema).optional(),
});

bookingRouter.post("/", async (req, res) => {
  const parsed = createBookingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  }

  try {
    const booking = await createPendingBooking(parsed.data);

    const charge = await createTapCharge({
      bookingId: booking.id,
      amount: Number(booking.electronicTotal),
      customerName: booking.customerName,
      customerEmail: booking.customerEmail ?? undefined,
      customerPhone: booking.customerPhone,
    });

    await prisma.booking.update({
      where: { id: booking.id },
      data: { tapChargeId: charge.chargeId, tapStatus: charge.status },
    });

    res.status(201).json({
      bookingId: booking.id,
      electronicTotal: booking.electronicTotal,
      depositAmount: booking.depositAmount,
      remainingOnArrival: booking.remainingOnArrival,
      addonsTotal: booking.addonsTotal,
      insuranceAmount: booking.insuranceAmount,
      paymentUrl: charge.paymentUrl,
    });
  } catch (err) {
    if (err instanceof DateNotAvailableError) {
      return res.status(409).json({ error: err.message });
    }
    if (err instanceof InvalidAddOnError) {
      return res.status(400).json({ error: err.message });
    }
    throw err;
  }
});

bookingRouter.get("/:id/payment-status", async (req, res) => {
  const booking = await prisma.booking.findUnique({
    where: { id: req.params.id },
    include: { addOns: true },
  });
  if (!booking) return res.status(404).json({ error: "الحجز غير موجود" });

  if (booking.status === "PENDING" && booking.tapChargeId) {
    const tapCharge = await retrieveTapCharge(booking.tapChargeId);
    if (tapCharge.status && tapCharge.status !== booking.tapStatus) {
      const { booking: updated, isNewlyConfirmed } = await confirmBookingPayment({
        bookingId: booking.id,
        tapChargeId: booking.tapChargeId,
        tapStatus: tapCharge.status,
        rawPayload: tapCharge,
      });

      if (isNewlyConfirmed) {
        await Promise.all([
          sendBookingConfirmationEmail(updated),
          sendAdminNewBookingAlertEmail(updated),
        ]);
      }

      return res.json(updated);
    }
  }

  res.json(booking);
});
