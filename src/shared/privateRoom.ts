/**
 * Short, human-friendly codes used to reach private rooms.
 *
 * The alphabet is Crockford base32: it avoids the characters most often
 * confused when a code is read aloud or written down. Normalization maps the
 * usual look-alikes (O → 0, I/L → 1) so a shared code still works when the
 * player types it with a different case or a confusable character.
 */
export const PRIVATE_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const PRIVATE_CODE_LENGTH = 6;

/** Reasons a private room can not be reached. Shared by the server endpoint. */
export type PrivateRoomError =
  | "invalid-code"
  | "not-found"
  | "full"
  | "in-progress";

const PRIVATE_CODE_LOOKALIKES: Record<string, string> = {
  O: "0",
  I: "1",
  L: "1",
};

/** Uppercase a code, drop separators and resolve the common look-alikes. */
export function normalizePrivateCode(value: unknown): string {
  if (typeof value !== "string") return "";

  return value
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/[OIL]/g, (character) => PRIVATE_CODE_LOOKALIKES[character]);
}

/** True when `value` is already a normalized, complete private room code. */
export function isValidPrivateCode(value: unknown): value is string {
  if (typeof value !== "string" || value.length !== PRIVATE_CODE_LENGTH) {
    return false;
  }

  for (const character of value) {
    if (!PRIVATE_CODE_ALPHABET.includes(character)) return false;
  }
  return true;
}

/** Generate a fresh code. Uniqueness is checked by the room before publishing. */
export function generatePrivateCode(random: () => number = Math.random): string {
  let code = "";
  for (let index = 0; index < PRIVATE_CODE_LENGTH; index++) {
    const pick = Math.floor(random() * PRIVATE_CODE_ALPHABET.length);
    code += PRIVATE_CODE_ALPHABET[Math.min(pick, PRIVATE_CODE_ALPHABET.length - 1)];
  }
  return code;
}

/**
 * Secret that proves a client is the room creator. It is only sent while
 * creating the room and is never replicated, so other players cannot use it.
 */
export function generateCreatorToken(): string {
  const webCrypto = globalThis.crypto;
  if (webCrypto?.randomUUID) {
    return webCrypto.randomUUID().replace(/-/g, "");
  }

  let token = "";
  for (let index = 0; index < 32; index++) {
    const pick = Math.floor(
      Math.random() * PRIVATE_CODE_ALPHABET.length,
    );
    token += PRIVATE_CODE_ALPHABET[pick];
  }
  return token;
}
