import { Prisma, BookingStatus } from "@prisma/client";
import { prisma } from "../config/prisma";
import { calculatePriceForDate, normalizeDateOnly, getSettingsOrThrow } from "./pricingService";

export class DateNotAvailableError extends Error {
  constructor(date: Date) {
    super(`اليوم ${date.toISOString().slice(0, 10)} محجوز بالفعل أو قيد الحجز حالياً.`);
    this.name = "DateNotAvailableError";
  }
}

export class InvalidAddOnError extends Error {
  constructor(addOnId: string) {
    super(`الإضافة (${addOnId}) غير متاحة حالياً أو غير موجودة.`);
    this.name = "InvalidAddOnError";
  }
}

interface AddOnSelection {
  addOnId: string;
  quantity: number;
}

interface CreatePendingBookingInput {
  date: Date | string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  addOns?: AddOnSelection[];
}

export async function createPendingBooking(input: CreatePendingBookingInput) {
  const targetDate = normalizeDateOnly(input.date);
  const settings = await getSettingsOrThrow();
  const price = await calculatePriceForDate(targetDate);

  const selections = input.addOns?.filter((a) => a.quantity > 0) ?? [];
  let addonsTotal = new Prisma.Decimal(0);
  const addOnLines: {
    addOnId: string;
    nameSnapshot: string;
    unitPriceSnapshot: Prisma.Decimal;
    quantity: number;
    lineTotal: Prisma.Decimal;
  }[] = [];

  if (selections.length > 0) {
    const addOnIds = selections.map((s) => s.addOnId);
    const addOnRecords = await prisma.addOn.findMany({
      where: { id: { in: addOnIds }, isActive: true },
    });
    const addOnMap = new Map(addOnRecords.map((a) => [a.id, a]));

    for (const sel of selections) {
      const addOn = addOnMap.get(sel.addOnId);
      if (!addOn) throw new InvalidAddOnError(sel.addOnId);

      const lineTotal = addOn.price.mul(sel.quantity);
      addonsTotal = addonsTotal.add(lineTotal);

      addOnLines.push({
        addOnId: addOn.id,
        nameSnapshot: addOn.name,
        unitPriceSnapshot: addOn.price,
        quantity: sel.quantity,
        lineTotal,
      });
    }
  }

  const electronicTotal = price.depositAmount.add(addonsTotal).toDecimalPlaces(2);
  const expiresAt = new Date(Date.now() + settings.pendingHoldMinutes * 60 * 1000);

  try {
    const booking = await prisma.booking.create({
      data: {
        date: targetDate,
        status: BookingStatus.PENDING,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        customerEmail: input.customerEmail,

        nightGrossPrice: price.grossPrice,
        discountAmount: price.discountAmount,
        nightNetPrice: price.netPrice,

        depositPercentage: price.depositPercentage,
        depositAmount: price.depositAmount,
        remainingOnArrival: price.remainingOnArrival,

        addonsTotal,

        insurancePercentage: price.insurancePercentage,
        insuranceAmount: price.insuranceAmount,

        electronicTotal,
        expiresAt,

        addOns: {
          create: addOnLines.map((l) => ({
            addOnId: l.addOnId,
            nameSnapshot: l.nameSnapshot,
            unitPriceSnapshot: l.unitPriceSnapshot,
            quantity: l.quantity,
            lineTotal: l.lineTotal,
          })),
        },
      },
      include: { addOns: true },
    });
    return booking;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new DateNotAvailableError(targetDate);
    }
    throw err;
  }
}

export async function isDateAvailable(date: Date | string): Promise<boolean> {
  const targetDate = normalizeDateOnly(date);
  const existing = await prisma.booking.findFirst({
    where: {
      date: targetDate,
      status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
    },
  });
  return !existing;
}

export async function getBookedDatesInRange(startDate: Date | string, endDate: Date | string) {
  const start = normalizeDateOnly(startDate);
  const end = normalizeDateOnly(endDate);

  return prisma.booking.findMany({
    where: {
      date: { gte: start, lte: end },
      status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
    },
    select: { date: true, status: true },
    orderBy: { date: "asc" },
  });
}

