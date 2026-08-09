import { app } from "./app";
import { env } from "./config/env";
import { scheduleExpirePendingBookingsJob } from "./jobs/expirePendingBookings";

app.listen(env.PORT, () => {
  console.log(`✅ السيرفر يعمل على المنفذ ${env.PORT}`);
  scheduleExpirePendingBookingsJob();
});
