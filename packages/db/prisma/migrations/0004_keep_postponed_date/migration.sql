-- Дата переноса остаётся и после отметки, поэтому обязательна только в одну сторону.
ALTER TABLE "habit_logs" DROP CONSTRAINT "habit_logs_postponed_date";
ALTER TABLE "habit_logs" ADD CONSTRAINT "habit_logs_postponed_date" CHECK ("status" <> 'postponed' OR "postponed_to" IS NOT NULL);
