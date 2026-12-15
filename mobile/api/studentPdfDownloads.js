
const validId = (value) =>
  typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);

const activeDownloads = new Set();

export function isPdfMaterial(material) {
  return validId(material?.id) &&
    material.fileType?.toLowerCase() === "pdf";
}

export function isDownloadableMaterial(material) {
  return validId(material?.id) &&
    typeof material?.fileType === "string" &&
    ["pdf", "image", "document"].includes(
      material.fileType.toLowerCase()
    );
}

function getExtension(material) {
  const name = material.originalName || "";
  const match = name.match(/\.([a-z0-9]{1,8})$/i);

  if (match) return match[0].toLowerCase();

  const mimeExtensions = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "application/msword": ".doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "application/vnd.ms-powerpoint": ".ppt",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
    "text/plain": ".txt",
  };

  return mimeExtensions[material.mimeType] || ".file";
}

function getStoredFile(studentId, classId, material) {
  const fs = require("expo-file-system");

  const directory = new fs.Directory(
    fs.Paths.document,
    "edutrack-materials",
    studentId,
    classId
  );

  const file = new fs.File(
    directory,
    `${material.id}${getExtension(material)}`
  );

  return { fs, directory, file };
}

function isValidFile(file, expectedSize) {
  if (!file.exists || file.size == null || file.size <= 0) {
    return false;
  }

  return expectedSize == null || file.size === expectedSize;
}

export function getDownloadedPdfIds(studentId, classId, materials) {
  if (
    !validId(studentId) ||
    !validId(classId) ||
    !Array.isArray(materials)
  ) return [];

  return materials
    .filter(isDownloadableMaterial)
    .filter((material) => {
      try {
        const { file } = getStoredFile(studentId, classId, material);

        return !activeDownloads.has(file.uri) &&
          isValidFile(file, material.size);
      } catch {
        return false;
      }
    })
    .map((material) => material.id);
}

export async function downloadStudentPdf({
  apiUrl,
  studentId,
  classId,
  material,
  readToken,
  signal,
}) {
  if (
    !apiUrl ||
    !validId(studentId) ||
    !validId(classId) ||
    !isDownloadableMaterial(material)
  ) {
    throw new Error("Invalid material download request");
  }

  const { fs, directory, file } = getStoredFile(
    studentId,
    classId,
    material
  );

  const key = file.uri;

  if (activeDownloads.has(key)) {
    throw new Error("Download already in progress");
  }

  const temporary = new fs.File(
    directory,
    `${material.id}.part`
  );

  const temporaryUri = temporary.uri;

  const checkCancellation = () => {
    if (signal?.aborted) {
      throw new Error("Download cancelled");
    }
  };

  activeDownloads.add(key);

  try {
    checkCancellation();

    const token = await readToken();

    checkCancellation();

    if (
      typeof token !== "string" ||
      !token.trim() ||
      /\s/.test(token)
    ) {
      throw new Error("Student session unavailable");
    }

    if (isValidFile(file, material.size)) return;

    await directory.create({
      intermediates: true,
      idempotent: true,
    });

    checkCancellation();

    const url =
      `${apiUrl.replace(/\/+$/, "")}/api/materials/${material.id}/download`;

    const downloaded = await fs.File.downloadFileAsync(
      url,
      temporary,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        idempotent: true,
        signal,
      }
    );

    checkCancellation();

    if (!isValidFile(downloaded, material.size)) {
      throw new Error("Invalid file received from server");
    }

    if (file.exists) {
      await file.delete();
    }

    checkCancellation();

    await downloaded.move(file);

    checkCancellation();

  } finally {
    try {
      const incomplete = new fs.File(temporaryUri);

      if (incomplete.exists) {
        await incomplete.delete();
      }
    } finally {
      activeDownloads.delete(key);
    }
  }
}
export async function viewSavedPdf({
  studentId,
  classId,
  material,
}) {
  if (
    !validId(studentId) ||
    !validId(classId) ||
    !isDownloadableMaterial(material)
  ) {
    throw new Error("Invalid material open request");
  }

  const { file } = getStoredFile(
    studentId,
    classId,
    material
  );

  if (
    activeDownloads.has(file.uri) ||
    !isValidFile(file, material.size)
  ) {
    throw new Error("File is not saved on this device");
  }

  if (material.fileType.toLowerCase() === "pdf") {
    await file.preview({
      mimeType: "application/pdf",
      title: material.title,
    });

    return null;
  }

  if (material.fileType.toLowerCase() === "image") {
    return file.uri;
  }

  throw new Error("Preview is not supported for this file type");
}
