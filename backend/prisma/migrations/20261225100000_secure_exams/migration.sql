-- CreateEnum
CREATE TYPE "CheckerType" AS ENUM ('EXACT', 'DECIMAL', 'MULTIPLE', 'CUSTOM');

-- AlterTable
ALTER TABLE "Contest" ADD COLUMN     "batches" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "maxViolations" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "requirePhone" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "secureMode" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Problem" ADD COLUMN     "checkerCode" TEXT,
ADD COLUMN     "checkerLanguage" TEXT,
ADD COLUMN     "checkerTolerance" DOUBLE PRECISION NOT NULL DEFAULT 0.000001,
ADD COLUMN     "checkerType" "CheckerType" NOT NULL DEFAULT 'EXACT';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "ssoSubject" TEXT;

-- CreateTable
CREATE TABLE "LoginActivity" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "client" TEXT NOT NULL,
    "deviceType" TEXT NOT NULL,
    "deviceName" TEXT NOT NULL,
    "userAgent" TEXT,
    "ip" TEXT,
    "loginAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "logoutAt" TIMESTAMP(3),
    "logoutReason" TEXT,

    CONSTRAINT "LoginActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasswordReset" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordReset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamSession" (
    "id" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "lockReason" TEXT,
    "violationCount" INTEGER NOT NULL DEFAULT 0,
    "laptopFamilyId" TEXT NOT NULL,
    "laptopDevice" TEXT NOT NULL,
    "laptopIp" TEXT,
    "laptopSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "phoneFamilyId" TEXT,
    "phoneDevice" TEXT,
    "phoneIp" TEXT,
    "phonePairedAt" TIMESTAMP(3),
    "phoneSeenAt" TIMESTAMP(3),
    "phoneAwayAt" TIMESTAMP(3),

    CONSTRAINT "ExamSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProctorEvent" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "violation" BOOLEAN NOT NULL DEFAULT false,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProctorEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LoginActivity_familyId_key" ON "LoginActivity"("familyId");

-- CreateIndex
CREATE INDEX "LoginActivity_userId_loginAt_idx" ON "LoginActivity"("userId", "loginAt");

-- CreateIndex
CREATE INDEX "LoginActivity_loginAt_idx" ON "LoginActivity"("loginAt");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordReset_tokenHash_key" ON "PasswordReset"("tokenHash");

-- CreateIndex
CREATE INDEX "PasswordReset_userId_idx" ON "PasswordReset"("userId");

-- CreateIndex
CREATE INDEX "ExamSession_userId_idx" ON "ExamSession"("userId");

-- CreateIndex
CREATE INDEX "ExamSession_phoneFamilyId_idx" ON "ExamSession"("phoneFamilyId");

-- CreateIndex
CREATE UNIQUE INDEX "ExamSession_contestId_userId_key" ON "ExamSession"("contestId", "userId");

-- CreateIndex
CREATE INDEX "ProctorEvent_sessionId_createdAt_idx" ON "ProctorEvent"("sessionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_ssoSubject_key" ON "User"("ssoSubject");

-- AddForeignKey
ALTER TABLE "LoginActivity" ADD CONSTRAINT "LoginActivity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordReset" ADD CONSTRAINT "PasswordReset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamSession" ADD CONSTRAINT "ExamSession_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "Contest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamSession" ADD CONSTRAINT "ExamSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProctorEvent" ADD CONSTRAINT "ProctorEvent_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ExamSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

