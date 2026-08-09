import { prisma } from "../config/prisma";
import { Decimal } from "@prisma/client/runtime/library";

/**
 * ==========================================================================
 * محرك الأسعار (Pricing Engine) - النسخة الموسّعة (تشمل الخصومات)
 *
 * أولوية حساب "السعر الأساسي" (Gross) لليوم:
 *   1) سعر مخصص لتاريخ معين (Calendar Override) - أولوية مطلقة
 *   2) سعر يوم الجمعة / نهاية الأسبوع (إن كان اليوم ضمن weekendDays)
 *   3) السعر الموحّد لأيام وسط الأسبوع (weekdayPrice)
 *
 * ثم يُطبَّق "الخصم" (Discount) إن وُجد على هذا التاريخ فوق السعر الأساسي:
 *   - PERCENTAGE: يُخصم كنسبة % من السعر الأساسي
 *   - FIXED: يُخصم كمبلغ ثابت
 *   => السعر الصافي (Net) = Gross - discountAmount (لا يقل عن صفر)
 *
 * التأمين يُحسب دائماً من السعر الصافي (Net)، وهو منفصل تماماً عن العربون.
 * ==========================================================================
 */

export interface PriceBreakdown {
  date: Date;
  grossPrice: Decimal;
  discountAmount: Decimal;
  netPrice: Decimal;
  insurancePercentage: Decimal;
  insuranceAmount: Decimal;
  depositPercentage: Decimal;
  depositAmount: Decimal;
  remainingOnArrival: Decimal;
  source: "OVERRIDE" | "WEEKEND" | "WEEKDAY";
  hasDiscount: boolean;
}

export function normalizeDateOnly(input: Date | string): Date {
  const d = new Date(input);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export async function getSettingsOrThrow() {
  const settings = await prisma.settings.findUnique({ where: { id: 1 } });
  if (!settings) {
    throw new Error(
      "لم يتم تهيئة إعدادات النظام بعد. شغّل سكربت seed.ts أولاً لإنشاء صف الإعدادات الافتراضي."
    );
  }
  return settings;
}

function zeroDecimal(): Decimal {
  return new Decimal(0);
}

export async function calculatePriceForDate(date: Date | string): Promise<PriceBreakdown> {
  const targetDate = normalizeDateOnly(date);
  const settings = await getSettingsOrThrow();

  const override = await prisma.priceOverride.findUnique({ where: { date: targetDate } });

  let grossPrice: Decimal;
  let source: PriceBreakdown["source"];

  if (override) {
    grossPrice = override.price;
    source = "OVERRIDE";
  } else {
    const dayOfWeek = targetDate.getUTCDay();
    const isWeekend = settings.weekendDays.includes(dayOfWeek);
    if (isWeekend) {
      grossPrice = settings.fridayPrice;
      source = "WEEKEND";
    } else {
      grossPrice = settings.weekdayPrice;
      source = "WEEKDAY";
    }
  }

  const discount = await prisma.discount.findUnique({ where: { date: targetDate } });

  let discountAmount = zeroDecimal();
  if (discount && discount.isActive) {
    if (discount.type === "PERCENTAGE") {
      discountAmount = grossPrice.mul(discount.value).div(100);
    } else {
      discountAmount = discount.value;
    }
    if (discountAmount.gt(grossPrice)) discountAmount = grossPrice;
  }

  const netPrice = grossPrice.sub(discountAmount).toDecimalPlaces(2);

  const insurancePercentage = settings.insurancePercentage;
  const insuranceAmount = netPrice.mul(insurancePercentage).div(100).toDecimalPlaces(2);

  const depositPercentage = settings.depositPercentage;
  const depositAmount = netPrice.mul(depositPercentage).div(100).toDecimalPlaces(2);
  const remainingOnArrival = netPrice.sub(depositAmount).toDecimalPlaces(2);

  return {
    date: targetDate,
    grossPrice,
    discountAmount,
    netPrice,
    insurancePercentage,
    insuranceAmount,
    depositPercentage,
    depositAmount,
    remainingOnArrival,
    source,
    hasDiscount: discountAmount.gt(0),
  };
}

export async function calculatePricesForRange(
  startDate: Date | string,
  endDate: Date | string
): Promise<PriceBreakdown[]> {
  const start = normalizeDateOnly(startDate);
  const end = normalizeDateOnly(endDate);

  const results: PriceBreakdown[] = [];
  const cursor = new Date(start);

  while (cursor <= end) {
    results.push(await calculatePriceForDate(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return results;
}
