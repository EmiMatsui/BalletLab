"""Print a sign-in token for a made-up local user: python scripts/dev_token.py alice

Local development only. The private key is created on first use, stays in
backend/.dev-auth (ignored by Git), and is never mounted into a container.
"""

import json
import sys
import time
from pathlib import Path

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from jwt.algorithms import ECAlgorithm

ISSUER = "ballet-lab-local"
KEY_ID = "local-dev"
FOLDER = Path(__file__).resolve().parents[1] / ".dev-auth"
PRIVATE = FOLDER / "private.pem"
PUBLIC = FOLDER / "public" / "jwks.json"


def load_or_create_key() -> ec.EllipticCurvePrivateKey:
    if PRIVATE.exists():
        key = serialization.load_pem_private_key(PRIVATE.read_bytes(), password=None)
        if not isinstance(key, ec.EllipticCurvePrivateKey):
            raise SystemExit(f"{PRIVATE} is not an elliptic-curve key; delete it and try again")
    else:
        key = ec.generate_private_key(ec.SECP256R1())
        FOLDER.mkdir(exist_ok=True)
        PRIVATE.touch(mode=0o600)
        PRIVATE.write_bytes(
            key.private_bytes(
                serialization.Encoding.PEM,
                serialization.PrivateFormat.PKCS8,
                serialization.NoEncryption(),
            )
        )
    jwk = ECAlgorithm.to_jwk(key.public_key(), as_dict=True)
    PUBLIC.parent.mkdir(exist_ok=True)
    PUBLIC.write_text(json.dumps({"keys": [{**jwk, "kid": KEY_ID, "alg": "ES256", "use": "sig"}]}))
    return key


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    now = int(time.time())
    claims = {
        "iss": ISSUER,
        "aud": "authenticated",
        "sub": sys.argv[1],
        "iat": now,
        "exp": now + 3600,
    }
    print(jwt.encode(claims, load_or_create_key(), algorithm="ES256", headers={"kid": KEY_ID}))
