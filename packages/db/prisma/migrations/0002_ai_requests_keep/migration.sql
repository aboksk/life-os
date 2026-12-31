ALTER TABLE "ai_requests" DROP CONSTRAINT "ai_requests_user_id_fkey";
ALTER TABLE "ai_requests" ALTER COLUMN "user_id" DROP NOT NULL;
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "ai_requests_created_at_idx" ON "ai_requests"("created_at");
