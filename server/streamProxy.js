import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(__dirname, 'stream_cache');
fs.mkdirSync(CACHE_DIR, { recursive: true });

const jobs = new Map();
const IDLE_TTL_MS = 30 * 60 * 1000;

function isPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local')
  ) {
    return true;
  }
  if (net.isIPv4(host)) {
    const [a, b] = host.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export function validateProxyUrl(rawUrl) {
  const parsed = new URL(String(rawUrl || '').trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https stream URLs can be proxied.');
  }
  if (isPrivateHost(parsed.hostname)) {
    throw new Error('Private/local network addresses cannot be proxied.');
  }
  return parsed.toString();
}

function hashUrl(url) {
  return crypto.createHash('sha256').update(url).digest('hex').slice(0, 24);
}

function notifyJob(job) {
  for (const fn of job.listeners) {
    try {
      fn();
    } catch {
      // Ignore listener errors.
    }
  }
}

function cleanupOldCache() {
  const now = Date.now();
  for (const [key, job] of jobs.entries()) {
    if (job.status !== 'downloading' && now - job.lastAccessedAt > IDLE_TTL_MS) {
      jobs.delete(key);
      fs.promises.unlink(job.filePath).catch(() => {});
    }
  }
}

setInterval(cleanupOldCache, 5 * 60 * 1000).unref();

async function startDownloadJob(url) {
  const id = hashUrl(url);
  const existing = jobs.get(id);
  if (existing && existing.status !== 'error') {
    existing.lastAccessedAt = Date.now();
    return existing;
  }

  const filePath = path.join(CACHE_DIR, `${id}.bin`);
  const job = {
    id,
    url,
    filePath,
    contentType: 'video/mp4',
    totalBytes: 0,
    bytesDownloaded: 0,
    upstreamSupportsRanges: false,
    status: 'downloading',
    error: null,
    listeners: new Set(),
    lastAccessedAt: Date.now(),
    abortController: new AbortController()
  };

  jobs.set(id, job);

  (async () => {
    let writeStream = null;
    try {
      const response = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: job.abortController.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
        }
      });

      if (!response.ok || !response.body) {
        throw new Error(`Upstream stream returned HTTP ${response.status}`);
      }

      const rawType = response.headers.get('content-type') || '';
      if (rawType && rawType.startsWith('video/')) {
        job.contentType = rawType.split(';')[0].trim();
      } else {
        job.contentType = 'video/mp4';
      }

      const cl = Number(response.headers.get('content-length'));
      if (Number.isFinite(cl) && cl > 0) {
        job.totalBytes = cl;
      }

      const ar = (response.headers.get('accept-ranges') || '').toLowerCase();
      job.upstreamSupportsRanges = ar.includes('bytes');

      writeStream = fs.createWriteStream(filePath);
      const nodeReadable = Readable.fromWeb(response.body);

      await new Promise((resolve, reject) => {
        nodeReadable.on('data', (chunk) => {
          job.bytesDownloaded += chunk.length;
          if (!writeStream.write(chunk)) {
            nodeReadable.pause();
            writeStream.once('drain', () => nodeReadable.resume());
          }
          notifyJob(job);
        });
        nodeReadable.on('end', () => {
          if (!job.totalBytes) {
            job.totalBytes = job.bytesDownloaded;
          }
          writeStream.end(() => resolve());
        });
        nodeReadable.on('error', (err) => reject(err));
        writeStream.on('error', (err) => reject(err));
      });

      job.status = 'complete';
      notifyJob(job);
    } catch (err) {
      if (writeStream) {
        try {
          writeStream.end();
        } catch {
          // Ignore.
        }
      }
      job.status = 'error';
      job.error = err?.message || 'Failed to download stream.';
      notifyJob(job);
    }
  })();

  return job;
}

function waitForMetadataOrBytes(job, minBytes, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    if (job.status === 'error') {
      return reject(new Error(job.error || 'Upstream stream failed.'));
    }
    if (job.bytesDownloaded >= minBytes || job.status === 'complete') {
      return resolve();
    }

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      job.listeners.delete(check);
      reject(new Error('Timed out waiting for stream bytes.'));
    }, timeoutMs);

    const check = () => {
      if (settled) return;
      if (job.status === 'error') {
        settled = true;
        clearTimeout(timer);
        job.listeners.delete(check);
        reject(new Error(job.error || 'Upstream stream failed.'));
        return;
      }
      if (job.bytesDownloaded >= minBytes || job.status === 'complete') {
        settled = true;
        clearTimeout(timer);
        job.listeners.delete(check);
        resolve();
      }
    };

    job.listeners.add(check);
  });
}

function parseRangeHeader(rangeHeader, totalBytes, bytesDownloaded) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.replace('bytes=', '').split(',')[0].trim();
  const [startStr, endStr] = spec.split('-');
  const start = startStr ? Number(startStr) : 0;
  if (!Number.isFinite(start) || start < 0) return null;

  let end;
  if (endStr) {
    end = Number(endStr);
  } else if (totalBytes > 0) {
    end = totalBytes - 1;
  } else {
    end = Math.max(start, bytesDownloaded - 1);
  }
  if (!Number.isFinite(end) || end < start) return null;
  return { start, end };
}

