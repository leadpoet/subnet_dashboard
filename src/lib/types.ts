export interface MetagraphData {
  hotkeyToUid: Record<string, number>
  uidToHotkey: Record<number, string>
  hotkeyToColdkey: Record<string, string>
  coldkeyToHotkeys: Record<string, string[]>
  incentives: Record<string, number>
  emissions: Record<string, number>
  stakes: Record<string, number>
  isValidator: Record<string, boolean>
  /** Whether the neuron was active in the latest metagraph snapshot. */
  active: Record<string, boolean>
  /** Human-readable on-chain coldkey identities, keyed by neuron hotkey. */
  names: Record<string, string>
  ranks: Record<string, number>
  trusts: Record<string, number>
  validatorTrusts: Record<string, number>
  consensus: Record<string, number>
  dividends: Record<string, number>
  /** Axon address in host:port form, or null when the neuron is not serving one. */
  axons: Record<string, string | null>
  /** Block at which each neuron most recently set weights, keyed by hotkey. */
  lastUpdates: Record<string, number>
  /** Finalized chain head when available, otherwise the best head or null. */
  currentBlock: number | null
  /** On-chain subnet tempo in blocks. */
  tempo: number | null
  /** On-chain block at which the subnet's latest epoch slot was consumed. */
  lastEpochBlock: number | null
  /** Monotonic on-chain subnet epoch counter. */
  subnetEpochIndex: number | null
  /** Pending manually triggered epoch block, or zero/null when none is pending. */
  pendingEpochAt: number | null
  /** Block at which the subnet mechanism most recently completed. */
  lastMechanismStepBlock: number | null
  totalNeurons: number
  alphaPrice: number | null
  error: string | null
}
