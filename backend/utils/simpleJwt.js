const crypto = require("crypto");

class JsonWebTokenError extends Error {
  constructor(message) {
    super(message);
    this.name = "JsonWebTokenError";
  }
}

class TokenExpiredError extends Error {
  constructor(message, expiredAt) {
    super(message);
    this.name = "TokenExpiredError";
    this.expiredAt = expiredAt;
  }
}

const toBase64Url = (value) => Buffer.from(value).toString("base64url");

const fromBase64Url = (value) => Buffer.from(value, "base64url").toString("utf8");

const parseExpiresIn = (expiresIn) => {
  if (expiresIn === undefined || expiresIn === null || expiresIn === "") {
    return null;
  }

  if (typeof expiresIn === "number" && Number.isFinite(expiresIn)) {
    return expiresIn;
  }

  if (typeof expiresIn !== "string") {
    throw new Error("Invalid expiresIn format");
  }

  const normalized = expiresIn.trim();

  if (/^\d+$/.test(normalized)) {
    return Number(normalized);
  }

  const match = normalized.match(/^(\d+)([smhd])$/i);
  if (!match) {
    throw new Error("Invalid expiresIn format");
  }

  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  const unitMap = {
    s: 1,
    m: 60,
    h: 60 * 60,
    d: 60 * 60 * 24,
  };

  return value * unitMap[unit];
};

const createSignature = (encodedHeader, encodedPayload, secret) => {
  return crypto
    .createHmac("sha256", secret)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest("base64url");
};

const assertSecret = (secret) => {
  if (!secret) {
    throw new Error("JWT secret is not configured");
  }
};

exports.sign = (payload, secret, options = {}) => {
  assertSecret(secret);

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("JWT payload must be an object");
  }

  const now = Math.floor(Date.now() / 1000);
  const tokenPayload = {
    ...payload,
    iat: now,
  };

  const expiresInSeconds = parseExpiresIn(options.expiresIn);
  if (expiresInSeconds !== null) {
    tokenPayload.exp = now + expiresInSeconds;
  }

  const header = {
    alg: "HS256",
    typ: "JWT",
  };

  const encodedHeader = toBase64Url(JSON.stringify(header));
  const encodedPayload = toBase64Url(JSON.stringify(tokenPayload));
  const signature = createSignature(encodedHeader, encodedPayload, secret);

  return `${encodedHeader}.${encodedPayload}.${signature}`;
};

exports.verify = (token, secret) => {
  assertSecret(secret);

  if (!token || typeof token !== "string") {
    throw new JsonWebTokenError("jwt malformed");
  }

  const segments = token.split(".");
  if (segments.length !== 3) {
    throw new JsonWebTokenError("jwt malformed");
  }

  const [encodedHeader, encodedPayload, signature] = segments;

  const expectedSignature = createSignature(encodedHeader, encodedPayload, secret);
  const actualSignatureBuffer = Buffer.from(signature);
  const expectedSignatureBuffer = Buffer.from(expectedSignature);

  if (
    actualSignatureBuffer.length !== expectedSignatureBuffer.length ||
    !crypto.timingSafeEqual(actualSignatureBuffer, expectedSignatureBuffer)
  ) {
    throw new JsonWebTokenError("invalid signature");
  }

  let payload;
  try {
    payload = JSON.parse(fromBase64Url(encodedPayload));
  } catch (error) {
    throw new JsonWebTokenError("invalid token");
  }

  if (payload.exp && payload.exp <= Math.floor(Date.now() / 1000)) {
    throw new TokenExpiredError("jwt expired", new Date(payload.exp * 1000));
  }

  return payload;
};
