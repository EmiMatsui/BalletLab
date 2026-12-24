"""Verify sign-in tokens and find the user they belong to.

The API never sees passwords. An identity provider signs a token with its
private key, and this module checks it with the matching public key.
"""

import json
from dataclasses import dataclass
from typing import Annotated, Any

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.db import SessionDep
from app.core.errors import ApiError, ErrorResponse
from app.models import DancerProfile, User

# Only public-key algorithms. Allowing HS256 would let someone sign a token
# using the (public) verification key as if it were a shared secret.
ALGORITHMS = ["ES256", "RS256"]
CLOCK_SKEW_S = 10
MAX_SUBJECT_LENGTH = 255

AUTH_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    503: {"model": ErrorResponse},
}


@dataclass(frozen=True)
class Identity:
    issuer: str
    subject: str


def _unauthorized(code: str, message: str) -> ApiError:
    return ApiError(401, code, message, headers={"WWW-Authenticate": "Bearer"})


class TokenVerifier:
    def __init__(self, settings: Settings) -> None:
        self._issuer = settings.auth_issuer
        self._audience = settings.auth_audience
        self._file = settings.auth_jwks_file
        self._client = (
            jwt.PyJWKClient(str(settings.auth_jwks_url), timeout=3)
            if settings.auth_jwks_url
            else None
        )

    def _signing_key(self, token: str) -> jwt.PyJWK:
        if self._client:
            return self._client.get_signing_key_from_jwt(token)
        # Read each time, so newly created development keys work immediately.
        if self._file and self._file.is_file():
            keys = jwt.PyJWKSet.from_dict(json.loads(self._file.read_text()))
            return keys[jwt.get_unverified_header(token).get("kid", "")]
        raise ApiError(503, "AUTH_NOT_CONFIGURED", "Sign-in is not set up on this server.")

    def verify(self, token: str) -> Identity:
        try:
            claims = jwt.decode(
                token,
                self._signing_key(token),
                algorithms=ALGORITHMS,
                audience=self._audience,
                issuer=self._issuer,
                leeway=CLOCK_SKEW_S,
                options={"require": ["exp", "iat", "iss", "aud", "sub"]},
            )
        except jwt.PyJWKClientConnectionError as exc:
            raise ApiError(
                503, "AUTH_UNAVAILABLE", "Sign-in cannot be checked right now.", retryable=True
            ) from exc
        except jwt.ExpiredSignatureError as exc:
            raise _unauthorized("TOKEN_EXPIRED", "Your sign-in has expired.") from exc
        except (jwt.PyJWTError, KeyError) as exc:
            # Do not say which check failed: that only helps someone forging tokens.
            raise _unauthorized("INVALID_TOKEN", "The sign-in token is not valid.") from exc
        subject = claims["sub"]
        if not subject or len(subject) > MAX_SUBJECT_LENGTH:
            raise _unauthorized("INVALID_TOKEN", "The sign-in token is not valid.")
        return Identity(issuer=claims["iss"], subject=subject)


_bearer = HTTPBearer(auto_error=False)


def get_identity(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> Identity:
    if credentials is None:
        raise _unauthorized("MISSING_TOKEN", "Sign in to continue.")
    verifier: TokenVerifier = request.app.state.token_verifier
    return verifier.verify(credentials.credentials)


def find_or_create_user(session: Session, identity: Identity) -> User:
    query = select(User).where(
        User.auth_issuer == identity.issuer, User.auth_provider_subject == identity.subject
    )
    user = session.scalar(query)
    if user is not None:
        return user
    # Two first requests can arrive together. The unique constraint picks a
    # winner, and the other request simply reads the winner's row.
    new_id = session.scalar(
        insert(User)
        .values(auth_issuer=identity.issuer, auth_provider_subject=identity.subject)
        .on_conflict_do_nothing()
        .returning(User.id)
    )
    if new_id is not None:
        session.add(DancerProfile(user_id=new_id))
    session.commit()
    return session.scalars(query).one()


def get_current_user(
    identity: Annotated[Identity, Depends(get_identity)], session: SessionDep
) -> User:
    return find_or_create_user(session, identity)


CurrentUser = Annotated[User, Depends(get_current_user)]
