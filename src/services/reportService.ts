import { prisma } from "../config/prisma";
import { normalizeDateOnly } from "./pricingService";
import { BookingStatus } from "@prisma/client";

export async function getFinancialSummary(from?: string, to?: string) {
  const dateFilter =
    from || to
      ? {
          date: {
            ...(from ? { gte: normalizeDateOnly(from) } : {}),
            ...(to ? { lte: normalizeDateOnly(to) } : {}),
          },
        }
      : {};

  const confirmedBookings = await prisma.booking.findMany({
    where: { ...dateFilter, status: BookingStatus.CONFIRMED },
    select: {
      depositAmount: true,
      addonsTotal: true,
      electronicTotal: true,
      remainingOnArrival: true,
      insuranceAmount: true,
      nightNetPrice: true,
      source: true,
    },
  });

  const pendingCount = await prisma.booking.count({
    where: { ...dateFilter, status: BookingStatus.PENDING },
  });

  const cancelledCount = await prisma.booking.count({
    where: { ...dateFilter, status: { in: [BookingStatus.CANCELLED, BookingStatus.EXPIRED] } },
  });

  const sum = (arr: typeof confirmedBookings, key: keyof (typeof confirmedBookings)[number]) =>
    arr.reduce((acc, b) => acc + Number(b[key] ?? 0), 0);

  const totalElectronicCollected = sum(confirmedBookings, "electronicTotal");
  const totalDepositsCollected = sum(confirmedBookings, "depositAmount");
  const totalAddonsCollected = sum(confirmedBookings, "addonsTotal");
  const totalRemainingOnArrival = sum(confirmedBookings, "remainingOnArrival");
  const totalInsuranceOutstanding = sum(confirmedBookings, "insuranceAmount");
  const totalNightsValue = sum(confirmedBookings, "nightNetPrice");

  const manualBookingsCount = confirmedBookings.filter((b) => b.source === "MANUAL").length;
  const onlineBookingsCount = confirmedBookings.filter((b) => b.source === "ONLINE").length;

  return {
    confirmedBookingsCount: confirmedBookings.length,
    pendingBookingsCount: pendingCount,
    cancelledOrExpiredCount: cancelledCount,
    onlineBookingsCount,
    manualBookingsCount,

    totalElectronicCollected,
    totalDepositsCollected,
    totalAddonsCollected,

    totalRemainingOnArrival,
    totalInsuranceOutstanding,
    totalDueOnArrival: totalRemainingOnArrival + totalInsuranceOutstanding,

    totalNightsValue,
    totalAddonsValue: totalAddonsCollected,
    grandTotalBookingsValue: totalNightsValue + totalAddonsCollected,
  };
}

export async function getDailyRevenueBreakdown(from: string, to: string) {
  const start = normalizeDateOnly(from);
  const end = normalizeDateOnly(to);

  const bookings = await prisma.booking.findMany({
    where: { date: { gte: start, lte: end }, status: BookingStatus.CONFIRMED },
    select: { date: true, electronicTotal: true },
    orderBy: { date: "asc" },
  });

  const map = new Map<string, number>();
  for (const b of bookings) {
    const key = b.date.toISOString().slice(0, 10);
    map.set(key, (map.get(key) || 0) + Number(b.electronicTotal));
  }

  return Array.from(map.entries()).map(([date, total]) => ({ date, total }));
}
