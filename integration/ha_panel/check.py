"""Validate a contract before it is installed: python3 -m custom_components.ha_panel.check <contract folder>."""

import argparse

from .contract import check


def main(arguments=None):
    """Exit with 0 for a valid contract, else with 1 and the reasons on standard error."""
    parser = argparse.ArgumentParser(description="Validate the contract the configuration repository supplies.")
    parser.add_argument("contract", help="the folder that holds desired/ and credentials.json")
    problems = check(parser.parse_args(arguments).contract)
    if problems:
        raise SystemExit("\n".join(problems))


if __name__ == "__main__":
    main()
