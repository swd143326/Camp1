import cron from "node-cron";
import { expireOverduePendingBookings } from "../services/bookingService";

export function scheduleExpirePendingBookingsJob() {
  cron.schedule("* * * * *", async () => {
    try {
      const count = await expireOverduePendingBookings();
      if (count > 0) {
        console.log(`[cron] تم تحرير ${count} حجز/حجوزات منتهية الصلاحية.`);
      }
    } catch (err) {
      console.error("[cron] خطأ أثناء تحرير الحجوزات المنتهية:", err);
    }
  });
}
