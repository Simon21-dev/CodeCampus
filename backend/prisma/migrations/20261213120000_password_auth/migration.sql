-- DropForeignKey
ALTER TABLE "OAuthAccount" DROP CONSTRAINT "OAuthAccount_userId_fkey";

-- DropForeignKey
ALTER TABLE "VerificationCode" DROP CONSTRAINT "VerificationCode_userId_fkey";

-- Accounts that only used social login get an unusable password hash ("!" never matches
-- bcrypt); an admin can set a real password for them from the Users page.
UPDATE "User" SET "passwordHash" = '!' WHERE "passwordHash" IS NULL;

-- AlterTable
ALTER TABLE "User" DROP COLUMN "isVerified",
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ALTER COLUMN "passwordHash" SET NOT NULL;

-- DropTable
DROP TABLE "OAuthAccount";

-- DropTable
DROP TABLE "VerificationCode";

-- DropEnum
DROP TYPE "CodePurpose";

