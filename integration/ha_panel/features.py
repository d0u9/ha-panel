"""List the panel's features, each owning one section of the configuration."""

from . import accounts, devices, entity_policy, environment, http_policy, integrations, native_yaml, registry_policy, views

# In the order they are applied: entity settings name areas and labels.
# What every section is and which documents it accepts; needs no running home.
DEFINITIONS = {
    feature.SECTION: feature.DEFINITION
    for feature in (environment, registry_policy, entity_policy, http_policy, accounts, devices, integrations, views)
} | native_yaml.DEFINITIONS


def connected(home):
    """The same sections, reading from the home what only it knows."""
    return DEFINITIONS | native_yaml.sections(home)
