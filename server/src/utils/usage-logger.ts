import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { getServerVersion } from '../version.js';

const DEFAULT_MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
const LOG_DIR = path.join(os.homedir(), '.godot-mcp');
const LOG_FILE = path.join(LOG_DIR, 'usage.log');

interface UsageEntry {
  ts: string;
  mcp_version: string;
  tool: string;
  action?: string;
  success: boolean;
  duration_ms: number;
  response_bytes: number;
  error_type?: string;
  error_code?: string;
  image_count?: number;
  image_tokens_est?: number;
}

export interface ImageStats {
  count: number;
  tokensEst: number;
}

function isEnabled(): boolean {
  const envValue = process.env.GODOT_MCP_USAGE_LOG;
  if (envValue === undefined) return true; // default on
  return envValue === '1' || envValue.toLowerCase() === 'true';
}

function getMaxSizeBytes(): number {
  const envValue = process.env.GODOT_MCP_USAGE_LOG_MAX_SIZE;
  if (!envValue) return DEFAULT_MAX_SIZE_BYTES;
  const parsed = parseInt(envValue, 10);
  return isNaN(parsed) ? DEFAULT_MAX_SIZE_BYTES : parsed;
}

function ensureLogDir(): void {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

function rotateIfNeeded(): void {
  if (!fs.existsSync(LOG_FILE)) return;

  const stats = fs.statSync(LOG_FILE);
  if (stats.size < getMaxSizeBytes()) return;

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const rotatedPath = path.join(LOG_DIR, `usage-${timestamp}.log`);
  fs.renameSync(LOG_FILE, rotatedPath);
}

function writeEntry(entry: UsageEntry): void {
  try {
    ensureLogDir();
    rotateIfNeeded();
    const line = JSON.stringify(entry) + '\n';
    fs.appendFileSync(LOG_FILE, line, 'utf-8');
  } catch {
    // Silently fail - usage logging should never break the tool
  }
}

export function logToolUsage(
  tool: string,
  args: Record<string, unknown>,
  success: boolean,
  durationMs: number,
  responseBytes: number,
  errorType?: string,
  errorCode?: string,
  images?: ImageStats
): void {
  if (!isEnabled()) return;

  const entry: UsageEntry = {
    ts: new Date().toISOString(),
    mcp_version: getServerVersion(),
    tool,
    success,
    duration_ms: Math.round(durationMs),
    response_bytes: responseBytes,
  };

  if (typeof args.action === 'string') {
    entry.action = args.action;
  }

  if (errorType) {
    entry.error_type = errorType;
  }

  if (errorCode) {
    entry.error_code = errorCode;
  }

  if (images && images.count > 0) {
    entry.image_count = images.count;
    entry.image_tokens_est = images.tokensEst;
  }

  writeEntry(entry);
}

// Claude's published vision cost model (4.7+ models): one token per 28x28
// patch, with images scaled down to fit a 2576px long edge and 4784 tokens.
// Other clients' models will differ; this is a rough guide to context cost.
const PATCH_PX = 28;
const MAX_LONG_EDGE_PX = 2576;
const MAX_IMAGE_TOKENS = 4784;

export function estimateImageTokens(width: number, height: number): number {
  const scale = Math.min(1, MAX_LONG_EDGE_PX / Math.max(width, height));
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  return Math.min(Math.ceil(w / PATCH_PX) * Math.ceil(h / PATCH_PX), MAX_IMAGE_TOKENS);
}

// Width and height from a base64 PNG's IHDR chunk, without decoding the image.
function pngDimensions(base64: string): { width: number; height: number } | undefined {
  const header = Buffer.from(base64.slice(0, 44), 'base64');
  if (header.length < 24 || header.readUInt32BE(0) !== 0x89504e47) return undefined;
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

/**
 * Count the image blocks in a tool result and estimate their context cost.
 * Returns undefined when the result has no images.
 */
export function measureImages(result: unknown): ImageStats | undefined {
  const blocks = Array.isArray(result) ? result : [result];
  let count = 0;
  let tokensEst = 0;
  for (const block of blocks) {
    if (typeof block !== 'object' || block === null) continue;
    const { type, data } = block as { type?: unknown; data?: unknown };
    if (type !== 'image' || typeof data !== 'string') continue;
    count++;
    const dims = pngDimensions(data);
    if (dims) tokensEst += estimateImageTokens(dims.width, dims.height);
  }
  return count > 0 ? { count, tokensEst } : undefined;
}

function isZodError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return 'issues' in err && Array.isArray((err as { issues: unknown }).issues);
}

export function categorizeError(error: unknown): string {
  if (!error) return 'unknown';

  if (isZodError(error)) return 'validation';

  if (error instanceof Error) {
    const name = error.name;
    if (name === 'GodotConnectionError') return 'connection';
    if (name === 'GodotTimeoutError') return 'timeout';
    if (name === 'GodotCommandError') return 'command';
    return 'error';
  }

  return 'unknown';
}

/**
 * Extract the bridge error code (e.g. NOT_RUNNING, INVALID_PARAMS) from a
 * GodotCommandError so the usage log can tell "called at the wrong time"
 * apart from "the tool is broken". Returns undefined for other errors.
 */
export function extractErrorCode(error: unknown): string | undefined {
  if (!(error instanceof Error) || error.name !== 'GodotCommandError') return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code.length > 0 ? code : undefined;
}
