"""Shared rules for public company slugs."""

RESERVED_SLUGS = frozenset({
    "admin", "api", "platform", "login", "register", "dashboard", "c", "www",
    "farazhonar", "faraz-honar", "verify", "forgot-password", "about", "contact",
    "terms", "privacy", "static", "_next", "assets", "health", "me", "settings",
})


def is_reserved_slug(slug: str) -> bool:
    return slug in RESERVED_SLUGS
