-- ==========================================================================
-- فهرس فريد جزئي يمنع تعارض الحجوزات (Double Booking) على مستوى قاعدة البيانات
-- ==========================================================================

CREATE UNIQUE INDEX IF NOT EXISTS "booking_unique_active_date"
ON "Booking" ("date")
WHERE "status" IN ('PENDING', 'CONFIRMED');
