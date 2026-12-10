"""Decrypt connection secrets written by the DataIntel API.

The API stores a source password as ``{"iv": "<hex>", "content": "<hex>"}``,
produced by Node's ``createCipheriv('aes-256-ctr', PASSWORD_ENCRYPTION_KEY, iv)``.
The key is used as raw bytes — Node coerces the string with the default utf-8
encoding, and there is no KDF — so the same 32-character string has to be
present in this service's environment for anything to decrypt.

AES-CTR is implemented here rather than pulled in with a dependency: it is
AES-ECB over a counter block XORed with the ciphertext, and the AES block cipher
is ~80 lines. That keeps the engine's install free of a native crypto build,
which matters because this image is deployed alongside a Node service that
already carries one.

Decryption never raises past this module's own error: a password that will not
decrypt is a misconfigured key, and the caller has to report that as a source
that cannot be reached rather than as a crash.
"""

from __future__ import annotations

import json
from typing import Any

from src.common.exception.errors import CryptoError

# --------------------------------------------------------------------------- #
# AES block cipher (encryption direction only — CTR mode never decrypts a block)
# --------------------------------------------------------------------------- #
_SBOX = bytes.fromhex(
    "637c777bf26b6fc53001672bfed7ab76"
    "ca82c97dfa5947f0add4a2af9ca472c0"
    "b7fd9326363ff7cc34a5e5f171d83115"
    "04c723c31896059a071280e2eb27b275"
    "09832c1a1b6e5aa0523bd6b329e32f84"
    "53d100ed20fcb15b6acbbe394a4c58cf"
    "d0efaafb434d338545f9027f503c9fa8"
    "51a3408f929d38f5bcb6da2110fff3d2"
    "cd0c13ec5f974417c4a77e3d645d1973"
    "60814fdc222a908846eeb814de5e0bdb"
    "e0323a0a4906245cc2d3ac629195e479"
    "e7c8376d8dd54ea96c56f4ea657aae08"
    "ba78252e1ca6b4c6e8dd741f4bbd8b8a"
    "703eb5664803f60e613557b986c11d9e"
    "e1f8981169d98e949b1e87e9ce5528df"
    "8ca1890dbfe6426841992d0fb054bb16"
)

_RCON = (0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1B, 0x36, 0x6C, 0xD8, 0xAB, 0x4D)


def _xtime(value: int) -> int:
    value <<= 1
    return (value ^ 0x1B) & 0xFF if value & 0x100 else value


