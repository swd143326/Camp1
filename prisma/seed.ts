import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  await prisma.settings.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      weekdayPrice: 150,
      fridayPrice: 250,
      weekendDays: [5],
      insurancePercentage: 10,
      depositPercentage: 33,
      checkInTime: "15:00",
      checkOutTime: "11:00",
      pendingHoldMinutes: 20,
    },
  });

  const passwordHash = await bcrypt.hash("ChangeMe123!", 10);
  await prisma.adminUser.upsert({
    where: { email: "admin@camp.local" },
    update: {},
    create: { email: "admin@camp.local", passwordHash, role: "SUPER_ADMIN" },
  });

  await prisma.siteContent.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      heroTitle: "وهاد - مخيمك البرّي في قلب الطبيعة",
      heroSubtitle: "تجربة تخييم أصيلة بين الجبال والرمال، بعيداً عن صخب المدينة",
      ctaText: "احجز الآن",
      locationAddressText: "طريق الصحراء، المملكة العربية السعودية",
      cancellationPolicy:
        "يمكن إلغاء الحجز واسترداد العربون بالكامل حتى 48 ساعة قبل موعد الوصول. بعد هذه المدة لا يُسترد العربون.",
      generalPolicyNotes:
        "الدخول من الساعة 3:00 عصراً، والخروج حتى الساعة 11:00 صباح اليوم التالي. التأمين يُدفع نقدا عند الوصول ويُسترد عند المغادرة في حال سلامة الموقع والمرافق.",
      whatsappNumber: "966500000000",
    },
  });

  await prisma.galleryImage.createMany({
    data: [
      { imageUrl: "https://example.com/camp-1.jpg", altText: "خيمة المخيم ليلاً", sortOrder: 1 },
      { imageUrl: "https://example.com/camp-2.jpg", altText: "جلسة نار في الصحراء", sortOrder: 2 },
    ],
    skipDuplicates: true,
  });

  await prisma.amenity.createMany({
    data: [
      { title: "مواقف سيارات مجانية", icon: "parking", sortOrder: 1 },
      { title: "دورات مياه نظيفة", icon: "shower", sortOrder: 2 },
      { title: "منطقة نار وشواء", icon: "fire", sortOrder: 3 },
      { title: "واي فاي مجاني", icon: "wifi", sortOrder: 4 },
    ],
    skipDuplicates: true,
  });

  await prisma.faq.createMany({
    data: [
      {
        question: "هل يمكن الإلغاء واسترداد المبلغ؟",
        answer: "نعم، يمكن الإلغاء واسترداد العربون بالكامل حتى 48 ساعة قبل الوصول.",
        sortOrder: 1,
      },
      {
        question: "كيف يُدفع مبلغ التأمين؟",
        answer: "التأمين يُدفع نقداً عند الوصول للمخيم، ويُسترد بالكامل عند المغادرة إن لم يكن هناك أضرار.",
        sortOrder: 2,
      },
    ],
    skipDuplicates: true,
  });

  await prisma.addOn.createMany({
    data: [
      { name: "حطب للنار", price: 30, sortOrder: 1 },
      { name: "فحم للشواء", price: 20, sortOrder: 2 },
      { name: "خيمة إضافية", price: 80, sortOrder: 3 },
    ],
    skipDuplicates: true,
  });

  await prisma.emailTemplate.upsert({
    where: { key: "BOOKING_CONFIRMATION" },
    update: {},
    create: {
      key: "BOOKING_CONFIRMATION",
      subject: "تأكيد حجزك في مخيم وهاد ✅",
      bodyHtml: `
        <div style="font-family: Tahoma, Arial, sans-serif; direction: rtl; color: #3A2E2B;">
          <h2>أهلاً {{customerName}}!</h2>
          <p>تم تأكيد حجزك بنجاح ليوم <strong>{{bookingDate}}</strong>.</p>
          <p><strong>سعر الليلة:</strong> {{nightNetPrice}} ريال</p>
          <p><strong>العربون المدفوع الآن:</strong> {{depositAmount}} ريال</p>
          <p><strong>المتبقي عند الوصول من سعر الليلة:</strong> {{remainingOnArrival}} ريال</p>
          <p><strong>الإضافات المدفوعة بالكامل:</strong></p>
          {{addonsListHtml}}
          <p><strong>مبلغ التأمين (يُدفع نقداً عند الوصول ويُسترد عند المغادرة):</strong> {{insuranceAmount}} ريال</p>
          <p><strong>إجمالي المدفوع إلكترونياً:</strong> {{electronicTotal}} ريال</p>
          <hr/>
          <p>الدخول: 3:00 عصراً | الخروج: 11:00 صباح اليوم التالي.</p>
          <p>لمزيد من المعلومات: <a href="{{campWebsiteUrl}}">{{campWebsiteUrl}}</a></p>
        </div>
      `,
    },
  });

  await prisma.emailTemplate.upsert({
    where: { key: "BOOKING_CANCELLATION" },
    update: {},
    create: {
      key: "BOOKING_CANCELLATION",
      subject: "تم إلغاء حجزك في مخيم وهاد",
      bodyHtml: `
        <div style="font-family: Tahoma, Arial, sans-serif; direction: rtl; color: #3A2E2B;">
          <h2>أهلاً {{customerName}}،</h2>
          <p>نود إعلامك بأن حجزك ليوم <strong>{{bookingDate}}</strong> قد تم إلغاؤه.</p>
          <p>لأي استفسار، تواصل معنا عبر الواتساب.</p>
        </div>
      `,
    },
  });

  await prisma.emailTemplate.upsert({
    where: { key: "ADMIN_NEW_BOOKING_ALERT" },
    update: {},
    create: {
      key: "ADMIN_NEW_BOOKING_ALERT",
      subject: "حجز جديد مؤكد - {{bookingDate}}",
      bodyHtml: `
        <div style="font-family: Tahoma, Arial, sans-serif; direction: rtl;">
          <h3>حجز جديد مؤكد</h3>
          <p>العميل: {{customerName}}</p>
          <p>التاريخ: {{bookingDate}}</p>
          <p>رقم الحجز: {{bookingId}}</p>
          <p>إجمالي المدفوع إلكترونياً: {{electronicTotal}} ريال</p>
        </div>
      `,
    },
  });

  console.log("✅ تم إنشاء الإعدادات + المحتوى + الإضافات + قوالب البريد الافتراضية.");
  console.log("👤 admin@camp.local / ChangeMe123! (غيّرها فوراً)");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
