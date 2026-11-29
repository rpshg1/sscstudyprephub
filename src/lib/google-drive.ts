import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { shortenWithShrinkMeApi } from "@/lib/ads/adapter";
import { inspectAndCreateSamplePdf } from "@/lib/pdf-sample";
import { enrichBookMetadata } from "@/lib/metadata-enricher";
import { validatePdfBuffer } from "@/lib/storage";
import { ensurePyqCategory, ensureSyllabusCategory } from "@/lib/resources";
import { classifyPyqPdf } from "@/lib/pyq-classifier";
import {
  extractPaymentFields,
  mergePaymentIntoSeoMetadataJson,
} from "@/lib/resource-payment";

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  description?: string;
  webViewLink?: string;
  parents?: string[];
  md5Checksum?: string;
  fromRoadmapsFolder?: boolean;
  fromSyllabusFolder?: boolean;
}

export function isRoadmapCandidate(input: {
  fileName?: string;
  title?: string;
  fromRoadmapsFolder?: boolean;
}): boolean {
  if (input.fromRoadmapsFolder) return true;
  const text = `${input.fileName || ""} ${input.title || ""}`;
  return /(?:^|[^a-z])(roadmaps?|road[\s_-]?maps?|study[\s_-]?plans?|strateg(?:y|ies)|timetables?|time[\s_-]?tables?|schedules?|planners?)(?:$|[^a-z])/i.test(
    text
  );
}

export function isSyllabusCandidate(input: {
  fileName?: string;
  title?: string;
  fromSyllabusFolder?: boolean;
}): boolean {
  if (input.fromSyllabusFolder) return true;
  const text = `${input.fileName || ""} ${input.title || ""}`;
  return /(?:^|[^a-z])(syllabus|syllabi|exam[\s_-]?pattern)(?:$|[^a-z])/i.test(text);
}

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function getServiceAccountCreds(): ServiceAccountCreds | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const decoded = raw.startsWith("{")
      ? raw
      : Buffer.from(raw, "base64").toString("utf8");
    const parsed = JSON.parse(decoded) as ServiceAccountCreds;
    if (parsed.client_email && parsed.private_key) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function extractDriveFolderId(raw: string | undefined): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  const urlMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (urlMatch) return urlMatch[1];
  const idParam = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParam) return idParam[1];
  return trimmed;
}

export function getGoogleDriveConfigStatus() {
  const folderId = extractDriveFolderId(process.env.GOOGLE_DRIVE_FOLDER_ID);
  const pyqsFolderId = extractDriveFolderId(process.env.GOOGLE_DRIVE_PYQS_FOLDER_ID);
  const serviceAccount = getServiceAccountCreds();
  const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim() || "";

  return {
    configured: Boolean(folderId && (serviceAccount || apiKey)),
    folderId: folderId || null,
    pyqsFolderId: pyqsFolderId || null,
    authMode: serviceAccount ? "service_account" : apiKey ? "api_key" : "unconfigured",
    serviceAccountEmail: serviceAccount?.client_email || null,
  };
}

let cachedToken: { token: string; expiresAt: number } | null = null;

async function getGoogleAccessToken(): Promise<string | null> {
  const creds = getServiceAccountCreds();
  if (!creds) return null;

  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString(
    "base64url"
  );
  const claimSet = Buffer.from(
    JSON.stringify({
      iss: creds.client_email,
      scope: "https://www.googleapis.com/auth/drive.readonly",
      aud: creds.token_uri || "https://oauth2.googleapis.com/token",
      exp: nowSec + 3600,
      iat: nowSec,
    })
  ).toString("base64url");

  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsignedJwt);
  const signature = signer.sign(creds.private_key, "base64url");
  const assertion = `${unsignedJwt}.${signature}`;

  const tokenUri = creds.token_uri || "https://oauth2.googleapis.com/token";
  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google OAuth token exchange failed: ${errText.slice(0, 200)}`);
  }

  const json = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = {
    token: json.access_token,
    expiresAt: Date.now() + (json.expires_in || 3600) * 1000,
  };
  return cachedToken.token;
}

async function queryDriveFiles(
  q: string,
  fields: string,
  accessToken: string | null,
  apiKey: string | undefined,
  options: { paginate?: boolean; orderBy?: string | null } = {}
): Promise<DriveFileItem[]> {
  const out: DriveFileItem[] = [];
  let pageToken = "";
  const paginate = options.paginate ?? false;
  const normalizedFields = paginate && !fields.includes("nextPageToken")
    ? `nextPageToken,${fields}`
    : fields;

  do {
    const url = new URL("https://www.googleapis.com/drive/v3/files");
    url.searchParams.set("q", q);
    url.searchParams.set("fields", normalizedFields);
    if (options.orderBy !== null) {
      url.searchParams.set("orderBy", options.orderBy ?? "modifiedTime desc");
    }
    url.searchParams.set("pageSize", paginate ? "1000" : "100");
    url.searchParams.set("supportsAllDrives", "true");
    url.searchParams.set("includeItemsFromAllDrives", "true");
    if (pageToken) {
      url.searchParams.set("pageToken", pageToken);
    }
    if (!accessToken && apiKey) {
      url.searchParams.set("key", apiKey);
    }

    const res = await fetch(url.toString(), {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Google Drive API list failed (${res.status}): ${body.slice(0, 240)}`);
    }

    const data = (await res.json()) as {
      files?: DriveFileItem[];
      nextPageToken?: string;
    };
    out.push(...(data.files ?? []));
    pageToken = paginate ? data.nextPageToken || "" : "";
  } while (pageToken);

  return out;
}

