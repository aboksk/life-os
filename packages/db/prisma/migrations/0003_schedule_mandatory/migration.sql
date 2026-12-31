ALTER TABLE "habit_schedules" ADD COLUMN "is_mandatory" BOOLEAN NOT NULL DEFAULT true;
UPDATE "habit_schedules" s SET "is_mandatory" = h."is_mandatory" FROM "habits" h WHERE h."id" = s."habit_id";