export async function confirmBookingPayment(params: {
  bookingId: string;
  tapChargeId: string;
  tapStatus: string;
  rawPayload?: unknown;
}) {
  const booking = await prisma.booking.findUnique({
    where: { id: params.bookingId },
    include: { addOns: true },
  });
  if (!booking) throw new Error("الحجز غير موجود");

  await prisma.payment.create({
    data: {
      bookingId: booking.id,
      tapChargeId: params.tapChargeId,
      amount: booking.electronicTotal,
      status: params.tapStatus,
      rawPayload: params.rawPayload as Prisma.InputJsonValue,
    },
  });

  const wasAlreadyConfirmed = booking.status === BookingStatus.CONFIRMED;
  const isSuccess = params.tapStatus === "CAPTURED";

  const updated = await prisma.booking.update({
    where: { id: booking.id },
    data: {
      status: isSuccess ? BookingStatus.CONFIRMED : BookingStatus.CANCELLED,
      tapChargeId: params.tapChargeId,
      tapStatus: params.tapStatus,
    },
    include: { addOns: true },
  });

  return { booking: updated, isNewlyConfirmed: isSuccess && !wasAlreadyConfirmed };
}

export async function createManualBooking(input: {
  date: Date | string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  addOns?: AddOnSelection[];
  adminEmail: string;
  note?: string;
}) {
  const targetDate = normalizeDateOnly(input.date);
  const price = await calculatePriceForDate(targetDate);

  const selections = input.addOns?.filter((a) => a.quantity > 0) ?? [];
  let addonsTotal = new Prisma.Decimal(0);
  const addOnLines: {
    addOnId: string;
    nameSnapshot: string;
    unitPriceSnapshot: Prisma.Decimal;
    quantity: number;
    lineTotal: Prisma.Decimal;
  }[] = [];

  if (selections.length > 0) {
    const addOnRecords = await prisma.addOn.findMany({
      where: { id: { in: selections.map((s) => s.addOnId) } },
    });
    const addOnMap = new Map(addOnRecords.map((a) => [a.id, a]));

    for (const sel of selections) {
      const addOn = addOnMap.get(sel.addOnId);
      if (!addOn) throw new InvalidAddOnError(sel.addOnId);
      const lineTotal = addOn.price.mul(sel.quantity);
      addonsTotal = addonsTotal.add(lineTotal);
      addOnLines.push({
        addOnId: addOn.id,
        nameSnapshot: addOn.name,
        unitPriceSnapshot: addOn.price,
        quantity: sel.quantity,
        lineTotal,
      });
    }
  }

  const electronicTotal = price.depositAmount.add(addonsTotal).toDecimalPlaces(2);

  try {
    const booking = await prisma.booking.create({
      data: {
        date: targetDate,
        status: BookingStatus.CONFIRMED,
        source: "MANUAL",
        createdByAdmin: input.adminEmail,
        manualNote: input.note,

        customerName: input.customerName,
        customerPhone: input.customerPhone,
        customerEmail: input.customerEmail,

        nightGrossPrice: price.grossPrice,
        discountAmount: price.discountAmount,
        nightNetPrice: price.netPrice,

        depositPercentage: price.depositPercentage,
        depositAmount: price.depositAmount,
        remainingOnArrival: price.remainingOnArrival,

        addonsTotal,

        insurancePercentage: price.insurancePercentage,
        insuranceAmount: price.insuranceAmount,

        electronicTotal,

        addOns: {
          create: addOnLines.map((l) => ({
            addOnId: l.addOnId,
            nameSnapshot: l.nameSnapshot,
            unitPriceSnapshot: l.unitPriceSnapshot,
            quantity: l.quantity,
            lineTotal: l.lineTotal,
          })),
        },
      },
      include: { addOns: true },
    });
    return booking;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new DateNotAvailableError(targetDate);
    }
    throw err;
  }
}

export async function updateBookingStatusByAdmin(bookingId: string, status: BookingStatus) {
  try {
    return await prisma.booking.update({
      where: { id: bookingId },
      data: { status },
      include: { addOns: true },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
      throw new DateNotAvailableError(booking?.date ?? new Date());
    }
    throw err;
  }
}

export async function cancelBookingByAdmin(bookingId: string) {
  return prisma.booking.update({
    where: { id: bookingId },
    data: { status: BookingStatus.CANCELLED },
  });
}

export async function expireOverduePendingBookings() {
  const result = await prisma.booking.updateMany({
    where: {
      status: BookingStatus.PENDING,
      expiresAt: { lt: new Date() },
    },
    data: { status: BookingStatus.EXPIRED },
  });
  return result.count;
}
