// Minimal multipart/form-data reader for one-file uploads (weights CSV, POS product files,
// brand images). No multipart library is in the approved stack, and these uploads are small
// (size-limited by the route's body limit), so the whole body is parsed in memory.
export interface UploadedFile {
  field: string;
  filename: string | null;
  contentType: string | null;
  data: Buffer;
}

export class MultipartError extends Error {
  override name = 'MultipartError';
}

export function boundaryOf(contentType: string | undefined): string {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType ?? '');
  const boundary = match?.[1] ?? match?.[2];
  if (!contentType?.toLowerCase().startsWith('multipart/form-data') || boundary === undefined)
    throw new MultipartError('not multipart/form-data with a boundary');
  if (boundary.length > 70) throw new MultipartError('boundary too long');
  return boundary;
}

/** Every part that carries a body, in order. */
export function parseMultipart(body: Buffer, boundary: string): UploadedFile[] {
  const delimiter = Buffer.from(`--${boundary}`);
  const parts: UploadedFile[] = [];
  let start = body.indexOf(delimiter);
  if (start < 0) throw new MultipartError('no boundary in body');
  for (;;) {
    start += delimiter.length;
    if (body.subarray(start, start + 2).toString() === '--') break; // closing delimiter
    // Skip the CRLF after the delimiter.
    if (body.subarray(start, start + 2).toString() === '\r\n') start += 2;
    const next = body.indexOf(delimiter, start);
    if (next < 0) throw new MultipartError('unterminated part');
    const part = body.subarray(start, next - 2); // drop the CRLF before the next delimiter
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd < 0) throw new MultipartError('part without headers');
    const headers = part.subarray(0, headerEnd).toString('utf8');
    const disposition = /content-disposition:\s*form-data;([^\r\n]*)/i.exec(headers)?.[1] ?? '';
    const field = /\bname="([^"]*)"/i.exec(disposition)?.[1];
    if (field === undefined) throw new MultipartError('part without a name');
    parts.push({
      field,
      filename: /\bfilename="([^"]*)"/i.exec(disposition)?.[1] ?? null,
      contentType: /content-type:\s*([^\r\n]+)/i.exec(headers)?.[1]?.trim() ?? null,
      data: part.subarray(headerEnd + 4),
    });
    start = next;
  }
  return parts;
}

/** The single file in `field`, or an error the route turns into SYS-400. */
export function singleFile(
  contentType: string | undefined,
  body: Buffer,
  field = 'file',
): UploadedFile {
  const parts = parseMultipart(body, boundaryOf(contentType)).filter((p) => p.field === field);
  const [file] = parts;
  if (!file || parts.length > 1) throw new MultipartError(`expected exactly one "${field}" part`);
  return file;
}