export async function listDriveFolderPdfs(): Promise<DriveFileItem[]> {
  const folderId = extractDriveFolderId(process.env.GOOGLE_DRIVE_FOLDER_ID);
  const dedicatedRoadmapsFolderId = extractDriveFolderId(
    process.env.GOOGLE_DRIVE_ROADMAPS_FOLDER_ID
  );
  const dedicatedSyllabusFolderId = extractDriveFolderId(
    process.env.GOOGLE_DRIVE_SYLLABUS_FOLDER_ID
  );
  if (!folderId && !dedicatedRoadmapsFolderId && !dedicatedSyllabusFolderId) {
    throw new Error("GOOGLE_DRIVE_FOLDER_ID is not configured.");
  }

  const accessToken = await getGoogleAccessToken();
  const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();

  if (!accessToken && !apiKey) {
    throw new Error(
      "Configure GOOGLE_SERVICE_ACCOUNT_JSON or GOOGLE_DRIVE_API_KEY in environment variables."
    );
  }

  const pdfFields = "files(id,name,mimeType,size,modifiedTime,description,webViewLink)";
  const merged = new Map<string, DriveFileItem>();

  if (folderId) {
    const [rootPdfs, subfolders] = await Promise.all([
      queryDriveFiles(
        `'${folderId}' in parents and mimeType='application/pdf' and trashed=false`,
        pdfFields,
        accessToken,
        apiKey
      ),
      queryDriveFiles(
        `'${folderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
        "files(id,name,mimeType)",
        accessToken,
        apiKey
      ).catch(() => [] as DriveFileItem[]),
    ]);

    for (const file of rootPdfs) {
      merged.set(file.id, { ...file, fromRoadmapsFolder: false, fromSyllabusFolder: false });
    }

    const roadmapSubfolders = subfolders.filter((f) =>
      /(?:^|[^a-z])(roadmaps?|study[\s_-]?plans?|strateg(?:y|ies)|planners?)(?:$|[^a-z])/i.test(
        f.name
      )
    );

    for (const sub of roadmapSubfolders) {
      const subPdfs = await queryDriveFiles(
        `'${sub.id}' in parents and mimeType='application/pdf' and trashed=false`,
        pdfFields,
        accessToken,
        apiKey
      ).catch(() => [] as DriveFileItem[]);
      for (const file of subPdfs) {
        merged.set(file.id, { ...file, fromRoadmapsFolder: true });
      }
    }

    const syllabusSubfolders = subfolders.filter((f) =>
      /(?:^|[^a-z])(syllabus|syllabi|exam[\s_-]?pattern)(?:$|[^a-z])/i.test(f.name)
    );

    for (const sub of syllabusSubfolders) {
      const subPdfs = await queryDriveFiles(
        `'${sub.id}' in parents and mimeType='application/pdf' and trashed=false`,
        pdfFields,
        accessToken,
        apiKey
      ).catch(() => [] as DriveFileItem[]);
      for (const file of subPdfs) {
        merged.set(file.id, { ...file, fromSyllabusFolder: true });
      }
    }
  }

  if (dedicatedRoadmapsFolderId && dedicatedRoadmapsFolderId !== folderId) {
    const roadmapPdfs = await queryDriveFiles(
      `'${dedicatedRoadmapsFolderId}' in parents and mimeType='application/pdf' and trashed=false`,
      pdfFields,
      accessToken,
      apiKey
    );
    for (const file of roadmapPdfs) {
      merged.set(file.id, { ...file, fromRoadmapsFolder: true });
    }
  }

  if (
    dedicatedSyllabusFolderId &&
    dedicatedSyllabusFolderId !== folderId &&
    dedicatedSyllabusFolderId !== dedicatedRoadmapsFolderId
  ) {
    const syllabusPdfs = await queryDriveFiles(
      `'${dedicatedSyllabusFolderId}' in parents and mimeType='application/pdf' and trashed=false`,
      pdfFields,
      accessToken,
      apiKey
    );
    for (const file of syllabusPdfs) {
      merged.set(file.id, { ...file, fromSyllabusFolder: true });
    }
  }

  return Array.from(merged.values());
}

export async function openDriveDownloadStream(fileId: string): Promise<{
  stream: ReadableStream<Uint8Array>;
  contentLength: string | null;
}> {
  const accessToken = await getGoogleAccessToken();
  const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();

  if (accessToken) {
    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      fileId
    )}?alt=media&supportsAllDrives=true`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (res.ok && res.body) {
      return {
        stream: res.body as ReadableStream<Uint8Array>,
        contentLength: res.headers.get("content-length"),
      };
    }
  }

  if (apiKey) {
    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      fileId
    )}?alt=media&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, { cache: "no-store" });
    if (res.ok && res.body) {
      return {
        stream: res.body as ReadableStream<Uint8Array>,
        contentLength: res.headers.get("content-length"),
      };
    }
  }

  throw new Error(`Could not open streaming download for Google Drive file ${fileId}`);
}

const MAX_DRIVE_PDF_BYTES = 1024 * 1024 * 1024; // 1 GB
const DRIVE_CHUNK_BYTES = 24 * 1024 * 1024; // 24 MB HTTP Range chunks

