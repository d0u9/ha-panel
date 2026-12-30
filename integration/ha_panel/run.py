"""Runtime: the one executor of pending items."""

import asyncio

from .conflicts import described, report_conflicts
from .credentials import hash_secret
from .items import Change, Pending, alike, as_secret, item_secrets, outstanding
from .merge import merge_fields
from .retry import PendingRetry
from .store import EDITED, InvalidData, error_text
from .wanted import APPLIED, FAILED, REFUSED, WAITING, Outcome


def run(pending, home, store, secrets, settings, logger):
    """Apply the pending items once the home has started; return the Runner that also takes what saves change."""
    runner = Runner(home, store, secrets, settings, logger)
    runner.pending = list(pending)
    runner.listen()
    if kinds := tuple(dict.fromkeys(kind for section in runner.sections.values() for kind in section.items.concerned)):
        # Always, not only while something is pending: a concern comes and goes with what is changed in the home.
        home.watch(kinds, runner.check_concerns)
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
        # Called after each attempt.
        self.attempted = lambda: None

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
        items, waiting = self.sections[section].items, self.pending_keys(section)
        try:
            for key, applied in (await asyncio.to_thread(self.store.recorded_items, section))[0].items():
                current = applied if key in waiting else await self.current(items, key, applied)
                if current != applied:
                    await asyncio.to_thread(self.store.record_item, section, key, current)
            await self.adopt_sets(section, waiting)
        except (OSError, ValueError):
            # The comparison that follows reports the unreadable record.
            return

    async def adopt_sets(self, section, waiting):
        """Do so for the sets of what is declared for the first time: an element the save left out was taken away."""
        definition = self.sections[section]
        recorded = (await asyncio.to_thread(self.store.recorded_items, section))[0]
        stored = {} if definition.external_path else definition.items.decode((await asyncio.to_thread(self.store.read, section, definition.document))[0]) or {}
        for key, item in stored.items():
            sets = [field for field in definition.items.sets(key) if field in item]
            if sets and key not in recorded and key not in waiting:
                current = await self.present(Pending(section, key, Change(key, None, item)))
                if had := {field: current[field] for field in sets if current.get(field)}:
                    await asyncio.to_thread(self.store.record_item, section, key, had)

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
            report_conflicts(self.home, await asyncio.to_thread(described, self.store))
            outstanding_items = not self.paused and any(item.state != REFUSED for item in self.pending)
            self.retry_timer.update(outstanding_items)
            if outstanding_items:
                self.listen()
            elif self.stop_listening:
                self.stop_listening()
                self.stop_listening = None
        self.attempted()

    async def apply_pending(self):
        if not self.checked:
            await self.find_unfinished()
            self.checked = True
        await self.preserve_edits()
        left = await self.try_each(sorted(self.pending, key=self.order))
        tried = None
        while tried != len(left):
            # A name that was in use when an item failed may be free now; each round that applies one can free another.
            tried = len(left)
            left = await self.change_places(left)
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
                if outcome.state == FAILED and item.left is None and not self.sections[item.section].external_path:
                    item = item._replace(left=await self.left_by_failure(item))
            left.append(item)
        return left

    def named(self, left):
        """Return the failed items whose new name no two may share."""
        return [item for item in left if item.state == FAILED and not item.held and item.change and item.change.after
                and (unique := self.sections[item.section].items.unique) and unique(item.key) in item.change.fields]

    async def in_circles(self, left):
        """Return [(item, the name it has)] of the items that keep each other's new name in a circle.

        One whose new name something else has is not among them: it could not leave its own to another.
        """
        names, holders = {}, {}
        failed = self.named(left)
        for item in failed:
            field = self.sections[item.section].items.unique(item.key)
            name = (await self.left_by_failure(item)).get(field)
            names[item.section, item.key] = name, alike(item.change.after[field])
            if name:
                holders[item.section, alike(name)] = item.section, item.key
        after = {key: holders.get((key[0], new)) for key, (_, new) in names.items()}
        circles = []
        for item in failed:
            key = start = item.section, item.key
            for _ in failed:
                key = after.get(key)
                if key == start:
                    break
            if key == start and after[start] != start:
                circles.append((item, names[start][0]))
        return circles

    async def change_places(self, left):
        """Try the failed names again; those in a circle first get another one for the moment."""
        circles = await self.in_circles(left)
        for item, name in circles:
            await self.give_name(item, f"{name}_moving")
        again = self.named(left)
        left = [item for item in left if item not in again] + await self.try_each(again)
        for item, name in circles:
            if any((item.section, item.key) == (other.section, other.key) for other in left):
                # Something else than the name failed.
                await self.give_name(item, name)
        return left

    async def give_name(self, item, name):
        items = self.sections[item.section].items
        field = items.unique(item.key)
        # Nothing but the name: what else is declared is set with the final one.
        await self.home.ensure(items.wanted(Change(item.key, {**item.change.after, field: None}, {**item.change.after, field: name}), {}))

    async def find_unfinished(self):
        """Take up again what an interruption left half made, although the record has it as applied."""
        pending = {(item.section, item.key) for item in self.pending}
        for name, section in self.sections.items():
            try:
                for key, item in (await asyncio.to_thread(self.store.recorded_items, name))[0].items():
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
            title = self.sections[section].items.title
            failures = [{"item": title(item.key), "error": item.reason} if item.key else {"error": item.reason}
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

    async def check_concerns(self):
        async with self.lock:
            if not self.paused:
                await self.report_concerns()

    async def report_concerns(self):
        """Show each applied item an administrator should look at, one issue each, so that ignoring one hides no other."""
        pending = {(item.section, item.key) for item in self.pending}
        for name, section in self.sections.items():
            if not section.items.concern:
                continue
            try:
                applied = (await asyncio.to_thread(self.store.recorded_items, name))[0]
            except (OSError, ValueError):
                # An unreadable record is already among the pending items.
                continue
            # The record does not have what was applied or removed just now.
            applied = applied | {key: item.change.after for (owner, key), (item, _) in self.unsaved.items() if owner == name}
            for key, declared in applied.items():
                found = None if (name, key) in pending or declared is None else await self.found(section.items, key, declared)
                about = found and section.items.concern(declared, found)
                failures = [{"item": section.items.title(key), "error": about.get("error")}] if about else []
                self.home.report(f"{name}_{key}", failures, section.items.concern_kind, about or None)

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
            change = await self.with_sets(item)
            wanted = items.wanted(change, found)
            if wanted is None:
                outcome = Outcome(APPLIED)
            else:
                outcome = await self.bring(item._replace(change=change), wanted)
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

    async def with_sets(self, item):
        """Return the item's change with its sets as the home shall have them: what was added there stays, also when the item goes."""
        change = item.change
        sets = change.fields.intersection(self.sections[item.section].items.sets(item.key))
        if not sets:
            return change
        before, after, current = ({field: value for field, value in (one or {}).items() if field in sets} for one in (change.before, change.after, await self.present(item)))
        merged, _ = merge_fields(before, after, current, True, sets)
        if change.after is None:
            return change._replace(after=dict.fromkeys(change.before) | merged) if any(merged.values()) else change
        return change._replace(after=change.after | merged)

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
                    if item.section == name and item.change and item.state != REFUSED and not (item.fresh and item.left is None):
                        edited |= await self.edited(section.items, item)
                if edited:
                    await asyncio.to_thread(self.store.preserve_conflict, name, {section.document: section.items.encode(edited)}, EDITED)
            except (OSError, ValueError) as error:
                # Nothing of the section is replaced without its copy.
                self.pending = [item._replace(state=FAILED, reason=error_text(error), held=True) if item.section == name else item for item in self.pending]

    async def edited(self, items, item):
        """Return {key: item} as the home has it when the change displaces an edit, else nothing."""
        change = item.change
        wanted = items.wanted(change, {})
        if wanted is None or (change.before is None and item.left is None and items.generated and items.generated(item.key)):
            return {}
        current = await self.present(item)
        if current == item.left:
            return {}
        before, after = change.before or {}, change.after or {}
        # A value cleared in the home is an edit too, unless it never had one; one the home cannot tell is not in current.
        own = items.by_itself(before, current)
        _, clashes = merge_fields(before, after, current, True, items.sets(item.key))
        displaced = any(field in current and field not in own and (field in before or current[field]) for field in clashes)
        return {item.key: {field: value for field, value in current.items() if field not in own}} if displaced else {}

    async def left_by_failure(self, item):
        try:
            return await self.present(item)
        except (OSError, ValueError):
            # Unknown, so everything counts as edited; the next attempt reads it again first, and reports the error.
            return {}

    async def present(self, item):
        """Return the fields of a pending item as the home has them now, none when it does not have the item."""
        section = self.sections[item.section]
        found = self.seen[item.section].get(item.key) if section.external_path else await self.home.look(section.items.wanted(item.change, {}))
        return section.items.fields(found) if found else {}

    async def actual(self, only=None):
        """Return {section: document}, of all sections or one, as the home has the applied items; pending ones stay as declared.

        In place of a document stands the error of a section that cannot be told completely. All sections together
        are an export: they also have what their items refer to, though it was made only in the home.
        """
        result, items = {}, {}
        for name, section in self.sections.items():
            if only not in (None, name):
                continue
            if section.external_path:
                result[name] = await asyncio.to_thread(self.actual_entries, name, section, tuple(self.pending))
                continue
            try:
                stored = section.items.decode((await asyncio.to_thread(self.store.read, name, section.document))[0])
                if stored:
                    items[name] = await self.actual_items(name, stored, only is None)
            except FileNotFoundError:
                # Nothing is stored, and the section has no default.
                continue
            except (OSError, ValueError) as error:
                result[name] = InvalidData(error_text(error))
        if only is None:
            await self.add_belongings(items)
            await self.add_referenced(items)
        return result | {name: self.sections[name].items.encode(found) for name, found in items.items() if name not in result}

    async def left_out(self):
        """Return {section: [{"item", "options"}]} of what the home has for the stored items that an export does not have."""
        result = {}
        for name, section in self.sections.items():
            if section.external_path:
                try:
                    if found := await asyncio.to_thread(self.store.unnamed, name):
                        result[name] = [{"item": item, "options": ["id"]} for item in found]
                except (OSError, ValueError):
                    # The export reports the unreadable file itself.
                    pass
                continue
            if not section.items.left_out:
                continue
            try:
                stored = section.items.decode((await asyncio.to_thread(self.store.read, name, section.document))[0]) or {}
            except (OSError, ValueError):
                # The export reports the unreadable section itself.
                continue
            found = {key: await self.found(section.items, key, item) for key, item in stored.items()}
            if lines := [{"item": f"{one.title} ({section.items.title(key)})", "options": sorted(options)} for key, one in found.items()
                         if one and (options := {*section.items.left_out(one), *section.items.by_itself(stored[key], section.items.fields(one))})]:
                result[name] = lines
        return result

    def pending_keys(self, name):
        """Return the keys of the section's items that are not applied yet."""
        return {item.key for item in self.pending if item.section == name}

    async def actual_items(self, name, stored, export):
        items, waiting = self.sections[name].items, self.pending_keys(name)
        if export:
            stored = await self.without_lost(name, stored)
        return {key: item for key, declared in stored.items()
                if (item := declared if key in waiting else await self.current(items, key, declared, True)) is not None}

    async def without_lost(self, name, stored):
        """Leave out what the home had and lost, when nothing is declared of it but a value the home made up at first."""
        items = self.sections[name].items
        lost = {subject for subject, had in (await self.absent(name, stored)).items() if had}
        lost -= {items.subject(key) for key in stored if lost and not items.generated(key)}
        return {key: item for key, item in stored.items() if not lost or items.subject(key) not in lost}

    async def missing(self, name):
        """Return what absent() does for the section as it is stored."""
        section = self.sections[name]
        if not section.items.absent:
            return {}
        async with self.lock:
            try:
                return await self.absent(name, section.items.decode((await asyncio.to_thread(self.store.read, name, section.document))[0]) or {})
            except (OSError, ValueError):
                # Nothing is stored, or an unreadable document is already among the pending items.
                return {}

    async def absent(self, name, stored):
        """Return {subject: whether the home once had it} of what a section's stored items are about and the home does not have."""
        items, waiting = self.sections[name].items, self.pending_keys(name)
        found = {}
        if not items.absent or "" in waiting:
            # An item without a key says that the record cannot be read; then nothing tells what the home had.
            return found
        for key, declared in stored.items():
            wanted = items.wanted(Change(key, None, declared), {})
            if wanted and items.absent(await self.home.look(wanted)):
                subject = items.subject(key)
                found[subject] = found.get(subject, False) or key not in waiting
        return found

    async def add_belongings(self, items):
        """Add every object of the kinds a section exports whole, then what belongs to all that is exported.

        An entity ID belongs to it too: a new home would derive another one from the names at that moment.
        """
        # A pending item may want an ID another entity has now; that one gets none.
        taken = {(name, alike(value)) for name, exported in items.items() for key, item in exported.items() if (value := self.unique_value(name, key, item))}
        for name, section in self.sections.items():
            for kind in section.items.whole if section.items else ():
                for found in await self.home.read(kind):
                    self.add_belonging(items, taken, name, found)
        added = [(name, key, item) for name, exported in items.items() for key, item in exported.items()]
        while added:
            found = [belonging for name, key, item in added
                     if (wanted := self.sections[name].items.wanted(Change(key, None, item), {})) for belonging in await self.home.belongings(wanted)]
            added = [entry for belonging in found if (entry := self.add_belonging(items, taken, self.section_of(belonging), belonging))]

    def section_of(self, found):
        return next((name for name, section in self.sections.items() if section.items and section.items.belonging and type(found) in section.items.kinds), None)

    def add_belonging(self, items, taken, name, found):
        """Add an object to the section and return its (section, key, item), or None when it is there, waits to be removed or its value is taken."""
        if name is None:
            return None
        keys, item = self.sections[name].items.belonging(found)
        value = self.unique_value(name, keys[0], item)
        known = {*items.get(name, {}), *self.pending_keys(name)}
        if not known.isdisjoint(keys) or value and (name, alike(value)) in taken:
            return None
        items.setdefault(name, {})[keys[0]] = item
        if value:
            taken.add((name, alike(value)))
        return name, keys[0], item

    def unique_value(self, name, key, item):
        """Return the value of the item that no other item may have, or None."""
        unique = self.sections[name].items.unique
        return item.get(unique(key)) if unique else None

    async def add_referenced(self, items):
        """Add what the items refer to and the home has; without it a home made from them could not apply them."""
        wanted = {reference: None for name, found in items.items() if (references := self.sections[name].items.references)
                  for key, item in found.items() for reference in references(key, item)}
        for name, key in wanted:
            if name in self.sections and key not in items.get(name, {}) and (item := await self.current(self.sections[name].items, key, {}, True)):
                items[name] = {key: item} | items.get(name, {})

    def actual_entries(self, name, section, pending):
        """Return the entries of the home's own file, undeclared ones included, with the changes that are not in it yet; or the error."""
        try:
            found = self.store.entries(name)
        except (OSError, ValueError) as error:
            return InvalidData(error_text(error))
        for item in pending:
            if item.section == name and item.change:
                found.pop(item.key, None)
                if item.change.after is not None:
                    found[item.key] = item.change.after
        return section.items.encode(self.store.as_written(name, found))

    async def found(self, items, key, declared):
        """Return the object an item is about as the home has it, or None."""
        wanted = items.wanted(Change(key, None, declared), {})
        return wanted and await self.home.look(wanted)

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
        fields = items.fields(found)
        own = items.by_itself(declared, fields)
        return {field: value for field, value in (declared | fields).items() if field in declared or value is not None and field not in own}


class SavedSection:
    """What the panel API calls after it saved a change-driven section."""

    def __init__(self, runner, section):
        self.runner = runner
        self.section = section

    async def reconcile(self):
        await self.runner.saved(self.section)
