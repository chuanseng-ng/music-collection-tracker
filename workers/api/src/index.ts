import { createWorker } from './app'
import { remoteAccessKeys } from './auth'
import type { Env } from './env'

export default createWorker({
  accessKeys: (env) => remoteAccessKeys(env.ACCESS_TEAM_DOMAIN),
}) satisfies ExportedHandler<Env>