export interface DriveSyncJobStatus {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  currentFile: string | null;
  progressText: string | null;
  filesScanned: number;
  filesImported: number;
  filesUpdated: number;
  filesSkipped: number;
  errors: string[];
}

const globalForDriveJob = globalThis as unknown as {
  __ssphDriveSyncJob?: DriveSyncJobStatus;
};

function getJobState(): DriveSyncJobStatus {
  if (!globalForDriveJob.__ssphDriveSyncJob) {
    globalForDriveJob.__ssphDriveSyncJob = {
      running: false,
      startedAt: null,
      finishedAt: null,
      currentFile: null,
      progressText: null,
      filesScanned: 0,
      filesImported: 0,
      filesUpdated: 0,
      filesSkipped: 0,
      errors: [],
    };
  }
  return globalForDriveJob.__ssphDriveSyncJob;
}

export function getDriveSyncJobStatus(): DriveSyncJobStatus {
  return { ...getJobState() };
}

async function fetchDriveChunkWithRetry(
  url: string,
  headers: Record<string, string>,
  start: number,
  end: number
): Promise<Buffer> {
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          ...headers,
          Range: `bytes=${start}-${end}`,
        },
        signal: AbortSignal.timeout(90_000),
        cache: "no-store",
      });
      if (res.status === 200 || res.status === 206) {
        return Buffer.from(await res.arrayBuffer());
      }
      lastErr = new Error(`Drive HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, attempt * 1000));
  }
  throw lastErr instanceof Error ? lastErr : new Error("Drive chunk download failed");
}

export async function downloadDriveFileBuffer(
  fileId: string,
  totalBytesHint = 0,
  onProgress?: (downloadedBytes: number, totalBytes: number) => void
): Promise<Buffer> {
  const accessToken = await getGoogleAccessToken();
  const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();

  let targetUrl = "";
  const headers: Record<string, string> = {};

  if (accessToken) {
    targetUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      fileId
    )}?alt=media&supportsAllDrives=true`;
    headers.Authorization = `Bearer ${accessToken}`;
  } else if (apiKey) {
    targetUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      fileId
    )}?alt=media&key=${encodeURIComponent(apiKey)}`;
  } else {
    targetUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
  }

  // Use resilient 24 MB HTTP Range chunks for large PDFs (> 24 MB)
  if (totalBytesHint > DRIVE_CHUNK_BYTES && totalBytesHint <= MAX_DRIVE_PDF_BYTES) {
    const chunks: Buffer[] = [];
    let offset = 0;
    while (offset < totalBytesHint) {
      const end = Math.min(offset + DRIVE_CHUNK_BYTES - 1, totalBytesHint - 1);
      const chunk = await fetchDriveChunkWithRetry(targetUrl, headers, offset, end);
      if (offset === 0 && chunk.subarray(0, 5).toString("ascii") !== "%PDF-") {
        throw new Error("Drive file does not start with a valid %PDF- signature.");
      }
      chunks.push(chunk);
      offset += chunk.byteLength;
      onProgress?.(offset, totalBytesHint);
      if (chunk.byteLength === 0) break;
    }
    return Buffer.concat(chunks);
  }

  const res = await fetch(targetUrl, {
    headers,
    redirect: "follow",
    signal: AbortSignal.timeout(120_000),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Failed to download Google Drive file ${fileId} (${res.status})`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error(
      "Downloaded Drive response is not a direct PDF (check folder sharing or Service Account permissions)."
    );
  }
  return buf;
}

export function buildDriveDirectDownloadUrl(fileId: string): string {
  return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
}

function toSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || `book-${Date.now()}`
  );
}

function mapSubjectToCategorySlug(subjects: string[], title: string): string {
  const combined = `${subjects.join(" ")} ${title}`.toLowerCase();
  if (/math|quant|algebra|trigonometry|geometry/.test(combined)) return "mathematics";
  if (/english|grammar|vocab/.test(combined)) return "english";
  if (/reason/.test(combined)) return "reasoning";
  if (/polity|constitution/.test(combined)) return "indian-polity";
  if (/history/.test(combined)) return "history";
  if (/geography/.test(combined)) return "geography";
  if (/econom/.test(combined)) return "economics";
  if (/science|physics|chemistry|biology/.test(combined)) return "general-science";
  if (/computer/.test(combined)) return "computer-knowledge";
  if (/current affair/.test(combined)) return "current-affairs";
  if (/roadmap/.test(combined)) return "study-roadmaps";
  if (/previous year|pyq/.test(combined)) return "previous-year-questions";
  return "preparation-books";
}

function mapExamRelevanceToEnum(
  exams: string[]
): "SSC_CGL" | "SSC_CHSL" | "SSC_MTS" | "SSC_CPO" | "SSC_GD" | "ALL_SSC" {
  const joined = exams.join(" ").toUpperCase();
  if (joined.includes("CGL") && joined.includes("CHSL")) return "ALL_SSC";
  if (joined.includes("CGL")) return "SSC_CGL";
  if (joined.includes("CHSL")) return "SSC_CHSL";
  if (joined.includes("MTS")) return "SSC_MTS";
  if (joined.includes("CPO")) return "SSC_CPO";
  if (joined.includes("GD")) return "SSC_GD";
  return "ALL_SSC";
}

