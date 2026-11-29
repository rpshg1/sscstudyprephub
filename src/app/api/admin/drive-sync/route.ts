import { after, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getDriveSyncJobStatus,
  getGoogleDriveConfigStatus,
  syncGoogleDriveFolder,
  syncPyqsFromDrive,
} from "@/lib/google-drive";
import { jsonError, requireApiAdmin } from "@/lib/api-helpers";
import { revalidateCatalogPaths } from "@/lib/revalidate";

export const maxDuration = 60;

export async function GET() {
  const { errorResponse } = await requireApiAdmin();
  if (errorResponse) return errorResponse;

  const config = getGoogleDriveConfigStatus();
  const logs = await prisma.driveSyncLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 15,
  });

  return NextResponse.json({
    config,
    shrinkMeConfigured: Boolean(process.env.SHRINKME_API_TOKEN?.trim()),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    activeJob: getDriveSyncJobStatus(),
    logs,
  });
}

export async function POST(req: Request) {
  const { errorResponse } = await requireApiAdmin();
  if (errorResponse) return errorResponse;

  const config = getGoogleDriveConfigStatus();
  if (!config.configured) {
    return jsonError(
      "Google Drive is not configured yet. Add GOOGLE_DRIVE_FOLDER_ID and GOOGLE_SERVICE_ACCOUNT_JSON (or GOOGLE_DRIVE_API_KEY) to .env.",
      400,
      { config }
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    mode?: "books" | "pyqs";
    autoPublish?: boolean;
    maxImportCount?: number;
    clearExistingBooks?: boolean;
    clearExistingPyqs?: boolean;
    waitForCompletion?: boolean;
  };

  const current = getDriveSyncJobStatus();
  if (current.running) {
    return NextResponse.json({ started: false, activeJob: current }, { status: 202 });
  }

  if (body?.mode === "pyqs") {
    const summary = await syncPyqsFromDrive(
      body?.clearExistingPyqs ? "admin_reset_pyqs" : "admin_manual_pyqs",
      {
        autoPublish: body?.autoPublish ?? true,
        clearExistingPyqs: Boolean(body?.clearExistingPyqs),
      }
    );

    revalidateCatalogPaths();

    if (summary.status === "FAILED") {
      return jsonError(
        summary.errors[0] || "PYQ Drive sync failed.",
        400,
        { summary }
      );
    }

    return NextResponse.json({
      started: true,
      completed: true,
      mode: "pyqs",
      deletedOldPyqs: summary.deletedOldPyqs ?? 0,
      summary,
    });
  }

  if (body?.clearExistingBooks) {
    const oldBooks = await prisma.resource.findMany({
      where: { resourceType: "BOOK" },
      select: { slug: true },
    });
    const deleted = await prisma.resource.deleteMany({
      where: { resourceType: "BOOK" },
    });

    const summary = await syncGoogleDriveFolder("admin_reset_books", {
      autoPublish: body?.autoPublish ?? true,
      maxImportCount: Number(body?.maxImportCount) || 10,
    });

    revalidateCatalogPaths();
    for (const b of oldBooks) {
      revalidateCatalogPaths(b.slug);
    }
    for (const slug of summary.importedSlugs) {
      revalidateCatalogPaths(slug);
    }

    return NextResponse.json({
      started: true,
      completed: true,
      deletedOldBooks: deleted.count,
      summary,
    });
  }

  if (body?.waitForCompletion) {
    const summary = await syncGoogleDriveFolder("admin_manual", {
      autoPublish: Boolean(body?.autoPublish),
      maxImportCount: Number(body?.maxImportCount) || 5,
    });
    revalidateCatalogPaths();
    for (const slug of summary.importedSlugs) {
      revalidateCatalogPaths(slug);
    }
    return NextResponse.json({
      started: true,
      completed: true,
      summary,
    });
  }

  after(async () => {
    await syncGoogleDriveFolder("admin_manual", {
      autoPublish: Boolean(body?.autoPublish),
      maxImportCount: Number(body?.maxImportCount) || 5,
    });
  });

  return NextResponse.json(
    {
      started: true,
      activeJob: {
        ...current,
        running: true,
        progressText: "Starting Google Drive sync...",
      },
    },
    { status: 202 }
  );
}
