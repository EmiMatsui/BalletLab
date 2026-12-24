"""Print the OpenAPI contract: python -m app.export_openapi > ../shared/contracts/openapi.json"""

import json

from pydantic import PostgresDsn

from app.core.config import Settings
from app.main import create_app


def render_contract() -> str:
    # The URL is a placeholder: generating the schema never connects.
    settings = Settings(database_url=PostgresDsn("postgresql+psycopg://unused@localhost/unused"))
    return json.dumps(create_app(settings).openapi(), indent=2, sort_keys=True) + "\n"


if __name__ == "__main__":
    print(render_contract(), end="")
