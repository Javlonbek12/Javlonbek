-- CreateTable
CREATE TABLE "ConnectSource" (
    "kind" "ConnectKind" NOT NULL,
    "fileName" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "rows" INTEGER NOT NULL,
    "from" TEXT,
    "to" TEXT,
    "exportDay" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConnectSource_pkey" PRIMARY KEY ("kind")
);

-- CreateIndex
CREATE INDEX "ConnectSource_path_idx" ON "ConnectSource"("path");
