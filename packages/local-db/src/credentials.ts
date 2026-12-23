import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * OS-backed encryption adapter interface.
 * In Electron on Windows, pass electron.safeStorage (uses Windows DPAPI natively).
 */
export interface SecretCipher {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

/**
 * Runtime-generated local AES-256-GCM cipher fallback for headless tests/CLI.
 * Never uses .env, never stores plaintext keys, and never writes to localStorage.
 */
export function createLocalKeyFileCipher(keyFilePath: string): SecretCipher {
  const ensureKey = (): Buffer => {
    if (fs.existsSync(keyFilePath)) {
      const hex = fs.readFileSync(keyFilePath, 'utf8').trim();
      if (/^[0-9a-fA-F]{64}$/.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
    const key = crypto.randomBytes(32);
    fs.mkdirSync(path.dirname(keyFilePath), { recursive: true });
    fs.writeFileSync(keyFilePath, key.toString('hex'), { mode: 0o600 });
    return key;
  };

  return {
    isEncryptionAvailable: () => true,
    encryptString(plainText: string): Buffer {
      const key = ensureKey();
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, encrypted]);
    },
    decryptString(blob: Buffer): string {
      const key = ensureKey();
      const iv = blob.subarray(0, 12);
      const tag = blob.subarray(12, 28);
      const data = blob.subarray(28);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    },
  };
}

/**
 * Secure credential vault storing encrypted API keys outside SQLite.
 * Keys are stored as base64-encoded OS-encrypted (DPAPI) blobs in a dedicated vault file.
 * Decrypted keys are NEVER returned to the renderer process.
 */
export class CredentialStore {
  private readonly vaultPath: string;
  private readonly cipher: SecretCipher;

  constructor(dataDir: string, cipher?: SecretCipher) {
    this.vaultPath = path.join(dataDir, 'credentials.vault');
    this.cipher = cipher ?? createLocalKeyFileCipher(path.join(dataDir, '.vault.key'));
  }

  private readVault(): Record<string, string> {
    if (!fs.existsSync(this.vaultPath)) return {};
    try {
      const raw = fs.readFileSync(this.vaultPath, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  private writeVault(data: Record<string, string>): void {
    fs.mkdirSync(path.dirname(this.vaultPath), { recursive: true });
    fs.writeFileSync(this.vaultPath, JSON.stringify(data, null, 2), { mode: 0o600 });
  }

  setSecret(ref: string, plainText: string): void {
    if (!this.cipher.isEncryptionAvailable()) {
      throw new Error('OS credential encryption is not available on this system.');
    }
    const vault = this.readVault();
    const encrypted = this.cipher.encryptString(plainText);
    vault[ref] = encrypted.toString('base64');
    this.writeVault(vault);
  }

  getSecret(ref: string): string | null {
    const vault = this.readVault();
    const b64 = vault[ref];
    if (!b64) return null;
    if (!this.cipher.isEncryptionAvailable()) {
      throw new Error('OS credential encryption is not available on this system.');
    }
    return this.cipher.decryptString(Buffer.from(b64, 'base64'));
  }

  hasSecret(ref: string): boolean {
    const vault = this.readVault();
    return Boolean(vault[ref]);
  }

  deleteSecret(ref: string): void {
    const vault = this.readVault();
    if (ref in vault) {
      delete vault[ref];
      this.writeVault(vault);
    }
  }
}
