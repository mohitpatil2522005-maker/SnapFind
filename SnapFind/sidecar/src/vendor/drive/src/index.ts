// Vendored from altersend `packages/drive/src/native.ts` (commit
// 8ce6743a609c3230df577c8a004e830a2634313e): the entry the upstream package
// exposes as its Node (native) `main`. The core worklet imports
// `@altersend/drive` (sendFile/receiveFile/firstFreePath/discardPartial/…),
// so the vendored drive entry must compose the engine + adapters + API the
// same way `native.ts` does. Internal relative imports gained `.js` extensions
// for NodeNext resolution; everything else is byte-identical.
export { SenderSession, type SenderOptions } from './engine/sender.js'
export { ReceiverSession, type ReceiverOptions } from './engine/receiver.js'
export { IntegrityError } from './engine/errors.js'
export { PEER_SILENCE_TIMEOUT_MS } from './engine/constants.js'
export { Bitmap } from './engine/bitmap.js'
export { selectChunkSize, chunkCount, chunkRange, type ChunkRange } from './engine/chunker.js'
export { firstFreePath } from './engine/paths.js'
export type {
  ChunkReader,
  ChunkWriter,
  DriveChannel,
  ChunkHeader,
  ControlMessage,
  StartMessage,
  NeedMessage,
  CompleteMessage,
  AckMessage,
  CancelMessage
} from './engine/types.js'
export * from './adapters/disk-reader.js'
export * from './adapters/disk-writer.js'
export * from './api/drive.js'
