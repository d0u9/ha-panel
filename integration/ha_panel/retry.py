"""Schedule one retry for an outstanding operation without periodic idle polling."""

import asyncio

class PendingRetry:
    def __init__(self, delay, retry):
        self.delay = delay
        self.retry = retry
        self.task = None

    def update(self, needed):
        if needed and self.task is None:
            self.task = asyncio.create_task(self.run())
        elif not needed and self.task is not None:
            self.task.cancel()
            self.task = None

    async def run(self):
        await asyncio.sleep(self.delay)
        # From here the retry itself decides about the next one.
        self.task = None
        await self.retry()