export async function handleStreamProxyStatus(req, res) {
  try {
    const url = validateProxyUrl(req.query.url);
    const id = hashUrl(url);
    const job = jobs.get(id);
    if (!job) {
      return res.json({ status: 'idle', bytesDownloaded: 0, totalBytes: 0, percent: 0 });
    }
    const total = job.totalBytes || 0;
    const percent = total > 0 ? Math.min(100, Math.round((job.bytesDownloaded / total) * 100)) : 0;
    return res.json({
      status: job.status,
      bytesDownloaded: job.bytesDownloaded,
      totalBytes: total,
      percent,
      upstreamSupportsRanges: job.upstreamSupportsRanges,
      error: job.error
    });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
}

export async function handleStreamProxy(req, res) {
  let url;
  try {
    url = validateProxyUrl(req.query.url);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  let job;
  try {
    job = await startDownloadJob(url);
    await waitForMetadataOrBytes(job, 1, 15000);
  } catch (err) {
    return res.status(502).json({ error: err.message || 'Unable to connect to stream host.' });
  }

  job.lastAccessedAt = Date.now();
  const rangeHeader = req.headers.range;
  const parsedRange = parseRangeHeader(rangeHeader, job.totalBytes, job.bytesDownloaded);

  // If upstream natively supports HTTP Range and client seeks far ahead of sequential cache,
  // stream that exact byte range directly from upstream so seeking is instantaneous.
  if (
    parsedRange &&
    job.upstreamSupportsRanges &&
    parsedRange.start > job.bytesDownloaded + 512 * 1024
  ) {
    try {
      const upstreamRangeRes = await fetch(url, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        redirect: 'follow',
        headers: {
          Range: rangeHeader,
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
        }
      });
      if (upstreamRangeRes.status === 206 && upstreamRangeRes.body) {
        res.status(206);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Type', job.contentType);
        const cr = upstreamRangeRes.headers.get('content-range');
        const cl = upstreamRangeRes.headers.get('content-length');
        if (cr) res.setHeader('Content-Range', cr);
        if (cl) res.setHeader('Content-Length', cl);
        res.setHeader('Cache-Control', 'no-store');
        if (req.method === 'HEAD') return res.end();
        const stream = Readable.fromWeb(upstreamRangeRes.body);
        req.on('close', () => stream.destroy());
        stream.pipe(res);
        return;
      }
    } catch {
      // Fall through to progressive cache handling.
    }
  }

  if (parsedRange && parsedRange.start > job.bytesDownloaded + 1024 * 1024 && job.status === 'downloading') {
    // Requested byte range is far ahead of what has cached so far.
    // Wait up to 8s in case it arrives quickly; otherwise return 416 so the client can clamp to buffered edge.
    try {
      await waitForMetadataOrBytes(job, parsedRange.start + 1, 8000);
    } catch {
      if (job.totalBytes > 0) {
        res.setHeader('Content-Range', `bytes */${job.totalBytes}`);
      }
      return res.status(416).end();
    }
  } else if (parsedRange && parsedRange.start >= job.bytesDownloaded && job.status === 'downloading') {
    try {
      await waitForMetadataOrBytes(job, parsedRange.start + 1, 15000);
    } catch {
      return res.status(504).end();
    }
  }

  const start = parsedRange ? parsedRange.start : 0;
  const knownTotal = job.totalBytes || (job.status === 'complete' ? job.bytesDownloaded : 0);
  const end = parsedRange && knownTotal > 0 ? Math.min(parsedRange.end, knownTotal - 1) : knownTotal > 0 ? knownTotal - 1 : null;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', job.contentType);
  res.setHeader('Cache-Control', 'no-store');

  if (parsedRange && knownTotal > 0 && end !== null) {
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${knownTotal}`);
    res.setHeader('Content-Length', String(end - start + 1));
  } else if (knownTotal > 0) {
    res.status(200);
    res.setHeader('Content-Length', String(knownTotal));
  } else {
    res.status(200);
  }

  if (req.method === 'HEAD') {
    return res.end();
  }

  let closed = false;
  let fileHandle = null;
  let wakeListener = null;

  req.on('close', () => {
    closed = true;
    if (wakeListener) job.listeners.delete(wakeListener);
    if (fileHandle) fileHandle.close().catch(() => {});
  });

  try {
    fileHandle = await fs.promises.open(job.filePath, 'r');
    let pos = start;
    const chunkBuf = Buffer.alloc(64 * 1024);

    while (!closed) {
      job.lastAccessedAt = Date.now();
      const targetLimit = end !== null ? Math.min(end + 1, job.bytesDownloaded) : job.bytesDownloaded;

      if (pos < targetLimit) {
        const toRead = Math.min(chunkBuf.length, targetLimit - pos);
        const { bytesRead } = await fileHandle.read(chunkBuf, 0, toRead, pos);
        if (bytesRead > 0) {
          pos += bytesRead;
          const ok = res.write(chunkBuf.subarray(0, bytesRead));
          if (!ok && !closed) {
            await new Promise((resolve) => res.once('drain', resolve));
          }
          continue;
        }
      }

      if (end !== null && pos > end) {
        break;
      }
      if (job.status === 'complete' && pos >= job.bytesDownloaded) {
        break;
      }
      if (job.status === 'error') {
        break;
      }

      await new Promise((resolve) => {
        wakeListener = () => {
          job.listeners.delete(wakeListener);
          resolve();
        };
        job.listeners.add(wakeListener);
      });
    }
  } catch {
    // Client aborted or read ended.
  } finally {
    if (wakeListener) job.listeners.delete(wakeListener);
    if (fileHandle) await fileHandle.close().catch(() => {});
    if (!res.writableEnded) res.end();
  }
}