export interface DriveSyncSummary {
  status: "SUCCESS" | "FAILED";
  filesScanned: number;
  filesImported: number;
  filesUpdated: number;
  filesSkipped: number;
  importedSlugs: string[];
  errors: string[];
}

export async function syncGoogleDriveFolder(
  trigger = "manual",
  options: { autoPublish?: boolean; maxImportCount?: number } = {}
): Promise<DriveSyncSummary> {
  const autoPublish = options.autoPublish ?? false;
  const maxImportCount = options.maxImportCount ?? 5;
  const errors: string[] = [];
  const importedSlugs: string[] = [];
  let filesScanned = 0;
  let filesImported = 0;
  let filesUpdated = 0;
  let filesSkipped = 0;
  const job = getJobState();

  job.running = true;
  job.startedAt = new Date().toISOString();
  job.finishedAt = null;
  job.currentFile = null;
  job.progressText = "Listing PDFs in Google Drive folder...";
  job.filesScanned = 0;
  job.filesImported = 0;
  job.filesUpdated = 0;
  job.filesSkipped = 0;
  job.errors = [];

  try {
    const rawFiles = await listDriveFolderPdfs();
    // Process smallest PDFs first so smaller books finish fast while larger books follow
    const files = [...rawFiles].sort(
      (a, b) => Number(a.size || 0) - Number(b.size || 0)
    );
    filesScanned = files.length;
    job.filesScanned = filesScanned;

    await ensureSyllabusCategory().catch(() => {});
    const categories = await prisma.category.findMany({
      where: { isActive: true },
      select: { id: true, slug: true },
    });
    const catMap = new Map(categories.map((c) => [c.slug, c.id]));
    const defaultCatId =
      catMap.get("preparation-books") || categories[0]?.id || "";

    let processedThisRun = 0;
    for (const file of files) {
      try {
        const existing = await prisma.resource.findUnique({
          where: { driveFileId: file.id },
          select: {
            id: true,
            slug: true,
            driveModifiedTime: true,
            adShortlinkUrl: true,
            seoMetadataJson: true,
          },
        });

        const driveModTime = file.modifiedTime ? new Date(file.modifiedTime) : null;
        if (
          existing &&
          driveModTime &&
          existing.driveModifiedTime &&
          existing.driveModifiedTime.getTime() === driveModTime.getTime()
        ) {
          filesSkipped += 1;
          job.filesSkipped = filesSkipped;
          continue;
        }

        if (processedThisRun >= maxImportCount) {
          filesSkipped += 1;
          job.filesSkipped = filesSkipped;
          continue;
        }
        processedThisRun += 1;

        const sizeHintBytes = Number(file.size || 0);
        job.currentFile = file.name;
        job.progressText = `Downloading ${file.name} (${
          sizeHintBytes ? `${Math.round(sizeHintBytes / (1024 * 1024))} MB` : "PDF"
        })...`;

        const pdfBuffer = await downloadDriveFileBuffer(
          file.id,
          sizeHintBytes,
          (doneBytes, totalBytes) => {
            const doneMb = Math.round(doneBytes / (1024 * 1024));
            const totalMb = Math.round(totalBytes / (1024 * 1024));
            job.progressText = `Downloading ${file.name} (${doneMb} / ${totalMb} MB)...`;
          }
        );
        validatePdfBuffer(pdfBuffer, file.name, MAX_DRIVE_PDF_BYTES);

        const sizeMb = pdfBuffer.byteLength / (1024 * 1024);
        const fileSizeLabel =
          sizeMb >= 1
            ? `${sizeMb.toFixed(1)} MB`
            : `${Math.max(1, Math.round(pdfBuffer.byteLength / 1024))} KB`;

        const baseSlug = existing?.slug || toSlug(file.name.replace(/\.pdf$/i, ""));
        const existingSlugConflict = !existing
          ? await prisma.resource.findUnique({
              where: { slug: baseSlug },
              select: { id: true },
            })
          : null;
        const finalSlug = existingSlugConflict
          ? `${baseSlug}-${file.id.slice(0, 6).toLowerCase()}`
          : baseSlug;

        // 1. Slice first 10-15 pages sample preview & extract opening text (resilient fallback)
        job.progressText = `Extracting 15-page sample preview for ${file.name}...`;
        let pdfInspection: {
          totalPages: number;
          samplePageCount: number;
          sampleStoragePath: string | null;
          thumbnailUrl: string | null;
          embeddedTitle: string;
          embeddedAuthor: string;
          extractedTextSnippet: string;
        } = {
          totalPages: 0,
          samplePageCount: 0,
          sampleStoragePath: null,
          thumbnailUrl: null,
          embeddedTitle: "",
          embeddedAuthor: "",
          extractedTextSnippet: "",
        };

        try {
          pdfInspection = await inspectAndCreateSamplePdf(pdfBuffer, finalSlug);
        } catch (sampleErr) {
          console.warn(
            `Sample preview slice skipped for ${file.name}:`,
            sampleErr instanceof Error ? sampleErr.message : sampleErr
          );
        }

        // 2. Search web (Google Books / Open Library / optional Gemini) & build SEO JSON
        job.progressText = `Fetching SEO metadata from Google Books & web for ${file.name}...`;
        const enriched = await enrichBookMetadata({
          rawFileName: file.name,
          title: pdfInspection.embeddedTitle || undefined,
          author: pdfInspection.embeddedAuthor || undefined,
          actualPdfPages: pdfInspection.totalPages || undefined,
          extractedPdfText: pdfInspection.extractedTextSnippet,
        });

        const isRoadmap = isRoadmapCandidate({
          fileName: file.name,
          title: enriched.metadata.title,
          fromRoadmapsFolder: file.fromRoadmapsFolder,
        });
        const isSyllabus =
          !isRoadmap &&
          isSyllabusCandidate({
            fileName: file.name,
            title: enriched.metadata.title,
            fromSyllabusFolder: file.fromSyllabusFolder,
          });
        const isAlwaysFree = isRoadmap || isSyllabus;

        // 3. Direct Google Drive URL; create ShrinkMe.io free ad-supported link for Books/PYQs only (Roadmaps & Syllabus stay 100% free & ad-free)
        const driveDirectUrl = buildDriveDirectDownloadUrl(file.id);
        let adShortlinkUrl: string | null = isAlwaysFree
          ? null
          : existing?.adShortlinkUrl || null;
        if (isAlwaysFree) {
          job.progressText = `Configuring completely free direct download for ${file.name}...`;
        } else {
          job.progressText = `Creating ShrinkMe.io free link for ${file.name}...`;
          if (!adShortlinkUrl && process.env.SHRINKME_API_TOKEN?.trim()) {
            try {
              adShortlinkUrl = await shortenWithShrinkMeApi(driveDirectUrl);
            } catch (shrinkErr) {
              console.warn(
                `[DriveSync] ShrinkMe link creation skipped for ${file.name}:`,
                shrinkErr instanceof Error ? shrinkErr.message : shrinkErr
              );
            }
          }
        }

        const catSlug = isRoadmap
          ? "study-roadmaps"
          : isSyllabus
            ? "syllabus"
            : mapSubjectToCategorySlug(
                enriched.metadata.subject,
                enriched.metadata.title
              );
        const categoryId = catMap.get(catSlug) || defaultCatId;
        const examCategory = mapExamRelevanceToEnum(enriched.metadata.examRelevance);

        const resourceData = {
          title: enriched.metadata.title,
          description: enriched.metadata.description,
          shortDescription: enriched.metadata.shortDescription || null,
          examCategory,
          resourceType: isRoadmap
            ? ("ROADMAP" as const)
            : isSyllabus
              ? ("NOTES" as const)
              : ("BOOK" as const),
          subject: isRoadmap
            ? enriched.metadata.subject[0] || "Study Roadmap"
            : isSyllabus
              ? enriched.metadata.subject[0] || "SSC Exam Syllabus"
              : enriched.metadata.subject[0] || "Competitive Exam Prep",
          categoryId,
          coverImageUrl: pdfInspection.thumbnailUrl || enriched.coverThumbnailUrl,
          storageType: "GOOGLE_DRIVE" as const,
          protectedFileUrl: driveDirectUrl,
          driveFileId: file.id,
          driveModifiedTime: driveModTime,
          sampleStoragePath: pdfInspection.sampleStoragePath,
          samplePageCount: pdfInspection.samplePageCount,
          adShortlinkUrl,
          fileFormat: "PDF",
          fileSizeLabel,
          pageCount: enriched.metadata.totalPages || pdfInspection.totalPages,
          authorSource: enriched.metadata.author || "Google Drive Sync",
          author: enriched.metadata.author || null,
          publisher: enriched.metadata.publisher || null,
          yearPublished: enriched.metadata.yearPublished || null,
          language: enriched.metadata.language || "English",
          edition: enriched.metadata.edition || null,
          isbn: enriched.metadata.isbn || null,
          difficulty: enriched.metadata.difficulty || "intermediate",
          genreJson: JSON.stringify(enriched.metadata.genre),
          subjectsJson: JSON.stringify(enriched.metadata.subject),
          examRelevanceJson: JSON.stringify(enriched.metadata.examRelevance),
          tagsJson: JSON.stringify(enriched.metadata.tags),
          seoMetadataJson: mergePaymentIntoSeoMetadataJson(
            JSON.stringify(enriched.metadata),
            extractPaymentFields(existing?.seoMetadataJson)
          ),
          accessType: isAlwaysFree ? ("FREE" as const) : ("AD_SUPPORTED" as const),
          isPublished: autoPublish,
          isDemo: false,
        };

        if (existing) {
          await prisma.resource.update({
            where: { id: existing.id },
            data: resourceData,
          });
          filesUpdated += 1;
          job.filesUpdated = filesUpdated;
        } else {
          await prisma.resource.create({
            data: {
              slug: finalSlug,
              ...resourceData,
            },
          });
          filesImported += 1;
          job.filesImported = filesImported;
        }

        importedSlugs.push(finalSlug);
      } catch (fileErr) {
        console.error(`[DriveSync] Error importing ${file.name}:`, fileErr);
        const causeMsg =
          fileErr instanceof Error && fileErr.cause
            ? ` [Cause: ${(fileErr.cause as Error).message || String(fileErr.cause)}]`
            : "";
        const msg =
          fileErr instanceof Error
            ? `${fileErr.message}${causeMsg}`
            : "Unknown file sync error";
        errors.push(`${file.name}: ${msg}`);
        job.errors = [...errors];
      }
    }

    await prisma.driveSyncLog.create({
      data: {
        trigger,
        status: errors.length > 0 && filesImported === 0 ? "PARTIAL" : "SUCCESS",
        filesScanned,
        filesImported,
        filesUpdated,
        filesSkipped,
        errorMessage: errors.length > 0 ? errors.join(" | ").slice(0, 1000) : null,
        detailsJson: JSON.stringify({ importedSlugs }),
      },
    });

    job.running = false;
    job.finishedAt = new Date().toISOString();
    job.currentFile = null;
    job.progressText = `Sync finished: ${filesImported} imported, ${filesUpdated} updated, ${filesSkipped} skipped.`;

    return {
      status: "SUCCESS",
      filesScanned,
      filesImported,
      filesUpdated,
      filesSkipped,
      importedSlugs,
      errors,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Google Drive sync failed";
    job.running = false;
    job.finishedAt = new Date().toISOString();
    job.currentFile = null;
    job.progressText = `Sync failed: ${errMsg}`;
    job.errors = [errMsg, ...errors];

    await prisma.driveSyncLog
      .create({
        data: {
          trigger,
          status: "FAILED",
          filesScanned,
          filesImported,
          filesUpdated,
          filesSkipped,
          errorMessage: errMsg.slice(0, 1000),
        },
      })
      .catch(() => {});

    return {
      status: "FAILED",
      filesScanned,
      filesImported,
      filesUpdated,
      filesSkipped,
      importedSlugs,
      errors: [errMsg, ...errors],
    };
  }
}

export function startDriveSyncJob(
  trigger = "admin_manual",
  options: { autoPublish?: boolean; maxImportCount?: number } = {}
): { started: boolean; activeJob: DriveSyncJobStatus } {
  const job = getJobState();
  if (job.running) {
    return { started: false, activeJob: { ...job } };
  }
  job.running = true;
  job.startedAt = new Date().toISOString();
  job.finishedAt = null;
  job.progressText = "Starting Google Drive sync...";
  job.errors = [];

  // Fire-and-forget background execution inside Node server process
  void syncGoogleDriveFolder(trigger, options);

  return { started: true, activeJob: { ...job } };
}

export async function registerDriveWatchWebhook(): Promise<{
  channelId: string;
  expiration: string;
}> {
  const folderId = extractDriveFolderId(process.env.GOOGLE_DRIVE_FOLDER_ID);
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");
  const webhookToken = process.env.GOOGLE_DRIVE_WEBHOOK_SECRET?.trim();
  const accessToken = await getGoogleAccessToken();

  if (!folderId || !accessToken) {
    throw new Error(
      "Service Account credentials and GOOGLE_DRIVE_FOLDER_ID are required for Drive push notifications."
    );
  }
  if (!siteUrl || !siteUrl.startsWith("https://")) {
    throw new Error(
      "NEXT_PUBLIC_SITE_URL must be an HTTPS domain to register Google Drive push webhooks. Use /api/cron/drive-sync or manual sync locally."
    );
  }

  const channelId = `ssph-drive-${crypto.randomUUID()}`;
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}/watch`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        id: channelId,
        type: "web_hook",
        address: `${siteUrl}/api/webhooks/google-drive`,
        ...(webhookToken ? { token: webhookToken } : {}),
      }),
      cache: "no-store",
    }
  );

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Drive files.watch failed (${res.status}): ${txt.slice(0, 240)}`);
  }

  const data = (await res.json()) as { id: string; expiration: string };
  return { channelId: data.id, expiration: data.expiration };
}

