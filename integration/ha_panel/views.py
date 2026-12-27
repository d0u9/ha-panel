"""Which columns administrators chose to see in the panel's tables."""

import json

from .store import InvalidData, Section, valid_string

SECTION = "views"
FILE = "table-views.json"
EMPTY = b'{"columns": {}}'
NAME = r"[a-z][a-z-]*"


def validate_views(content):
    try:
        document = json.loads(content)
        if set(document) != {"columns"}:
            raise ValueError()
        for table, columns in document["columns"].items():
            if not valid_string(table, NAME) or not isinstance(columns, list) or not all(valid_string(column, NAME) for column in columns):
                raise ValueError()
    except (ValueError, TypeError, AttributeError) as error:
        raise InvalidData("Invalid table columns.") from error


DEFINITION = Section(FILE, validate_views, default=EMPTY, local=True)
