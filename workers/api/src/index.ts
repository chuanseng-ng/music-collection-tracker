import type { Env } from './env'
import { createWorker } from './app'

export default createWorker() satisfies ExportedHandler<Env>
