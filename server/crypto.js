/**
 * AES-256-GCM payload encryption and decryption for LoRaWAN telemetry.
 * Key is loaded from LORA_MASTER_KEY in .env (64 hex chars = 32 bytes).
 */

import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

export function getMasterKeyBuffer(hexKey = process.env.LORA_MASTER_KEY) {
  if (!hexKey || !/^[0-9a-fA-F]{64}$/.test(hexKey)) {
    throw new Error('LORA_MASTER_KEY must be a 64-character hex string (32 bytes)');
  }
  return Buffer.from(hexKey, 'hex');
}

/**
 * Encrypt a JSON-serializable telemetry payload with AES-256-GCM.
 * @param {object} payload
 * @param {Buffer} [keyBuf]
 * @returns {{ ciphertext: string, iv: string, authTag: string }} base64 encoded fields
 */
export function encryptPayload(payload, keyBuf = getMasterKeyBuffer()) {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, keyBuf, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

/**
 * Decrypt an AES-256-GCM encrypted payload. Throws on tampering or wrong key.
 * @param {{ ciphertext: string, iv: string, authTag: string }} envelope
 * @param {Buffer} [keyBuf]
 * @returns {object}
 */
export function decryptPayload({ ciphertext, iv, authTag }, keyBuf = getMasterKeyBuffer()) {
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    keyBuf,
    Buffer.from(iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(authTag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8'));
}
