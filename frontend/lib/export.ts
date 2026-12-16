import { ApiError, apiDownload } from "./api";

export type ExportRequest = {
  password: string;
  code?: string;
};

export type AccountExportFile = {
  blob: Blob;
  filename: string;
};

const FALLBACK_FILENAME = "hopsnop-export.zip";

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];

async function isZip(blob: Blob): Promise<boolean> {
  const start = new Uint8Array(await blob.slice(0, ZIP_SIGNATURE.length).arrayBuffer());
  return ZIP_SIGNATURE.every((byte, index) => start[index] === byte);
}

export async function downloadAccountExport(
  password: string,
  code?: string,
): Promise<AccountExportFile> {
  const { blob, filename } = await apiDownload("/users/me/export", {
    method: "POST",
    body: { password, ...(code === undefined ? {} : { code }) } satisfies ExportRequest,
  });

  if (!(await isZip(blob))) {
    throw new ApiError("server", null, "The server sent an unexpected export.");
  }
  // Never a name that would save it as another type.
  const name = filename && /\.zip$/i.test(filename) ? filename : FALLBACK_FILENAME;
  return { blob, filename: name };
}
