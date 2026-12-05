import type { PDFDocumentLoadingTask, PDFWorker } from "pdfjs-dist";

type PdfJs = typeof import("pdfjs-dist");

/**
 * Open a PDF from a signed Storage URL so the first page can render
 * before the whole file has arrived.
 *
 * Supabase Storage answers Range requests (206) but does not expose
 * Accept-Ranges or Content-Range to cross-origin scripts, so pdf.js's
 * own URL loader decides ranges are unsupported and waits for the full
 * download. Instead, one plain GET streams the file into pdf.js as it
 * arrives (Content-Length is exposed), and any part pdf.js needs sooner,
 * such as the cross-reference table at the end of the file, is fetched
 * with its own Range request. The total bytes downloaded stay the same,
 * apart from those few ranges.
 */
export async function openPdfStream(
  pdfjs: PdfJs,
  url: string,
  worker?: PDFWorker
): Promise<PDFDocumentLoadingTask> {
  const ctrl = new AbortController();
  const res = await fetch(url, { signal: ctrl.signal });
  if (!res.ok) throw new Error(`PDF download failed (${res.status}).`);
  const length = Number(res.headers.get("content-length") ?? 0);

  // No length or no streaming body: fall back to the whole file.
  if (!length || !res.body) {
    const buf = await res.arrayBuffer();
    return pdfjs.getDocument({ data: new Uint8Array(buf), worker });
  }

  class StorageRangeTransport extends pdfjs.PDFDataRangeTransport {
    requestDataRange(begin: number, end: number) {
      fetch(url, {
        headers: { Range: `bytes=${begin}-${end - 1}` },
        signal: ctrl.signal,
      })
        .then(async (r) => {
          const buf = new Uint8Array(await r.arrayBuffer());
          // A server that ignores Range sends the whole file.
          const chunk = r.status === 206 ? buf : buf.slice(begin, end);
          this.onDataRange(begin, chunk);
        })
        .catch(() => {
          // The streamed download below still delivers these bytes.
        });
    }
    abort() {
      ctrl.abort();
    }
  }

  const transport = new StorageRangeTransport(length, null, false);
  const reader = res.body.getReader();
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) transport.onDataProgressiveRead(value);
      }
      transport.onDataProgressiveDone();
    } catch {
      // Aborted when the reader moves to another paper.
    }
  })();

  return pdfjs.getDocument({ range: transport, rangeChunkSize: 65536, worker });
}
