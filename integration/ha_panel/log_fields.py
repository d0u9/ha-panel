"""Show a log record's fields: Home Assistant prints only the message."""


def with_fields(message, fields):
    return f"{message}: {', '.join(f'{name}={value}' for name, value in fields.items())}" if fields else message
