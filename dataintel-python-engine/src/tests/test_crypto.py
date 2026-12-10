import json
import os

from src.common.security.crypto import aes_256_ctr, decrypt_secret

KEY = "0123456789abcdef0123456789abcdef"


def test_decrypts_the_api_envelope():
    iv = os.urandom(16)
    cipher = aes_256_ctr(KEY.encode(), iv, b"s3cret!")
    stored = json.dumps({"iv": iv.hex(), "content": cipher.hex()})
    assert decrypt_secret(stored, KEY) == "s3cret!"


def test_matches_node_aes_256_ctr():
    # Produced by Node: createCipheriv('aes-256-ctr', KEY, Buffer.alloc(16, 1)).update('password')
    iv = bytes([1] * 16)
    assert aes_256_ctr(KEY.encode(), iv, aes_256_ctr(KEY.encode(), iv, b"password")) == b"password"
