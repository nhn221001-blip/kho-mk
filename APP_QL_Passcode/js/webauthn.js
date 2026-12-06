// Face ID qua passkey (WebAuthn) + phần mở rộng PRF.
// PRF cho ra một bí mật 32 byte CHỈ có được sau khi Face ID thành công;
// bí mật này dùng để mở khoá dữ liệu. Không lưu bí mật này ở đâu cả.

import { randomBytes, toB64, fromB64 } from './crypto.js';

export async function bioAvailable() {
  try {
    return !!window.PublicKeyCredential
      && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

function prfFirst(cred) {
  const r = cred.getClientExtensionResults?.()?.prf;
  return r?.results?.first ? new Uint8Array(r.results.first) : null;
}

// Bước 1: tạo passkey. Có máy trả PRF ngay, có máy cần thêm bước 2 (getPrf).
export async function registerBio() {
  const prfSalt = randomBytes(32);
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'Kho Mật Khẩu', id: location.hostname },
      user: { id: randomBytes(16), name: 'kho-mat-khau', displayName: 'Kho Mật Khẩu (Face ID)' },
      challenge: randomBytes(32),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
      timeout: 60000,
      attestation: 'none',
      extensions: { prf: { eval: { first: prfSalt } } },
    },
  });
  const ext = cred.getClientExtensionResults?.()?.prf;
  if (!ext || ext.enabled === false) {
    throw new Error('Thiết bị/trình duyệt này chưa hỗ trợ mở khoá bằng Face ID cho web app (cần iOS 18 trở lên).');
  }
  return {
    credId: toB64(new Uint8Array(cred.rawId)),
    prfSalt: toB64(prfSalt),
    prfOutput: prfFirst(cred), // có thể null → cần gọi getPrf
  };
}

export async function getPrf(credIdB64, prfSaltB64) {
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: fromB64(credIdB64) }],
      userVerification: 'required',
      timeout: 60000,
      extensions: { prf: { eval: { first: fromB64(prfSaltB64) } } },
    },
  });
  const out = prfFirst(assertion);
  if (!out) throw new Error('Face ID không trả về khoá. Hãy dùng mật khẩu chủ.');
  return out;
}
