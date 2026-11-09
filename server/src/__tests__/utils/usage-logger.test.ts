import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  logToolUsage,
  categorizeError,
  extractErrorCode,
  estimateImageTokens,
  measureImages,
} from '../../utils/usage-logger.js';
import {
  GodotCommandError,
  GodotConnectionError,
  GodotTimeoutError,
} from '../../utils/errors.js';
import { ZodError } from 'zod';

const LOG_DIR = path.join(os.homedir(), '.godot-mcp');
const LOG_FILE = path.join(LOG_DIR, 'usage.log');

describe('usage-logger', () => {
  describe('categorizeError', () => {
    it('returns "connection" for GodotConnectionError', () => {
      const error = new GodotConnectionError('connection failed');
      expect(categorizeError(error)).toBe('connection');
    });

    it('returns "timeout" for GodotTimeoutError', () => {
      const error = new GodotTimeoutError('test_command', 5000);
      expect(categorizeError(error)).toBe('timeout');
    });

    it('returns "command" for GodotCommandError', () => {
      const error = new GodotCommandError('ERR_CODE', 'command failed');
      expect(categorizeError(error)).toBe('command');
    });

    it('returns "validation" for ZodError', () => {
      const error = new ZodError([]);
      expect(categorizeError(error)).toBe('validation');
    });

    it('returns "error" for generic Error', () => {
      const error = new Error('generic error');
      expect(categorizeError(error)).toBe('error');
    });

    it('returns "unknown" for non-Error values', () => {
      expect(categorizeError(null)).toBe('unknown');
      expect(categorizeError('string')).toBe('unknown');
    });
  });

  describe('extractErrorCode', () => {
    it('returns the bridge code for GodotCommandError', () => {
      expect(extractErrorCode(new GodotCommandError('NOT_RUNNING', 'no game'))).toBe('NOT_RUNNING');
    });

    it('returns undefined for other errors and non-errors', () => {
      expect(extractErrorCode(new GodotConnectionError('x'))).toBeUndefined();
      expect(extractErrorCode(new Error('x'))).toBeUndefined();
      expect(extractErrorCode(null)).toBeUndefined();
    });
  });

  describe('logToolUsage', () => {
    let originalEnv: string | undefined;
    let originalLogContent: string | undefined;

    beforeEach(() => {
      originalEnv = process.env.GODOT_MCP_USAGE_LOG;
      if (fs.existsSync(LOG_FILE)) {
        originalLogContent = fs.readFileSync(LOG_FILE, 'utf-8');
      }
    });

    afterEach(() => {
      if (originalEnv === undefined) {
        delete process.env.GODOT_MCP_USAGE_LOG;
      } else {
        process.env.GODOT_MCP_USAGE_LOG = originalEnv;
      }
      if (originalLogContent !== undefined) {
        fs.writeFileSync(LOG_FILE, originalLogContent, 'utf-8');
      }
    });

    it('does not write when disabled via env var', () => {
      process.env.GODOT_MCP_USAGE_LOG = 'false';
      const sizeBefore = fs.existsSync(LOG_FILE) ? fs.statSync(LOG_FILE).size : 0;

      logToolUsage('test_tool_disabled', {}, true, 100, 500);

      const sizeAfter = fs.existsSync(LOG_FILE) ? fs.statSync(LOG_FILE).size : 0;
      expect(sizeAfter).toBe(sizeBefore);
    });

    it('writes valid JSON entry when enabled', () => {
      process.env.GODOT_MCP_USAGE_LOG = 'true';

      logToolUsage('test_tool', { action: 'test_action' }, true, 123, 456);

      const content = fs.readFileSync(LOG_FILE, 'utf-8');
      const lines = content.trim().split('\n');
      const lastEntry = JSON.parse(lines[lines.length - 1]);

      expect(lastEntry.tool).toBe('test_tool');
      expect(lastEntry.ts).toBeDefined();
    });

    it('writes error_code alongside error_type when provided', () => {
      process.env.GODOT_MCP_USAGE_LOG = 'true';

      logToolUsage('test_tool', { action: 'digest' }, false, 5, 0, 'command', 'NOT_RUNNING');

      const content = fs.readFileSync(LOG_FILE, 'utf-8');
      const lines = content.trim().split('\n');
      const lastEntry = JSON.parse(lines[lines.length - 1]);

      expect(lastEntry.error_type).toBe('command');
      expect(lastEntry.error_code).toBe('NOT_RUNNING');
    });

    it('writes image stats when the result had images', () => {
      process.env.GODOT_MCP_USAGE_LOG = 'true';

      logToolUsage('test_tool', { action: 'screenshot_game' }, true, 5, 900, undefined, undefined, {
        count: 2,
        tokensEst: 1254,
      });

      const content = fs.readFileSync(LOG_FILE, 'utf-8');
      const lines = content.trim().split('\n');
      const lastEntry = JSON.parse(lines[lines.length - 1]);

      expect(lastEntry.image_count).toBe(2);
      expect(lastEntry.image_tokens_est).toBe(1254);
    });

    it('omits image fields for results without images', () => {
      process.env.GODOT_MCP_USAGE_LOG = 'true';

      logToolUsage('test_tool', { action: 'digest' }, true, 5, 100);

      const content = fs.readFileSync(LOG_FILE, 'utf-8');
      const lines = content.trim().split('\n');
      const lastEntry = JSON.parse(lines[lines.length - 1]);

      expect(lastEntry).not.toHaveProperty('image_count');
      expect(lastEntry).not.toHaveProperty('image_tokens_est');
    });
  });

  describe('estimateImageTokens', () => {
    it('counts 28px patches', () => {
      expect(estimateImageTokens(900, 506)).toBe(627);
      expect(estimateImageTokens(1920, 1080)).toBe(2691);
    });

    it('scales down past the long-edge limit and caps tokens', () => {
      expect(estimateImageTokens(3840, 2160)).toBe(4784);
    });
  });

  describe('measureImages', () => {
    // Minimal PNG header: signature + IHDR length/type + width/height.
    function pngBase64(width: number, height: number): string {
      const buf = Buffer.alloc(33);
      buf.writeUInt32BE(0x89504e47, 0);
      buf.writeUInt32BE(0x0d0a1a0a, 4);
      buf.writeUInt32BE(13, 8);
      buf.write('IHDR', 12, 'ascii');
      buf.writeUInt32BE(width, 16);
      buf.writeUInt32BE(height, 20);
      return buf.toString('base64');
    }

    it('returns undefined for results without images', () => {
      expect(measureImages('ok')).toBeUndefined();
      expect(measureImages({ type: 'text', text: 'hi' })).toBeUndefined();
      expect(measureImages({ text: '{}', structuredContent: {} })).toBeUndefined();
    });

    it('measures a single image block', () => {
      const result = { type: 'image', data: pngBase64(900, 506), mimeType: 'image/png' };
      expect(measureImages(result)).toEqual({ count: 1, tokensEst: 627 });
    });

    it('sums images in a multi-content result and skips text', () => {
      const result = [
        { type: 'text', text: 'summary' },
        { type: 'image', data: pngBase64(900, 506), mimeType: 'image/png' },
        { type: 'image', data: pngBase64(640, 360), mimeType: 'image/png' },
      ];
      expect(measureImages(result)).toEqual({ count: 2, tokensEst: 627 + 299 });
    });

    it('counts images it cannot size without estimating them', () => {
      const result = { type: 'image', data: Buffer.from('not a png').toString('base64'), mimeType: 'image/jpeg' };
      expect(measureImages(result)).toEqual({ count: 1, tokensEst: 0 });
    });
  });
});