const EXAM_ACCENT_COLORS: Record<string, string> = {
  SSC_CGL: "#2563EB",
  SSC_CHSL: "#059669",
  SSC_MTS: "#7C3AED",
  SSC_CPO: "#DC2626",
  SSC_GD: "#D97706",
  UPSSSC_PET: "#0D9488",
  RRB_NTPC: "#0284C7",
  ALL_SSC: "#1E40AF",
};

function formatByteSizeLabel(sizeStr: string | undefined): string {
  const bytes = Number(sizeStr || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return "PDF";
  const mb = bytes / (1024 * 1024);
  return mb >= 1
    ? `${mb.toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export interface PyqSyncOptions {
  autoPublish?: boolean;
  clearExistingPyqs?: boolean;
}

/**
 * Discovers the Drive PYQS folder (via `GOOGLE_DRIVE_PYQS_FOLDER_ID` or auto-discovery
 * of shared/nested folders named PYQ/PYQS), recursively collects all PDFs with their
 * folder paths, deduplicates identical papers by MD5 checksum, auto-classifies each
 * paper by Exam, Year, Tier, Shift & Subject, and batch-imports them into the PYQ library.
 */
export async function syncPyqsFromDrive(
  trigger = "manual_pyqs",
  options: PyqSyncOptions = {}
): Promise<DriveSyncSummary & { deletedOldPyqs?: number }> {
  const autoPublish = options.autoPublish ?? true;
  const clearExistingPyqs = options.clearExistingPyqs ?? false;
  const errors: string[] = [];
  const importedSlugs: string[] = [];
  let filesScanned = 0;
  let filesImported = 0;
  const filesUpdated = 0;
  let filesSkipped = 0;
  let deletedOldPyqs = 0;

  const job = getJobState();
  job.running = true;
  job.startedAt = new Date().toISOString();
  job.finishedAt = null;
  job.currentFile = null;
  job.progressText = "Discovering PYQS folder & scanning exam papers in Google Drive...";
  job.filesScanned = 0;
  job.filesImported = 0;
  job.filesUpdated = 0;
  job.filesSkipped = 0;
  job.errors = [];

  try {
    const accessToken = await getGoogleAccessToken();
    const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();
    if (!accessToken && !apiKey) {
      throw new Error(
        "Configure GOOGLE_SERVICE_ACCOUNT_JSON or GOOGLE_DRIVE_API_KEY in environment variables."
      );
    }

    const explicitPyqsFolderId = extractDriveFolderId(
      process.env.GOOGLE_DRIVE_PYQS_FOLDER_ID
    );

    const [allFolders, allPdfs] = await Promise.all([
      queryDriveFiles(
        "mimeType='application/vnd.google-apps.folder' and trashed=false",
        "files(id,name,parents)",
        accessToken,
        apiKey,
        { paginate: true, orderBy: null }
      ),
      queryDriveFiles(
        "mimeType='application/pdf' and trashed=false",
        "files(id,name,mimeType,size,modifiedTime,parents,md5Checksum)",
        accessToken,
        apiKey,
        { paginate: true, orderBy: null }
      ),
    ]);

    const folderMap = new Map(allFolders.map((f) => [f.id, f]));
    const pyqRootIds = new Set<string>();
    if (explicitPyqsFolderId) {
      pyqRootIds.add(explicitPyqsFolderId);
    }
    for (const folder of allFolders) {
      if (
        /^(?:pyqs?|previous[\s_-]?year(?:s|[\s_-]?questions?)?)$/i.test(
          folder.name.trim()
        )
      ) {
        pyqRootIds.add(folder.id);
      }
    }

    if (pyqRootIds.size === 0) {
      throw new Error(
        "No PYQS Google Drive folder found. Share a folder named 'PYQS' with your service account or set GOOGLE_DRIVE_PYQS_FOLDER_ID."
      );
    }

    const resolveFolderPathInPyqTree = (
      parentIds: string[] | undefined
    ): string | null => {
      let cur = parentIds?.[0];
      const parts: string[] = [];
      let reachedPyqRoot = false;
      let guard = 0;
      while (cur && guard < 12) {
        if (pyqRootIds.has(cur)) {
          const rootFolder = folderMap.get(cur);
          parts.unshift(rootFolder?.name || "PYQS");
          reachedPyqRoot = true;
          break;
        }
        const f = folderMap.get(cur);
        if (!f) break;
        parts.unshift(f.name);
        cur = f.parents?.[0];
        guard += 1;
      }
      return reachedPyqRoot ? parts.join(" / ") : null;
    };

    const rawPyqEntries: Array<{ file: DriveFileItem; folderPath: string }> = [];
    for (const pdf of allPdfs) {
      const folderPath = resolveFolderPathInPyqTree(pdf.parents);
      if (folderPath) {
        rawPyqEntries.push({ file: pdf, folderPath });
      }
    }

    // Prefer 10-Year / larger bundle entries first, then deduplicate by MD5 checksum
    rawPyqEntries.sort((a, b) => {
      const a10 = /10[\s_-]?year/i.test(a.folderPath) ? 0 : 1;
      const b10 = /10[\s_-]?year/i.test(b.folderPath) ? 0 : 1;
      if (a10 !== b10) return a10 - b10;
      return a.file.name.localeCompare(b.file.name);
    });

    const dedupedByContent = new Map<string, { file: DriveFileItem; folderPath: string }>();
    for (const entry of rawPyqEntries) {
      const dedupeKey = entry.file.md5Checksum
        ? `md5:${entry.file.md5Checksum}`
        : `name:${entry.file.name.toLowerCase()}`;
      if (!dedupedByContent.has(dedupeKey)) {
        dedupedByContent.set(dedupeKey, entry);
      }
    }

    const uniqueEntries = Array.from(dedupedByContent.values());
    filesScanned = rawPyqEntries.length;
    filesSkipped = rawPyqEntries.length - uniqueEntries.length;
    job.filesScanned = filesScanned;
    job.filesSkipped = filesSkipped;

    if (clearExistingPyqs) {
      const del = await prisma.resource.deleteMany({
        where: { resourceType: "PYQ" },
      });
      deletedOldPyqs = del.count;
    }

    const pyqCategory = await ensurePyqCategory();

    const existingRows = await prisma.resource.findMany({
      select: { id: true, slug: true, driveFileId: true },
    });
    const existingDriveIds = new Set(
      existingRows.map((r) => r.driveFileId).filter(Boolean) as string[]
    );
    const usedSlugs = new Set(existingRows.map((r) => r.slug));

    const toInsert: Array<{
      slug: string;
      title: string;
      description: string;
      shortDescription: string;
      examCategory:
        | "SSC_CGL"
        | "SSC_CHSL"
        | "SSC_MTS"
        | "SSC_CPO"
        | "SSC_GD"
        | "UPSSSC_PET"
        | "RRB_NTPC"
        | "ALL_SSC";
      resourceType: "PYQ";
      subject: string;
      categoryId: string;
      coverAccent: string;
      storageType: "GOOGLE_DRIVE";
      protectedFileUrl: string;
      driveFileId: string;
      driveModifiedTime: Date | null;
      fileFormat: string;
      fileSizeLabel: string;
      authorSource: string;
      yearPublished: number | null;
      language: string;
      edition: string | null;
      difficulty: string;
      genreJson: string;
      subjectsJson: string;
      examRelevanceJson: string;
      tagsJson: string;
      seoMetadataJson: string;
      accessType: "AD_SUPPORTED";
      isPublished: boolean;
      isFeatured: boolean;
      isDemo: boolean;
    }> = [];

    for (const { file, folderPath } of uniqueEntries) {
      if (existingDriveIds.has(file.id)) {
        filesSkipped += 1;
        continue;
      }

      const classified = classifyPyqPdf({
        fileName: file.name,
        folderPath,
      });

      const baseSlug = toSlug(`${classified.title}-${classified.year || ""}`);
      const slug = usedSlugs.has(baseSlug)
        ? `${baseSlug.slice(0, 70)}-${file.id.slice(0, 6).toLowerCase()}`
        : baseSlug;
      usedSlugs.add(slug);

      const seoMeta = {
        title: classified.title,
        shortDescription: classified.shortDescription,
        genre: ["Previous Year Questions", classified.examLabel],
        subject: [classified.subject],
        examRelevance: [classified.examLabel],
        tags: classified.tags,
        pyqMeta: classified.pyqMeta,
      };

      toInsert.push({
        slug,
        title: classified.title,
        description: classified.description,
        shortDescription: classified.shortDescription,
        examCategory: classified.examCategory,
        resourceType: "PYQ",
        subject: classified.subject,
        categoryId: pyqCategory.id,
        coverAccent: EXAM_ACCENT_COLORS[classified.examCategory] || "#2563EB",
        storageType: "GOOGLE_DRIVE",
        protectedFileUrl: buildDriveDirectDownloadUrl(file.id),
        driveFileId: file.id,
        driveModifiedTime: file.modifiedTime ? new Date(file.modifiedTime) : null,
        fileFormat: "PDF",
        fileSizeLabel: formatByteSizeLabel(file.size),
        authorSource: `${classified.examLabel} Official Paper`,
        yearPublished: classified.year,
        language: "English",
        edition: classified.tierRoman,
        difficulty: "intermediate",
        genreJson: JSON.stringify(["Previous Year Questions", classified.examLabel]),
        subjectsJson: JSON.stringify([classified.subject]),
        examRelevanceJson: JSON.stringify([classified.examLabel]),
        tagsJson: JSON.stringify(classified.tags),
        seoMetadataJson: JSON.stringify(seoMeta),
        accessType: "AD_SUPPORTED",
        isPublished: autoPublish,
        isFeatured: false,
        isDemo: false,
      });
      importedSlugs.push(slug);
    }

    job.progressText = `Importing ${toInsert.length} unique categorized PYQs into library...`;

    const BATCH_SIZE = 50;
    for (let i = 0; i < toInsert.length; i += BATCH_SIZE) {
      const batch = toInsert.slice(i, i + BATCH_SIZE);
      try {
        const res = await prisma.resource.createMany({
          data: batch,
        });
        filesImported += res.count;
      } catch {
        // Fallback row-by-row (protects against un-migrated PG enum values like UPSSSC_PET/RRB_NTPC)
        for (const item of batch) {
          try {
            await prisma.resource.create({ data: item });
            filesImported += 1;
          } catch {
            try {
              await prisma.resource.create({
                data: { ...item, examCategory: "ALL_SSC" },
              });
              filesImported += 1;
            } catch (rowErr) {
              errors.push(
                `${item.title}: ${rowErr instanceof Error ? rowErr.message : "Insert failed"}`
              );
            }
          }
        }
      }
      job.filesImported = filesImported;
    }

    job.filesSkipped = filesSkipped;

    await prisma.driveSyncLog.create({
      data: {
        trigger,
        status: errors.length > 0 && filesImported === 0 ? "PARTIAL" : "SUCCESS",
        filesScanned,
        filesImported,
        filesUpdated,
        filesSkipped,
        errorMessage: errors.length > 0 ? errors.join(" | ").slice(0, 1000) : null,
        detailsJson: JSON.stringify({
          mode: "pyqs",
          uniquePapers: uniqueEntries.length,
          deletedOldPyqs,
          importedSlugs: importedSlugs.slice(0, 25),
        }),
      },
    });

    job.running = false;
    job.finishedAt = new Date().toISOString();
    job.currentFile = null;
    job.progressText = `PYQ sync complete: ${filesImported} unique papers imported (${filesSkipped} duplicates/existing skipped).`;
    job.errors = errors;

    return {
      status: "SUCCESS",
      filesScanned,
      filesImported,
      filesUpdated,
      filesSkipped,
      deletedOldPyqs,
      importedSlugs,
      errors,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "PYQ Drive sync failed";
    job.running = false;
    job.finishedAt = new Date().toISOString();
    job.currentFile = null;
    job.progressText = `PYQ sync failed: ${errMsg}`;
    job.errors = [errMsg, ...errors];

    await prisma.driveSyncLog
      .create({
        data: {
          trigger,
          status: "FAILED",
          filesScanned,
          filesImported,
          filesUpdated,
          filesSkipped,
          errorMessage: errMsg.slice(0, 1000),
        },
      })
      .catch(() => {});

    return {
      status: "FAILED",
      filesScanned,
      filesImported,
      filesUpdated,
      filesSkipped,
      deletedOldPyqs,
      importedSlugs,
      errors: [errMsg, ...errors],
    };
  }
}
