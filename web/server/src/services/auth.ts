import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { HubDatabase } from '../db/database.js';

export class HubAuth {
  public readonly bootstrapKey: string;
  public readonly sessionToken: string;
  public readonly csrfToken: string;
  public port: number;
  private locked = false;

  constructor(
    private readonly db: HubDatabase,
    port: number,
    bootstrapKey?: string
  ) {
    this.port = port;
    this.bootstrapKey = bootstrapKey && bootstrapKey.length >= 16 ? bootstrapKey : crypto.randomBytes(24).toString('base64url');
    this.sessionToken = crypto.randomBytes(24).toString('base64url');
    this.csrfToken = crypto.randomBytes(24).toString('base64url');
  }

  public setPort(port: number): void {
    this.port = port;
  }

  public get cookieName(): string {
    return `cell_hub_${this.port}`;
  }

  public get allowedHosts(): Set<string> {
    return new Set([`127.0.0.1:${this.port}`, `localhost:${this.port}`]);
  }

  public get allowedOrigins(): Set<string> {
    return new Set([
      `http://127.0.0.1:${this.port}`,
      `http://localhost:${this.port}`,
      'http://127.0.0.1:5175',
      'http://localhost:5175',
    ]);
  }

  public get bootstrapUrl(): string {
    return `http://127.0.0.1:${this.port}/?k=${this.bootstrapKey}`;
  }

  public isHostAllowed(hostHeader: string | undefined): boolean {
    if (!hostHeader) return false;
    const h = hostHeader.trim().toLowerCase();
    return this.allowedHosts.has(h) || h === '127.0.0.1:5175' || h === 'localhost:5175';
  }

  public isOriginAllowed(origin: string | undefined, secFetchSite: string | undefined): boolean {
    if (origin && !this.allowedOrigins.has(origin.trim().toLowerCase())) {
      return false;
    }
    if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'same-site' && secFetchSite !== 'none') {
      return false;
    }
    return true;
  }

  public verifyBootstrapKey(candidate: string): boolean {
    return timingSafeEqualStr(candidate, this.bootstrapKey);
  }

  public isSignedIn(req: IncomingMessage): boolean {
    const cookieHeader = req.headers.cookie ?? '';
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx < 0) continue;
      const name = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      if (name === this.cookieName && timingSafeEqualStr(val, this.sessionToken)) {
        return true;
      }
    }
    return false;
  }

  public verifyCsrf(headerVal: string | undefined): boolean {
    if (!headerVal) return false;
    return timingSafeEqualStr(headerVal.trim(), this.csrfToken);
  }

  public hasPin(): boolean {
    return Boolean(this.db.getSetting('pin_hash') && this.db.getSetting('pin_salt'));
  }

  public isLocked(): boolean {
    return this.locked && this.hasPin();
  }

  public setPin(pin: string): void {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(pin, salt, 32).toString('hex');
    this.db.setSetting('pin_salt', salt);
    this.db.setSetting('pin_hash', hash);
    this.locked = false;
  }

  public clearPin(): void {
    this.db.deleteSetting('pin_salt');
    this.db.deleteSetting('pin_hash');
    this.locked = false;
  }

  public lock(): void {
    if (this.hasPin()) {
      this.locked = true;
    }
  }

  public unlock(pin: string): boolean {
    const salt = this.db.getSetting('pin_salt');
    const storedHash = this.db.getSetting('pin_hash');
    if (!salt || !storedHash) {
      this.locked = false;
      return true;
    }
    const candidate = crypto.scryptSync(pin, salt, 32).toString('hex');
    if (timingSafeEqualStr(candidate, storedHash)) {
      this.locked = false;
      return true;
    }
    return false;
  }
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}
