import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { requireAdmin, AuthedRequest } from "../middleware/adminAuth";
import { normalizeDateOnly } from "../services/pricingService";
import {
  cancelBookingByAdmin,
  createManualBooking,
  updateBookingStatusByAdmin,
  DateNotAvailableError,
  InvalidAddOnError,
} from "../services/bookingService";
import { sendBookingCancellationEmail } from "../services/emailService";
import { getFinancialSummary, getDailyRevenueBreakdown } from "../services/reportService";

export const adminRouter = Router();

adminRouter.use(requireAdmin);

adminRouter.get("/me", (req: AuthedRequest, res) => {
  res.json({ admin: req.admin });
});

adminRouter.get("/settings", async (_req, res) => {
  const settings = await prisma.settings.findUnique({ where: { id: 1 } });
  res.json(settings);
});

const settingsSchema = z.object({
  weekdayPrice: z.number().positive().optional(),
  fridayPrice: z.number().positive().optional(),
  weekendDays: z.array(z.number().min(0).max(6)).optional(),
  insurancePercentage: z.number().min(0).max(100).optional(),
  depositPercentage: z.number().min(0).max(100).optional(),
  checkInTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  checkOutTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  pendingHoldMinutes: z.number().int().positive().optional(),
});

adminRouter.put("/settings", async (req: AuthedRequest, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  }

  const updated = await prisma.settings.upsert({
    where: { id: 1 },
    update: { ...parsed.data, updatedBy: req.admin?.email },
    create: {
      id: 1,
      weekdayPrice: parsed.data.weekdayPrice ?? 100,
      fridayPrice: parsed.data.fridayPrice ?? 150,
      insurancePercentage: parsed.data.insurancePercentage ?? 10,
      depositPercentage: parsed.data.depositPercentage ?? 33,
      weekendDays: parsed.data.weekendDays ?? [5],
      checkInTime: parsed.data.checkInTime ?? "15:00",
      checkOutTime: parsed.data.checkOutTime ?? "11:00",
      pendingHoldMinutes: parsed.data.pendingHoldMinutes ?? 20,
      updatedBy: req.admin?.email,
    },
  });

  res.json(updated);
});

adminRouter.get("/price-overrides", async (_req, res) => {
  const overrides = await prisma.priceOverride.findMany({ orderBy: { date: "asc" } });
  res.json(overrides);
});

const overrideSchema = z.object({
  date: z.string(),
  price: z.number().positive(),
  note: z.string().optional(),
});

adminRouter.post("/price-overrides", async (req: AuthedRequest, res) => {
  const parsed = overrideSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  }

  const override = await prisma.priceOverride.upsert({
    where: { date: normalizeDateOnly(parsed.data.date) },
    update: { price: parsed.data.price, note: parsed.data.note, createdBy: req.admin?.email },
    create: {
      date: normalizeDateOnly(parsed.data.date),
      price: parsed.data.price,
      note: parsed.data.note,
      createdBy: req.admin?.email,
    },
  });

  res.status(201).json(override);
});

adminRouter.delete("/price-overrides/:id", async (req, res) => {
  await prisma.priceOverride.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

adminRouter.get("/discounts", async (_req, res) => {
  const discounts = await prisma.discount.findMany({ orderBy: { date: "asc" } });
  res.json(discounts);
});

const discountSchema = z.object({
  date: z.string(),
  type: z.enum(["PERCENTAGE", "FIXED"]),
  value: z.number().positive(),
  note: z.string().optional(),
  isActive: z.boolean().optional(),
});

adminRouter.post("/discounts", async (req: AuthedRequest, res) => {
  const parsed = discountSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  }

  const discount = await prisma.discount.upsert({
    where: { date: normalizeDateOnly(parsed.data.date) },
    update: {
      type: parsed.data.type,
      value: parsed.data.value,
      note: parsed.data.note,
      isActive: parsed.data.isActive ?? true,
      createdBy: req.admin?.email,
    },
    create: {
      date: normalizeDateOnly(parsed.data.date),
      type: parsed.data.type,
      value: parsed.data.value,
      note: parsed.data.note,
      isActive: parsed.data.isActive ?? true,
      createdBy: req.admin?.email,
    },
  });

  res.status(201).json(discount);
});

adminRouter.patch("/discounts/:id", async (req, res) => {
  const parsed = discountSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  }
  const updated = await prisma.discount.update({
    where: { id: req.params.id },
    data: parsed.data as any,
  });
  res.json(updated);
});

