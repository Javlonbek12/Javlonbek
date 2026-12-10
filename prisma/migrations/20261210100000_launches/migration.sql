-- CreateTable
CREATE TABLE "LaunchMonth" (
    "month" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "nameMonth" TEXT,
    "rows" INTEGER NOT NULL,
    "qty" DOUBLE PRECISION NOT NULL,
    "sellIn" DOUBLE PRECISION NOT NULL,
    "negatives" INTEGER NOT NULL,
    "badDates" INTEGER NOT NULL,
    "badQty" INTEGER NOT NULL,
    "otherMonth" INTEGER NOT NULL,
    "firstDay" TEXT NOT NULL,
    "lastDay" TEXT NOT NULL,
    "skus" INTEGER NOT NULL,
    "stores" INTEGER NOT NULL,
    "notGiven" JSONB NOT NULL DEFAULT '{}',
    "data" BYTEA NOT NULL,
    "dataSize" INTEGER NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LaunchMonth_pkey" PRIMARY KEY ("month")
);

-- CreateTable
CREATE TABLE "LaunchSource" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "month" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LaunchSource_pkey" PRIMARY KEY ("id")
);
