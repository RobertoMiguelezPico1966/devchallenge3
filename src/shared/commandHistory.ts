/**
 * Stage 0 timeline contract: reading a player's command history between two
 * authoritative ticks.
 *
 * The server publishes a fixed-size ring of commands per player. Because the
 * window is smaller than the full match, a client may only trust a contiguous
 * range whose slots still carry the expected tick. This helper is the single
 * definition of that rule; Stage 1's WorldPrediction will consume it.
 */

/** Minimum shape needed to read one command slot. */
export interface CommandRecordLike {
  tick: number;
}

/** Minimum shape needed to read a player's ring. */
export interface CommandRingLike {
  slots: {
    readonly length: number;
    readonly [index: number]: CommandRecordLike | undefined;
  };
}

/** Raised when the requested range is no longer fully retained. */
export class CommandHistoryDesyncError extends Error {
  /** Tick whose record is missing or overwritten. */
  readonly missingTick: number;
  /** Tick actually found in that slot, when one was readable. */
  readonly foundTick: number | undefined;

  constructor(missingTick: number, foundTick: number | undefined) {
    super(
      `Missing command record for tick ${missingTick} ` +
        `(slot holds ${foundTick === undefined ? "undefined" : foundTick})`,
    );
    this.name = "CommandHistoryDesyncError";
    this.missingTick = missingTick;
    this.foundTick = foundTick;
  }
}

/**
 * Return every command record in `(lastTick, currentTick]`, in tick order.
 *
 * Throws {@link CommandHistoryDesyncError} as soon as a slot does not belong to
 * the expected tick, which means the client fell further behind than the ring
 * window and must resynchronize from an authoritative snapshot.
 */
export function recoverCommandRecords<Record extends CommandRecordLike>(
  ring: CommandRingLike,
  lastTick: number,
  currentTick: number,
): Record[] {
  const window = ring.slots.length;
  if (window <= 0) {
    throw new CommandHistoryDesyncError(lastTick + 1, undefined);
  }

  const records: Record[] = [];
  for (let tick = lastTick + 1; tick <= currentTick; tick++) {
    const record = ring.slots[tick % window];
    if (!record || record.tick !== tick) {
      throw new CommandHistoryDesyncError(tick, record?.tick);
    }
    records.push(record as Record);
  }
  return records;
}
