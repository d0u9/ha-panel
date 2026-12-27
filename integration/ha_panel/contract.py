"""The contract: the files the configuration repository supplies, and what makes them valid."""

from pathlib import Path

from . import features
from .credentials import read_credentials
from .store import PanelStore, declarable, error_text

DEFINITIONS = declarable(features.DEFINITIONS)


def desired_folder(contract):
    """One folder per section, as an export writes them."""
    return Path(contract) / "desired"


def credentials_file(contract):
    return Path(contract) / "credentials.json"


def check(contract):
    """Return what is wrong with a contract, one line each; a valid one has none. No line quotes a secret."""
    packages = PanelStore(desired_folder(contract), DEFINITIONS)
    try:
        # An export also has files beside the folders; they declare nothing.
        folders = {path.name: path for path in sorted(packages.root.iterdir()) if path.is_dir()}
    except OSError as error:
        return [f"The desired folder cannot be read: {type(error).__name__}."]
    problems = [f"{name}: Unknown section." for name in folders if name not in DEFINITIONS]
    problems += [f"{name}: This section is required." for name, section in DEFINITIONS.items() if section.required and name not in folders]
    needed = []
    for name in DEFINITIONS.keys() & folders.keys():
        try:
            files = packages.package_files(folders[name])
            packages.check_package(name, files)
            items = DEFINITIONS[name].items
            needed += items.needed(files[DEFINITIONS[name].document]) if items else []
        except (OSError, ValueError) as error:
            problems.append(f"{name}: {error_text(error)}")
    return sorted(problems) + check_secrets(credentials_file(contract), needed)


def check_secrets(path, needed):
    try:
        groups = read_credentials(path)
    except ValueError as error:
        return [f"credentials: {error}"]
    # An empty secret is a missing one: no password or key is empty.
    present = {f"{group}/{name}" for group, secrets in groups.items() for name, secret in secrets.items() if secret}
    return [f"credentials: {name} is missing." for name in sorted(set(needed) - present)]
