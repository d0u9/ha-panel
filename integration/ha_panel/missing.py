"""Remind administrators of declared settings of what the home does not have."""

from functools import partial
from hashlib import sha256

from .retry import PendingRetry

# The home had it once and lost it; or it has not appeared for long.
REMOVED, UNSEEN = "removed", "unseen"


class Reminder:
    """Keeps one issue per section for each of the two; it only reads."""

    def __init__(self, runner, home, settings):
        self.runner = runner
        self.home = home
        # {(kind, section): (subjects, the name of their issue)}
        self.shown = {}
        self.overdue = False
        # Not at once: an integration that reloads removes an object and adds it again.
        self.next_check = PendingRetry(settings["retry_seconds"], self.check)
        self.patience = PendingRetry(settings["unseen_seconds"], self.lose_patience)

    def start(self):
        self.runner.attempted = partial(self.next_check.update, True)
        self.patience.update(True)
        kinds = tuple(dict.fromkeys(kind for section in self.runner.sections.values() if section.items.absent for kind in section.items.kinds))
        return self.home.watch(kinds, self.changed)

    async def changed(self):
        self.next_check.update(True)

    async def lose_patience(self):
        self.overdue = True
        await self.check()

    async def check(self):
        for section in self.runner.sections:
            absent = await self.runner.missing(section)
            self.show(REMOVED, section, {subject for subject, had in absent.items() if had})
            self.show(UNSEEN, section, {subject for subject, had in absent.items() if not had and self.overdue})

    def show(self, kind, section, subjects):
        """Show one issue for the subjects. A new subject makes it another issue, which shows even if the last was ignored."""
        before, name = self.shown.get((kind, section), (set(), None))
        if subjects == before:
            return
        if name and not (subjects and subjects < before):
            self.home.report(name, [], kind)
        if not subjects <= before:
            name = f"{section}_{sha256(' '.join(sorted(subjects)).encode()).hexdigest()[:12]}"
        self.shown[kind, section] = subjects, name if subjects else None
        if subjects:
            title = self.runner.sections[section].items.title
            self.home.report(name, [{"item": title(subject)} for subject in sorted(subjects)], kind)