adminRouter.delete("/discounts/:id", async (req, res) => {
  await prisma.discount.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

adminRouter.get("/bookings", async (req, res) => {
  const { status, from, to, q } = req.query as {
    status?: string;
    from?: string;
    to?: string;
    q?: string;
  };

  const bookings = await prisma.booking.findMany({
    where: {
      ...(status ? { status: status as any } : {}),
      ...(from || to
        ? {
            date: {
              ...(from ? { gte: normalizeDateOnly(from) } : {}),
              ...(to ? { lte: normalizeDateOnly(to) } : {}),
            },
          }
        : {}),
      ...(q
        ? {
            OR: [
              { customerName: { contains: q, mode: "insensitive" } },
              { customerPhone: { contains: q } },
              { customerEmail: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { date: "asc" },
    include: { payments: true, addOns: true },
  });

  res.json(bookings);
});

adminRouter.get("/bookings/:id", async (req, res) => {
  const booking = await prisma.booking.findUnique({
    where: { id: req.params.id },
    include: { payments: true, addOns: true },
  });
  if (!booking) return res.status(404).json({ error: "الحجز غير موجود" });
  res.json(booking);
});

const manualBookingSchema = z.object({
  date: z.string(),
  customerName: z.string().min(2),
  customerPhone: z.string().min(8),
  customerEmail: z.string().email().optional(),
  addOns: z
    .array(z.object({ addOnId: z.string(), quantity: z.number().int().positive() }))
    .optional(),
  note: z.string().optional(),
});

adminRouter.post("/bookings/manual", async (req: AuthedRequest, res) => {
  const parsed = manualBookingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  }

  try {
    const booking = await createManualBooking({
      ...parsed.data,
      adminEmail: req.admin?.email || "unknown",
    });
    res.status(201).json(booking);
  } catch (err) {
    if (err instanceof DateNotAvailableError) return res.status(409).json({ error: err.message });
    if (err instanceof InvalidAddOnError) return res.status(400).json({ error: err.message });
    throw err;
  }
});

const statusSchema = z.object({
  status: z.enum(["PENDING", "CONFIRMED", "CANCELLED", "EXPIRED"]),
});

adminRouter.patch("/bookings/:id/status", async (req, res) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  }

  try {
    const updated = await updateBookingStatusByAdmin(req.params.id, parsed.data.status);

    if (parsed.data.status === "CANCELLED") {
      sendBookingCancellationEmail(updated).catch((err) =>
        console.error("[email] فشل إرسال إيميل الإلغاء:", err)
      );
    }

    res.json(updated);
  } catch (err) {
    if (err instanceof DateNotAvailableError) return res.status(409).json({ error: err.message });
    throw err;
  }
});

adminRouter.post("/bookings/:id/cancel", async (req, res) => {
  const updated = await cancelBookingByAdmin(req.params.id);
  const full = await prisma.booking.findUnique({
    where: { id: updated.id },
    include: { addOns: true },
  });
  if (full) {
    sendBookingCancellationEmail(full).catch((err) =>
      console.error("[email] فشل إرسال إيميل الإلغاء:", err)
    );
  }
  res.json(updated);
});

adminRouter.get("/reports/summary", async (req, res) => {
  const { from, to } = req.query as { from?: string; to?: string };
  const summary = await getFinancialSummary(from, to);
  res.json(summary);
});

adminRouter.get("/reports/daily-revenue", async (req, res) => {
  const { from, to } = req.query as { from: string; to: string };
  if (!from || !to) return res.status(400).json({ error: "from و to مطلوبان" });
  const breakdown = await getDailyRevenueBreakdown(from, to);
  res.json(breakdown);
});

adminRouter.get("/customers", async (req, res) => {
  const { q } = req.query as { q?: string };

  const bookings = await prisma.booking.findMany({
    where: q
      ? {
          OR: [
            { customerName: { contains: q, mode: "insensitive" } },
            { customerPhone: { contains: q } },
            { customerEmail: { contains: q, mode: "insensitive" } },
          ],
        }
      : {},
    orderBy: { date: "desc" },
    select: {
      id: true,
      customerName: true,
      customerPhone: true,
      customerEmail: true,
      date: true,
      status: true,
      electronicTotal: true,
    },
  });

  const customerMap = new Map<
    string,
    {
      customerName: string;
      customerPhone: string;
      customerEmail: string | null;
      totalBookings: number;
      confirmedBookings: number;
      totalSpentElectronic: number;
      lastBookingDate: string;
      bookingIds: string[];
    }
  >();

  for (const b of bookings) {
    const key = b.customerPhone;
    const existing = customerMap.get(key);
    const isConfirmed = b.status === "CONFIRMED";

    if (existing) {
      existing.totalBookings += 1;
      if (isConfirmed) existing.confirmedBookings += 1;
      if (isConfirmed) existing.totalSpentElectronic += Number(b.electronicTotal);
      existing.bookingIds.push(b.id);
    } else {
      customerMap.set(key, {
        customerName: b.customerName,
        customerPhone: b.customerPhone,
        customerEmail: b.customerEmail,
        totalBookings: 1,
        confirmedBookings: isConfirmed ? 1 : 0,
        totalSpentElectronic: isConfirmed ? Number(b.electronicTotal) : 0,
        lastBookingDate: b.date.toISOString().slice(0, 10),
        bookingIds: [b.id],
      });
    }
  }

  res.json(Array.from(customerMap.values()));
});

adminRouter.get("/customers/:phone/bookings", async (req, res) => {
  const bookings = await prisma.booking.findMany({
    where: { customerPhone: req.params.phone },
    orderBy: { date: "desc" },
    include: { addOns: true },
  });
  res.json(bookings);
});

adminRouter.get("/addons", async (_req, res) => {
  const addOns = await prisma.addOn.findMany({ orderBy: { sortOrder: "asc" } });
  res.json(addOns);
});

const addOnSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  imageUrl: z.string().url().optional(),
  price: z.number().positive(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

adminRouter.post("/addons", async (req, res) => {
  const parsed = addOnSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  }
  const created = await prisma.addOn.create({ data: parsed.data });
  res.status(201).json(created);
});

adminRouter.patch("/addons/:id", async (req, res) => {
  const parsed = addOnSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  }
  const updated = await prisma.addOn.update({
    where: { id: req.params.id },
    data: parsed.data,
  });
  res.json(updated);
});

adminRouter.delete("/addons/:id", async (req, res) => {
  await prisma.addOn.update({ where: { id: req.params.id }, data: { isActive: false } });
  res.status(204).send();
});

adminRouter.get("/site-content", async (_req, res) => {
  const content = await prisma.siteContent.findUnique({ where: { id: 1 } });
  res.json(content);
});

const siteContentSchema = z.object({
  logoUrl: z.string().url().optional(),
  heroTitle: z.string().optional(),
  heroSubtitle: z.string().optional(),
  heroImageUrl: z.string().url().optional(),
  ctaText: z.string().optional(),
  locationMapEmbedUrl: z.string().url().optional(),
  locationAddressText: z.string().optional(),
  cancellationPolicy: z.string().optional(),
  generalPolicyNotes: z.string().optional(),
  whatsappNumber: z.string().optional(),
  contactEmail: z.string().email().optional(),
});

adminRouter.put("/site-content", async (req: AuthedRequest, res) => {
  const parsed = siteContentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  }
  const updated = await prisma.siteContent.upsert({
    where: { id: 1 },
    update: { ...parsed.data, updatedBy: req.admin?.email },
    create: { id: 1, ...parsed.data, updatedBy: req.admin?.email },
  });
  res.json(updated);
});

adminRouter.get("/gallery", async (_req, res) => {
  res.json(await prisma.galleryImage.findMany({ orderBy: { sortOrder: "asc" } }));
});

const galleryImageSchema = z.object({
  imageUrl: z.string().url(),
  altText: z.string().optional(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
});

adminRouter.post("/gallery", async (req, res) => {
  const parsed = galleryImageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  res.status(201).json(await prisma.galleryImage.create({ data: parsed.data }));
});

adminRouter.patch("/gallery/:id", async (req, res) => {
  const parsed = galleryImageSchema.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  res.json(await prisma.galleryImage.update({ where: { id: req.params.id }, data: parsed.data }));
});

adminRouter.delete("/gallery/:id", async (req, res) => {
  await prisma.galleryImage.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

adminRouter.get("/amenities", async (_req, res) => {
  res.json(await prisma.amenity.findMany({ orderBy: { sortOrder: "asc" } }));
});

const amenitySchema = z.object({
  title: z.string().min(1),
  icon: z.string().min(1),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
});

adminRouter.post("/amenities", async (req, res) => {
  const parsed = amenitySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  res.status(201).json(await prisma.amenity.create({ data: parsed.data }));
});

adminRouter.patch("/amenities/:id", async (req, res) => {
  const parsed = amenitySchema.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  res.json(await prisma.amenity.update({ where: { id: req.params.id }, data: parsed.data }));
});

adminRouter.delete("/amenities/:id", async (req, res) => {
  await prisma.amenity.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

adminRouter.get("/faqs", async (_req, res) => {
  res.json(await prisma.faq.findMany({ orderBy: { sortOrder: "asc" } }));
});

const faqSchema = z.object({
  question: z.string().min(1),
  answer: z.string().min(1),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
});

adminRouter.post("/faqs", async (req, res) => {
  const parsed = faqSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  res.status(201).json(await prisma.faq.create({ data: parsed.data }));
});

adminRouter.patch("/faqs/:id", async (req, res) => {
  const parsed = faqSchema.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });
  res.json(await prisma.faq.update({ where: { id: req.params.id }, data: parsed.data }));
});

adminRouter.delete("/faqs/:id", async (req, res) => {
  await prisma.faq.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

adminRouter.get("/email-templates", async (_req, res) => {
  res.json(await prisma.emailTemplate.findMany());
});

const emailTemplateSchema = z.object({
  subject: z.string().min(1),
  bodyHtml: z.string().min(1),
  isActive: z.boolean().optional(),
});

adminRouter.put("/email-templates/:key", async (req: AuthedRequest, res) => {
  const parsed = emailTemplateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "بيانات غير صحيحة", details: parsed.error.issues });

  const key = req.params.key as any;
  const updated = await prisma.emailTemplate.upsert({
    where: { key },
    update: { ...parsed.data, updatedBy: req.admin?.email },
    create: { key, ...parsed.data, updatedBy: req.admin?.email } as any,
  });
  res.json(updated);
});
