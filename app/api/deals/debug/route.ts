import { NextResponse } from "next/server";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const maxDuration = 120;

async function timed<T>(name: string, fn: () => Promise<T>, ms: number) {
  const start = Date.now();
  let done = false;
  const timeout = new Promise<{ timeout: true }>((resolve) =>
    setTimeout(() => {
      done = true;
      resolve({ timeout: true });
    }, ms),
  );
  try {
    const value = await Promise.race([
      fn().then((v) => ({ value: v })),
      timeout,
    ]);
    return { name, ms: Date.now() - start, done, result: value };
  } catch (error) {
    return {
      name,
      ms: Date.now() - start,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function GET() {
  const url =
    "https://ashlandshopnkart.com/index_htm_files/Ion%20Flyer.jpg";
  let input: Buffer | null = null;
  let processed: Buffer | null = null;
  const steps: unknown[] = [];
  steps.push(
    await timed(
      "fetch",
      async () => {
        const res = await fetch(url, {
          signal: AbortSignal.timeout(20000),
          cache: "no-store",
        });
        input = Buffer.from(await res.arrayBuffer());
        return input.length;
      },
      25000,
    ),
  );
  steps.push(
    await timed(
      "sharp",
      async () => {
        const sharpModule = await import("sharp");
        const sharp = sharpModule.default;
        processed = await sharp(input as Buffer)
          .greyscale()
          .normalize()
          .png()
          .toBuffer();
        return processed.length;
      },
      25000,
    ),
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let worker: any = null;
  steps.push(
    await timed(
      "createWorker",
      async () => {
        const { createWorker } = await import("tesseract.js");
        const cachePath = path.join(os.tmpdir(), "tessdata-cache");
        try {
          fs.mkdirSync(cachePath, { recursive: true });
          fs.writeFileSync(path.join(cachePath, "probe.txt"), "ok");
          steps.push({ name: "tmpWritable", result: "ok" });
        } catch (error) {
          steps.push({
            name: "tmpWritable",
            error: error instanceof Error ? error.message : String(error),
          });
        }
        const { createRequire } = await import("node:module");
        let resolved = "err";
        try {
          resolved = createRequire(import.meta.url).resolve(
            "@tesseract.js-data/eng/package.json",
          );
        } catch (error) {
          resolved = String(error);
        }
        const langPath = path.join(
          resolved.replace(/package\.json$/, ""),
          "4.0.0_best_int",
        );
        steps.push({ name: "cwd", result: process.cwd() });
        steps.push({ name: "resolved", result: resolved });
        steps.push({
          name: "langPathExists",
          result: fs.existsSync(path.join(langPath, "eng.traineddata.gz")),
        });
        steps.push({
          name: "cwdFiles",
          result: fs.readdirSync(process.cwd()).slice(0, 20),
        });
        steps.push({
          name: "domMatrix",
          result: typeof globalThis.DOMMatrix,
        });
        const probe = await fetch(
          "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
          { signal: AbortSignal.timeout(8000) },
        ).then(
          (r) => r.status,
          (e) => String(e),
        );
        steps.push({ name: "jsdelivrProbe", result: probe });
        worker = await createWorker("eng", 1, {
          cachePath,
          langPath,
          logger: (m) => console.log("ocr-log", m.status, m.progress),
        });
        return "ready";
      },
      30000,
    ),
  );
  if (worker) {
    steps.push(
      await timed(
        "recognize",
        async () => {
          const { data } = await worker.recognize(
            processed as Buffer,
            {},
            { tsv: true },
          );
          return {
            chars: data.text.length,
            tsv: data.tsv?.length ?? 0,
          };
        },
        20000,
      ),
    );
    try {
      await worker.terminate();
    } catch {
      // ignore
    }
  }
  return NextResponse.json({ steps });
}