def _expand_key(key: bytes) -> list[list[int]]:
    """AES-256 key schedule: 60 words → 15 round keys of 16 bytes."""
    words = [list(key[i : i + 4]) for i in range(0, 32, 4)]
    for i in range(8, 60):
        temp = list(words[i - 1])
        if i % 8 == 0:
            temp = temp[1:] + temp[:1]
            temp = [_SBOX[b] for b in temp]
            temp[0] ^= _RCON[i // 8 - 1]
        elif i % 8 == 4:
            temp = [_SBOX[b] for b in temp]
        words.append([a ^ b for a, b in zip(words[i - 8], temp, strict=True)])
    return [
        [byte for word in words[r * 4 : r * 4 + 4] for byte in word] for r in range(15)
    ]


def _encrypt_block(block: bytes, round_keys: list[list[int]]) -> bytes:
    state = [b ^ k for b, k in zip(block, round_keys[0], strict=True)]
    for rnd in range(1, 15):
        state = [_SBOX[b] for b in state]
        # ShiftRows, on a column-major state.
        state = [
            state[0], state[5], state[10], state[15],
            state[4], state[9], state[14], state[3],
            state[8], state[13], state[2], state[7],
            state[12], state[1], state[6], state[11],
        ]  # fmt: skip
        if rnd != 14:
            mixed: list[int] = []
            for c in range(4):
                a = state[c * 4 : c * 4 + 4]
                t = a[0] ^ a[1] ^ a[2] ^ a[3]
                mixed.extend(
                    [
                        a[0] ^ t ^ _xtime(a[0] ^ a[1]),
                        a[1] ^ t ^ _xtime(a[1] ^ a[2]),
                        a[2] ^ t ^ _xtime(a[2] ^ a[3]),
                        a[3] ^ t ^ _xtime(a[3] ^ a[0]),
                    ]
                )
            state = mixed
        state = [b ^ k for b, k in zip(state, round_keys[rnd], strict=True)]
    return bytes(state)


#: Bytes an aes-256 key must have. Not a preference — the key is used as raw key
#: material with no KDF, so a different length is a different (impossible) cipher.
KEY_BYTES = 32


def key_problem(key: str) -> str | None:
    """Why this key could never decrypt anything, or None if it could.

    Separated from `aes_256_ctr` so a caller can ask the question *before* a
    customer's password depends on the answer. A key of the wrong length is not a
    degradation to be reported per source — it is a value that cannot work for any
    source, and the only useful moment to say so is startup.

    An **empty** key is not a problem here. A deployment whose sources are all
    Elasticsearch never reaches the cipher at all, and a password stored before
    encryption existed is returned verbatim; both are legitimate without a key.
    `decrypt_secret` is what knows whether a key was actually needed.
    """
    if not key:
        return None
    length = len(key.encode("utf-8"))
    if length != KEY_BYTES:
        return (
            f"PASSWORD_ENCRYPTION_KEY must be {KEY_BYTES} bytes for aes-256-ctr, got {length}. "
            "It is used as raw key material, so the value must be exactly that long — and it must "
            "match the API's PASSWORD_ENCRYPTION_KEY byte for byte, or nothing it encrypted will "
            "decrypt here."
        )
    return None


def aes_256_ctr(key: bytes, iv: bytes, data: bytes) -> bytes:
    """AES-256-CTR. Symmetric: the same call encrypts and decrypts.

    The counter is the 16-byte IV read as a big-endian integer and incremented
    per block, which is what Node's `crypto` does for `aes-256-ctr`.
    """
    if len(key) != KEY_BYTES:
        raise CryptoError(
            "BAD_KEY_LENGTH",
            f"PASSWORD_ENCRYPTION_KEY must be {KEY_BYTES} bytes for aes-256-ctr, got {len(key)}",
        )
    if len(iv) != 16:
        raise CryptoError("BAD_IV_LENGTH", f"initialisation vector must be 16 bytes, got {len(iv)}")

    round_keys = _expand_key(key)
    counter = int.from_bytes(iv, "big")
    out = bytearray()
    for offset in range(0, len(data), 16):
        chunk = data[offset : offset + 16]
        keystream = _encrypt_block((counter % (1 << 128)).to_bytes(16, "big"), round_keys)
        # `strict=False`: the final chunk is short of a block, and CTR mode
        # simply discards the unused keystream bytes.
        out.extend(a ^ b for a, b in zip(chunk, keystream, strict=False))
        counter += 1
    return bytes(out)


# --------------------------------------------------------------------------- #
# The stored envelope
# --------------------------------------------------------------------------- #
def decrypt_secret(stored: Any, key: str) -> str:
    """Decrypt a value the API wrote with `common/crypto.ts` in dataintel-api.

    Accepts the JSON string as it sits in the column, an already-parsed dict, or
    a plain string. The last case is not a fallback for a failed decrypt — it is
    for a deployment whose older rows were written before encryption existed,
    which is exactly what the API's own `decryptText` tolerates.
    """
    if stored is None:
        return ""
    if isinstance(stored, (bytes, bytearray)):
        stored = stored.decode("utf-8", "replace")

    payload: Any = stored
    if isinstance(stored, str):
        text = stored.strip()
        if not text:
            return ""
        if not text.startswith("{"):
            return text  # never encrypted
        try:
            payload = json.loads(text)
        except ValueError:
            return text

    if not isinstance(payload, dict) or "content" not in payload or "iv" not in payload:
        return str(stored)

    if not key:
        raise CryptoError(
            "NO_ENCRYPTION_KEY",
            "the source password is encrypted but PASSWORD_ENCRYPTION_KEY is not set on the engine",
        )

    try:
        iv = bytes.fromhex(str(payload["iv"]))
        content = bytes.fromhex(str(payload["content"]))
    except ValueError as exc:
        raise CryptoError("BAD_CIPHERTEXT", f"stored secret is not hex-encoded: {exc}") from exc

    plain = aes_256_ctr(key.encode("utf-8"), iv, content)
    return plain.decode("utf-8", "replace")
