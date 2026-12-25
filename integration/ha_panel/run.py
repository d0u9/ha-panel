"""Runtime: the one executor of pending items."""

import asyncio

from .conflicts import report_conflicts
from .credentials import hash_secret
from .items import Change, Pending, as_secret, item_secrets, outstanding
from .retry import PendingRetry
from .store import InvalidData, error_text
from .wanted import APPLIED, FAILED, REFUSED, WAITING, Outcome


def run(pending, home, store, secrets, settings, logger):
    """Apply the pending items once the home has started; return the Runner that also takes what saves change."""
    runner = Runner(home, store, secrets, settings, logger)
    runner.pending = list(pending)
    runner.listen()
    return runner


class Runner:
    def __init__(self, home, store, secrets, settings, logger):
        self.home = home
        self.store = store
        self.secrets = secrets
        self.logger = logger
        self.pending = []
        self.lock = asyncio.Lock()
        self.retry_timer = PendingRetry(settings["retry_seconds"], self.attempt)
        self.patience = settings["retry_seconds"]
        self.started = None
        # While paused, nothing is tried: what is pending only waits and is reported.
        self.paused = settings["paused"]
        self.resuming = None
        self.sections = {name: section for name, section in store.sections.items() if section.items}
        self.stop_listening = None
        # {(section, key): (item, hash of its secret)} of what is applied but not certainly saved by the home.
        self.unsaved = {}
        self.save_seconds = settings["save_seconds"]
        self.stop_saving = None
        # The failures last reported, so that each is logged once.
        self.reported = {}
        # {section: items} of the home's own files, as last compared with what is about to replace them.
        self.seen = {}
        self.waiting = {}
        self.checked = False
        self.queued = False
        self.listeners = {}

    def subscribe(self, view, listener):
        """Tell listener view(pending) now and whenever it changes; return the cancel."""
        key = object()
        self.listeners[key] = view, listener, view(self.pending)
        listener(self.listeners[key][2])
        return lambda: self.listeners.pop(key, None)

    def tell(self):
        for key, (view, listener, last) in tuple(self.listeners.items()):
            shown = view(self.pending)
            if shown != last:
                self.listeners[key] = view, listener, shown
                listener(shown)

    def listen(self):
        if self.stop_listening is None:
            self.stop_listening = self.home.watch(tuple(dict.fromkeys(kind for section in self.sections.values() for kind in section.items.kinds)), self.changed)

    async def saved(self, section):
        """Take over what a save changed in a section."""
        async with self.lock:
            await self.record_saved()
            await self.adopt(section)
            items = await asyncio.to_thread(outstanding, self.store, section, self.secrets)
            self.pending = [item for item in self.pending if item.section != section] + items
        await self.attempt()

    async def adopt(self, section):
        """Record what the home has now as applied: the save was written over that, so only what it changed differs."""
        items, waiting = self.sections[section].items, {item.key for item in self.pending if item.section == section}
        try:
            for key, applied in self.store.recorded_items(section)[0].items():
                current = applied if key in waiting else await self.current(items, key, applied)
                if current != applied:
                    await asyncio.to_thread(self.store.record_item, section, key, current)
        except (OSError, ValueError):
            # The comparison that follows reports the unreadable record.
            return

    async def record_saved(self):
        """Record what was applied. Until the home saved it, an interruption loses it and the next start must apply it again."""
        if self.stop_saving:
            self.stop_saving()
            self.stop_saving = None
        while self.unsaved:
            (section, key), (item, secret) = self.unsaved.popitem()
            try:
                await asyncio.to_thread(self.store.record_item, section, key, item.change.after, secret)
            except (OSError, ValueError) as error:
                self.pending.append(item._replace(state=FAILED, reason=error_text(error)))
                self.report()
                self.retry_timer.update(True)

    async def changed(self):
        """The home changed: one attempt covers every change that came while it waited for its turn."""
        if self.queued:
            return
        self.queued = True
        await self.attempt()

    async def attempt(self):
        """Try every item that is not refused, keep those that are not applied, and report them."""
        async with self.lock:
            self.queued = False
            if self.started is None:
                self.started = asyncio.get_running_loop().time()
            if not self.paused:
                await self.apply_pending()
            self.report()
            self.tell()
            if not self.paused:
                await self.report_concerns()
            report_conflicts(self.home, await asyncio.to_thread(self.store.statuses))
            outstanding_items = not self.paused and any(item.state != REFUSED for item in self.pending)
            self.retry_timer.update(outstanding_items)
            if outstanding_items:
                self.listen()
            elif self.stop_listening:
                self.stop_listening()
                self.stop_listening = None

    async def apply_pending(self):
        if not self.checked:
            await self.find_unfinished()
            self.checked = True
        await self.preserve_edits()
        left = await self.try_each(sorted(self.pending, key=self.order))
        stuck = await self.make_way(left)
        if stuck:
            left = [item for item in left if item not in stuck] + await self.try_each(stuck)
        self.pending = [item._replace(held=False) for item in left]

    def resume(self):
        """End the pause; the caller does not wait for what is pending."""
        self.paused = False
        self.resuming = asyncio.create_task(self.attempt())

    async def try_each(self, items):
        """Apply the items and return those that are not applied, with why."""
        left = []
        for item in items:
            if not item.held and item.state != REFUSED:
                outcome = await self.apply(item)
                if outcome.state == APPLIED:
                    continue
                item = item._replace(state=outcome.state, reason=outcome.reason)
            left.append(item)
        return left

    async def make_way(self, left):
        """Give items that keep each other's new name another one for the moment, so that names can change places.

        Return the items to try again; each failed because another of them has its name.
        """
        stuck = []
        for name, section in self.sections.items():
            unique = section.items.unique
            changes = {item.key: item.change for item in self.pending if unique and item.section == name and item.change and unique(item.key) in item.change.fields}
            remain = {item.key: item for item in left if item.section == name and item.key in changes}
            failed = {key: item for key, item in remain.items() if item.state == FAILED and not item.held and item.change.after}
            old = {key: (change.before or {}).get(unique(key)) for key, change in changes.items()}
            new = {key: item.change.after.get(unique(key)) for key, item in failed.items()}
            aside = [key for key in failed if old[key] and old[key] in new.values()]
            for key in aside:
                change = changes[key]
                await self.home.ensure(section.items.wanted(change._replace(after=change.after | {unique(key): f"{old[key]}_moving"}), {}))
            # What was applied since the item failed can have given up its name too.
            freed = {old[key] for key in changes if key in aside or key not in remain} - {None}
            stuck += [item for key, item in failed.items() if key in aside or new[key] in freed]
        return stuck

    async def find_unfinished(self):
        """Take up again what an interruption left half made, although the record has it as applied."""
        pending = {(item.section, item.key) for item in self.pending}
        for name, section in self.sections.items():
            try:
                for key, item in self.store.recorded_items(name)[0].items():
                    found, _ = await asyncio.to_thread(item_secrets, section.items, key, item, self.secrets)
                    again = Change(key, None, item, secret=bool(found))
                    wanted = section.items.wanted(again, found)
                    if wanted and (name, key) not in pending and await self.home.unfinished(wanted):
                        self.pending.append(Pending(name, key, again))
            except (OSError, ValueError):
                # An unreadable record or credentials file is already among the pending items.
                continue

    def report(self):
        for section in self.sections:
            failures = [{"item": item.key, "error": item.reason} if item.key else {"error": item.reason}
                        for item in self.pending if item.section == section and item.state in (FAILED, REFUSED)]
            self.home.report(section, failures)
            if failures and failures != self.reported.get(section):
                # Only the panel's own reasons: Home Assistant's may name the item, which Repairs shows.
                reasons = sorted({item.reason for item in self.pending if item.section == section and item.state == REFUSED})
                self.logger.warning("Items not applied", extra={"section": section, "count": len(failures), "refused": reasons})
            self.reported[section] = failures
            waiting = sum(item.section == section and item.state == WAITING for item in self.pending)
            if waiting and waiting != self.waiting.get(section):
                self.logger.info("Items wait for Home Assistant", extra={"section": section, "count": waiting})
            self.waiting[section] = waiting

    async def report_concerns(self):
        """Show each applied item an administrator should look at, one issue each, so that ignoring one hides no other."""
        # The record does not have what was applied just now; it is as declared.
        pending = {(item.section, item.key) for item in self.pending} | self.unsaved.keys()
        for name, section in self.sections.items():
            if not section.items.concern:
                continue
            try:
                applied = self.store.recorded_items(name)[0]
            except (OSError, ValueError):
                # An unreadable record is already among the pending items.
                continue
            for key, declared in applied.items():
                current = None if (name, key) in pending else await self.current(section.items, key, declared)
                text = current and section.items.concern(declared, current)
                self.home.report(f"{name}_{key}", [{"item": key, "error": text}] if text else [], "concern")

    def order(self, item):
        """What restarts the home comes last, before it the removals, and those of what refers to others first."""
        removal = item.change is not None and item.change.after is None
        position = list(self.sections).index(item.section)
        return self.sections[item.section].items.restarts, removal, -position if removal else position

    async def apply(self, item):
        items, change = self.sections[item.section].items, item.change
        if items.restarts and self.onboarding():
            return Outcome(WAITING, "Waiting for onboarding.")
        try:
            found = {}
            if change.after is not None:
                found, lacking = await asyncio.to_thread(item_secrets, items, item.key, change.after, self.secrets)
                if lacking:
                    return Outcome(REFUSED, "Its secret is missing in the credentials file.")
            wanted = items.wanted(change, found)
            if wanted is None:
                outcome = Outcome(APPLIED)
            else:
                outcome = await self.bring(item, wanted)
            if outcome.state != APPLIED:
                return outcome
            changed_secret = await asyncio.to_thread(hash_secret, as_secret(found)) if change.secret and found else None
            self.unsaved[item.section, item.key] = item, changed_secret
            if self.stop_saving:
                self.stop_saving()
            self.stop_saving = self.home.when_saved(self.save_seconds, self.record_saved)
        except (OSError, ValueError) as error:
            return Outcome(FAILED, error_text(error))
        if outcome.change:
            self.log_change(item, outcome.change)
        return outcome

    async def bring(self, item, wanted):
        """Make the change in the home, or in its own file, which it then loads."""
        if not self.sections[item.section].external_path:
            return await (self.home.drop(wanted) if item.change.after is None else self.home.ensure(wanted))
        if await asyncio.to_thread(self.store.edit_entry, item.section, item.change, self.seen[item.section].get(item.key)):
            # Now, and not once the home loaded it: the file has changed either way.
            self.log_change(item, "written" if item.change.after else "removed")
        # ponytail: one reload per entry, though one per document would do; group them if a long contract is slow to apply.
        return await self.home.ensure(wanted)

    def log_change(self, item, change):
        # Without the item's name: logs hold no personal data, and Home Assistant shows it.
        self.logger.info("Item changed", extra={"section": item.section, "change": change})

    def onboarding(self):
        """Whether onboarding may be under way, which a restart would cut off.

        Not for long: the wizard may be reachable only once the proxy settings are applied.
        """
        return not self.home.onboarded() and asyncio.get_running_loop().time() - self.started < self.patience

    async def preserve_edits(self):
        """Keep one copy per section of the values edited in the home that the pending changes are about to replace."""
        for name, section in self.sections.items():
            try:
                if section.external_path and any(item.section == name for item in self.pending):
                    self.seen[name] = await asyncio.to_thread(self.store.entries, name)
                edited = {}
                for item in self.pending:
                    if item.section == name and item.change and item.state != REFUSED and not item.fresh:
                        edited |= await self.edited(section.items, item)
                if edited:
                    await asyncio.to_thread(self.store.preserve_conflict, name, {section.document: section.items.encode(edited)})
            except (OSError, ValueError) as error:
                # Nothing of the section is replaced without its copy.
                self.pending = [item._replace(state=FAILED, reason=error_text(error), held=True) if item.section == name else item for item in self.pending]

    async def edited(self, items, item):
        """Return {key: item} as the home has it when the change displaces an edit, else nothing."""
        change = item.change
        wanted = items.wanted(change, {})
        if wanted is None or (change.before is None and items.generated and items.generated(item.key)):
            return {}
        found = self.seen[item.section].get(item.key) if self.sections[item.section].external_path else await self.home.look(wanted)
        current = items.fields(found) if found else {}
        before, after = change.before or {}, change.after or {}
        # A value cleared in the home is an edit too, unless it never had one; one the home cannot tell is not in current.
        displaced = any(field in current and current[field] not in (before.get(field), after.get(field)) and (field in before or current[field])
                        for field in change.fields)
        return {item.key: current} if displaced else {}

    async def actual(self, only=None):
        """Return {section: document}, of all sections or one, as the home has the applied items; pending ones stay as declared.

        In place of a document stands the error of a section that cannot be told completely.
        """
        result = {}
        for name, section in self.sections.items():
            if only not in (None, name):
                continue
            if section.external_path:
                result[name] = await asyncio.to_thread(self.actual_file, name, section, tuple(self.pending))
                continue
            try:
                stored = section.items.decode((await asyncio.to_thread(self.store.read, name, section.document))[0])
            except (OSError, ValueError):
                # The export reads it again and reports the error.
                continue
            if stored is not None:
                waiting = {item.key for item in self.pending if item.section == name}
                try:
                    result[name] = section.items.encode({key: item for key, declared in stored.items()
                                                         if (item := declared if key in waiting else await self.current(section.items, key, declared, True)) is not None})
                except InvalidData as error:
                    result[name] = error
        return result

    def actual_file(self, name, section, pending):
        """Return the home's own file, undeclared entries included, with the changes that are not in it yet; or the error."""
        try:
            content = self.store.read(name, section.document)[0]
            for item in pending:
                if item.section == name and item.change:
                    content = section.items.edit(content, item.change)[0]
        except (OSError, ValueError) as error:
            return InvalidData(error_text(error))
        return content

    async def current(self, items, key, declared, export=False):
        """Return an applied item as the home has it, or None when it was deleted there."""
        wanted = items.wanted(Change(key, None, declared), {})
        if wanted is None:
            return declared
        found = await self.home.look(wanted)
        if found is None:
            return None
        if export and items.check_export:
            items.check_export(found)
        return {field: value for field, value in (declared | items.fields(found)).items() if value is not None or field in declared}


class SavedSection:
    """What the panel API calls after it saved a change-driven section."""

    def __init__(self, runner, section):
        self.runner = runner
        self.section = section

    async def reconcile(self):
        await self.runner.saved(self.section)
